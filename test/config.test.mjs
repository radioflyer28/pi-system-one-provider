import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_CONFIG_BYTES, parseConfig, readConfig } from '../src/config.ts';

const valid = () => ({ version: 1, providers: [{ id: 'system-one-test', baseUrl: 'https://example.invalid/api/v1/', apiKeyEnv: 'TEST_KEY', models: [{ id: 'family/model', contextWindow: 8192 }] }] });

test('examples parse; slashed model IDs, URL normalization and zero metadata defaults', () => {
  for (const example of ['arc', 'local']) parseConfig(JSON.parse(readFileSync(new URL(`../examples/${example}.json`, import.meta.url))));
  const parsed = parseConfig(valid());
  assert.equal(parsed.providers[0].baseUrl, 'https://example.invalid/api/v1');
  assert.equal(parsed.providers[0].models[0].id, 'family/model');
  assert.deepEqual(parsed.providers[0].models[0].cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
});

test('empty configuration and optional environment reference (stored Pi credentials)', () => {
  assert.deepEqual(parseConfig({ version: 1, providers: [] }).providers, []);
  const c = valid(); delete c.providers[0].apiKeyEnv;
  assert.equal(parseConfig(c).providers[0].apiKeyEnv, undefined);
});

const invalid = [
  ['wrong version', c => c.version = 2],
  ['unknown root field', c => c.secret = 'DO_NOT_ECHO'],
  ['literal credentials', c => c.providers[0].apiKey = 'DO_NOT_ECHO'],
  ['command execution', c => c.providers[0].apiKeyEnv = '!DO_NOT_ECHO'],
  ['interpolation instead of name', c => c.providers[0].apiKeyEnv = '$TEST_KEY'],
  ['unsafe provider ID', c => c.providers[0].id = 'provider/ambiguous'],
  ['invalid image input', c => c.providers[0].models[0].input = ['image']],
  ['duplicate image input', c => c.providers[0].models[0].input = ['text', 'text']],
  ['unknown image compatibility option', c => { c.providers[0].models[0].input = ['text', 'image']; c.providers[0].models[0].compat = { arbitraryHeader: 'DO_NOT_ECHO' }; }],
  ['invalid image format', c => { c.providers[0].models[0].input = ['text', 'image']; c.providers[0].models[0].compat = { imageInput: 'unknown' }; }],
  ['invalid opt-in header', c => { c.providers[0].models[0].input = ['text', 'image']; c.providers[0].models[0].compat = { sendImageOptInHeader: 'false' }; }],
  ['image compatibility on text-only model', c => c.providers[0].models[0].compat = { imageInput: 'images' }],
  ['duplicate provider', c => c.providers.push(structuredClone(c.providers[0]))],
  ['duplicate model', c => c.providers[0].models.push(structuredClone(c.providers[0].models[0]))],
  ['empty models', c => c.providers[0].models = []],
  ['unknown model option', c => c.providers[0].models[0].temperature = 0],
  ['invalid context', c => c.providers[0].models[0].contextWindow = 0],
  ['fractional context', c => c.providers[0].models[0].contextWindow = 1.5],
  ['partial cost', c => c.providers[0].models[0].cost = { input: 1 }],
  ['infinite cost', c => c.providers[0].models[0].cost = { input: Infinity, output: 0, cacheRead: 0, cacheWrite: 0 }],
  ['too many providers', c => c.providers = Array(17).fill(c.providers[0])],
  ['too many models', c => c.providers[0].models = Array(65).fill(c.providers[0].models[0])],
];
for (const [name, mutate] of invalid) test(`reject ${name} without echoing values`, () => {
  const c = valid(); mutate(c);
  assert.throws(() => parseConfig(c), error => error.message.startsWith('system-one-provider:') && !error.message.includes('DO_NOT_ECHO'));
});

for (const url of ['http://example.com/v1', 'ftp://example.com', 'https://user:DO_NOT_ECHO@example.com/v1', 'https://example.com/v1?key=DO_NOT_ECHO', 'https://example.com/v1#fragment', 'https://example.com/v1/systemone/', '/v1', 'https://example.com\\v1']) test(`reject unsafe or ambiguous URL ${url.split('?')[0].replace('DO_NOT_ECHO', 'redacted')}`, () => {
  const c = valid(); c.providers[0].baseUrl = url;
  assert.throws(() => parseConfig(c), error => !error.message.includes('DO_NOT_ECHO'));
});

test('allow IPv4, IPv6 and localhost HTTP loopback; custom prices', () => {
  for (const host of ['127.0.0.1', '[::1]', 'localhost']) {
    const c = valid(); c.providers[0].baseUrl = `http://${host}:8080/v1`;
    c.providers[0].models[0].cost = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 };
    assert.equal(parseConfig(c).providers[0].models[0].cost.output, 2);
  }
});

test('bounded user file: missing, valid, malformed, oversized, invalid UTF-8, non-file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'system-one-config-'));
  const file = join(dir, 'system-one.json');
  try {
    assert.deepEqual(readConfig(dir).providers, []);
    writeFileSync(file, JSON.stringify(valid()));
    assert.equal(readConfig(dir).providers.length, 1);
    for (const data of ['{"secret":"DO_NOT_ECHO"', ' '.repeat(MAX_CONFIG_BYTES + 1), Buffer.from([0xff])]) {
      writeFileSync(file, data);
      assert.throws(() => readConfig(dir), error => !error.message.includes('DO_NOT_ECHO'));
    }
    rmSync(file); mkdirSync(file);
    assert.throws(() => readConfig(dir));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('generic provider identity and explicit native image formats', () => {
  for (const imageInput of ['assets', 'images', 'state-image-urls']) {
    const c = valid(); c.providers[0].id = 'Existing-Provider';
    c.providers[0].models[0].input = ['text', 'image'];
    c.providers[0].models[0].compat = { imageInput, sendImageOptInHeader: false };
    const parsed = parseConfig(c);
    assert.equal(parsed.providers[0].id, 'Existing-Provider');
    assert.deepEqual(parsed.providers[0].models[0].input, ['text', 'image']);
    assert.deepEqual(parsed.providers[0].models[0].compat, c.providers[0].models[0].compat);
  }
});

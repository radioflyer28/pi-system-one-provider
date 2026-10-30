import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ModelRuntime, ModelRegistry, discoverAndLoadExtensions } from '@earendil-works/pi-coding-agent';
import { InMemoryCredentialStore } from '@earendil-works/pi-ai';
import { fileURLToPath } from 'node:url';
import extension from '../src/extension.ts';

const config = { version: 1, providers: [{ id: 'system-one-test', baseUrl: 'https://example.invalid/api/v1', apiKeyEnv: 'SYSTEM_ONE_TEST_KEY', models: [{ id: 'family/d3-mini', contextWindow: 8192, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } }] }] };
const questions = {
  yes: { type: 'bool', instructions: 'Is it synthetic?', criteria: { true: 'Synthetic', false: 'Not synthetic' } },
  topic: { type: 'choice', instructions: 'Choose a topic', criteria: { a: 'A', b: 'B' } },
  score: { type: 'score', instructions: 'Score it', criteria: ['Low', 'High'] },
};
const body = () => ({ answers: {
  yes: { type: 'noul', noul: 0.9 },
  topic: { type: 'choice', choice: 'a', probabilities: { a: 0.8, b: 0.2 }, confidence: 0.6 },
  score: { type: 'score', score: 0.75, probabilities: { 0: 0.25, 1: 0.75 }, legend: { 0: 'Low', 1: 'High' }, confidence: 0.5 },
}, usage: { input_tokens: 100, output_tokens: 5 } });
const context = { state: { text: 'Synthetic fixture' }, questions };

async function fixture(run, { stored = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'system-one-host-'));
  const priorDir = process.env.PI_CODING_AGENT_DIR;
  const priorKey = process.env.SYSTEM_ONE_TEST_KEY;
  process.env.PI_CODING_AGENT_DIR = dir;
  process.env.SYSTEM_ONE_TEST_KEY = 'synthetic-test-key';
  try {
    writeFileSync(join(dir, 'system-one.json'), JSON.stringify(config));
    const registrations = [];
    extension({ registerProvider: provider => registrations.push(provider) });
    const credentials = new InMemoryCredentialStore();
    if (stored) await credentials.modify('system-one-test', async () => ({ type: 'api_key', key: 'stored-synthetic-key' }));
    const runtime = await ModelRuntime.create({ credentials, modelsPath: null, modelsStorePath: join(dir, 'models-store.json'), allowModelNetwork: false, refreshOnCreate: false });
    const registry = new ModelRegistry(runtime);
    for (const provider of registrations) registry.registerProvider(provider);
    const model = registry.findOfType('classifier', 'system-one-test', 'family/d3-mini');
    assert.ok(model);
    await run({ dir, registry, runtime, model, registrations });
  } finally {
    if (priorDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = priorDir;
    if (priorKey === undefined) delete process.env.SYSTEM_ONE_TEST_KEY; else process.env.SYSTEM_ONE_TEST_KEY = priorKey;
    rmSync(dir, { recursive: true, force: true });
  }
}

test('real registry: classifier only, shared transport, discovery and unregister', async () => fixture(async ({ registry, model, registrations }) => {
  assert.equal(typeof registrations[0].classify, 'function');
  assert.equal(registrations[0].id, 'system-one-test');
  assert.equal(registrations[0].getAllModels().length, 1);
  assert.equal(registry.find('system-one-test', model.id), undefined);
  assert.equal((await registry.getAvailableOfType('classifier', 'system-one-test')).length, 1);
  registry.unregisterProvider('system-one-test');
  assert.equal(registry.findOfType('classifier', 'system-one-test', model.id), undefined);
}));

test('wire URL/auth, bool mapping, choice/score, response hooks and priced usage', async () => fixture(async ({ registry, model }) => {
  let calls = 0, payloadCalls = 0, responseCalls = 0;
  const result = await registry.classify(model, context, { maxRetries: 0, timeoutMs: 1000,
    onPayload(payload) { payloadCalls++; assert.equal(payload.questions.yes.type, 'noul'); },
    onResponse(response) { responseCalls++; assert.equal(response.status, 200); },
    fetch: async (url, options) => {
      calls++;
      assert.equal(String(url), 'https://example.invalid/api/v1/systemone');
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer synthetic-test-key');
      assert.equal(options.method, 'POST');
      const request = JSON.parse(options.body);
      assert.equal(request.model, 'family/d3-mini');
      assert.deepEqual(request.state, context.state);
      assert.deepEqual(request.questions.topic, questions.topic);
      return Response.json(body());
    },
  });
  assert.equal(result.stopReason, 'stop');
  assert.equal(result.answers.yes.type, 'bool');
  assert.equal(result.answers.yes.probability, 0.9);
  assert.equal(result.answers.topic.choice, 'a');
  assert.equal(result.answers.score.score, 0.75);
  assert.equal(result.usage.totalTokens, 105);
  assert.ok(result.usage.cost.total > 0);
  assert.deepEqual([calls, payloadCalls, responseCalls], [1, 1, 1]);
}));

test('Pi stored credentials work without an environment key', async () => fixture(async ({ registry, model }) => {
  delete process.env.SYSTEM_ONE_TEST_KEY;
  const result = await registry.classify(model, context, { maxRetries: 0, fetch: async (_url, options) => {
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer stored-synthetic-key');
    return Response.json(body());
  } });
  assert.equal(result.stopReason, 'stop');
}, { stored: true }));

test('missing credentials mean unavailable and no dispatch', async () => fixture(async ({ registry, model }) => {
  delete process.env.SYSTEM_ONE_TEST_KEY;
  assert.equal((await registry.getAvailableOfType('classifier', 'system-one-test')).length, 0);
  let calls = 0;
  const result = await registry.classify(model, context, { fetch: async () => { calls++; throw new Error('unexpected'); } });
  assert.equal(result.stopReason, 'error'); assert.equal(calls, 0);
}));

for (const status of [401, 429, 502, 503]) test(`HTTP ${status}: no companion retry or fallback`, async () => fixture(async ({ registry, model }) => {
  let calls = 0;
  const result = await registry.classify(model, context, { maxRetries: 0, fetch: async () => { calls++; return Response.json({ error: { reason: 'synthetic_error' } }, { status }); } });
  assert.equal(result.stopReason, 'error'); assert.equal(calls, 1);
  assert.equal(result.model, model.id);
}));

test('malformed answers fail, retaining reported usage; absent usage stays unknown', async () => fixture(async ({ registry, model }) => {
  const malformed = await registry.classify(model, context, { maxRetries: 0, fetch: async () => Response.json({ answers: {}, usage: { input_tokens: 7 } }) });
  assert.equal(malformed.stopReason, 'error'); assert.equal(malformed.usage.input, 7);
  const withoutUsage = body(); delete withoutUsage.usage;
  const result = await registry.classify(model, context, { maxRetries: 0, fetch: async () => Response.json(withoutUsage) });
  assert.equal(result.stopReason, 'stop'); assert.equal(result.usage, undefined);
}));

test('abort and timeout propagate through real transport', async () => fixture(async ({ registry, model }) => {
  const pendingFetch = async (_url, options) => new Promise((_resolve, reject) => {
    if (options.signal.aborted) return reject(options.signal.reason);
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20);
  try {
    const result = await registry.classify(model, context, { signal: controller.signal, maxRetries: 0, fetch: pendingFetch });
    assert.equal(result.stopReason, 'aborted');
    // AbortSignal.timeout timers are unref'd; keep the test process alive while awaiting one.
    const hold = setTimeout(() => {}, 2000);
    try {
      const timed = await registry.classify(model, context, { timeoutMs: 20, maxRetries: 0, fetch: pendingFetch });
      assert.equal(timed.stopReason, 'error'); assert.match(timed.errorMessage, /timed out/i);
    } finally { clearTimeout(hold); }
  } finally { clearTimeout(timer); }
}));

test('text-only registration rejects images before dispatch', async () => fixture(async ({ registry, model }) => {
  let calls = 0;
  const result = await registry.classify(model, { ...context, images: [{ data: 'AA==', mimeType: 'image/png' }] }, { fetch: async () => { calls++; return Response.json(body()); } });
  assert.equal(result.stopReason, 'error'); assert.equal(calls, 0);
}));

test('real Pi loader and reload produce one classifier registration each time', async () => fixture(async ({ dir }) => {
  const path = fileURLToPath(new URL('../src/extension.ts', import.meta.url));
  for (let i = 0; i < 2; i++) {
    const loaded = await discoverAndLoadExtensions([path], dir, dir);
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.runtime.pendingProviderRegistrations.length, 0);
    assert.equal(loaded.runtime.pendingNativeProviderRegistrations.length, 1);
    assert.equal(loaded.runtime.pendingNativeProviderRegistrations[0].provider.id, 'system-one-test');
  }
}));

test('missing config is inert; invalid second provider cannot partially register', async () => fixture(async ({ dir }) => {
  rmSync(join(dir, 'system-one.json'));
  let calls = 0;
  const pi = { registerProvider: () => calls++ };
  extension(pi); assert.equal(calls, 0);
  writeFileSync(join(dir, 'system-one.json'), JSON.stringify({ ...config, providers: [...config.providers, { id: 'bad' }] }));
  assert.throws(() => extension(pi)); assert.equal(calls, 0);
}));

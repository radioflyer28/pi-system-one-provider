import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InMemoryCredentialStore } from '@earendil-works/pi-ai';
import { discoverAndLoadExtensions, ModelRuntime, ModelRegistry } from '@earendil-works/pi-coding-agent';

const installed = process.argv[2];
const dir = mkdtempSync(join(tmpdir(), 'pi-system-one-install-'));
process.env.PI_CODING_AGENT_DIR = dir;
process.env.JITI_FS_CACHE = 'false';
try {
  assert.equal(existsSync(join(installed, 'node_modules')), false, 'No physical host dependencies in package');
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json')));
  const paths = manifest.pi.extensions.map(p => join(installed, p));
  const inert = await discoverAndLoadExtensions(paths, dir, dir);
  assert.deepEqual(inert.errors, []);
  assert.equal(inert.runtime.pendingProviderRegistrations.length, 0);
  assert.equal(inert.runtime.pendingNativeProviderRegistrations.length, 0);
  writeFileSync(join(dir, 'system-one.json'), JSON.stringify({ version: 1, providers: [{ id: 'system-one-installed', baseUrl: 'https://example.invalid/v1', models: [{ id: 'd3-fixture', contextWindow: 8192 }] }] }));
  const loaded = await discoverAndLoadExtensions(paths, dir, dir);
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.runtime.pendingProviderRegistrations.length, 0);
  assert.equal(loaded.runtime.pendingNativeProviderRegistrations.length, 1);
  const credentials = new InMemoryCredentialStore();
  await credentials.modify('system-one-installed', async () => ({ type: 'api_key', key: 'synthetic-installed-key' }));
  const runtime = await ModelRuntime.create({ credentials, modelsPath: null, modelsStorePath: join(dir, 'models-store.json'), allowModelNetwork: false, refreshOnCreate: false });
  const registry = new ModelRegistry(runtime);
  for (const { provider } of loaded.runtime.pendingNativeProviderRegistrations) registry.registerProvider(provider);
  const [model] = await registry.getAvailableOfType('classifier', 'system-one-installed');
  assert.ok(model);
  let calls = 0;
  const result = await registry.classify(model, { state: { text: 'Synthetic installed fixture' }, questions: { yes: { type: 'bool', instructions: 'Synthetic?' } } }, { maxRetries: 0, fetch: async (url, options) => {
    calls++;
    assert.equal(String(url), 'https://example.invalid/v1/systemone');
    assert.equal(JSON.parse(options.body).questions.yes.type, 'noul');
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer synthetic-installed-key');
    return Response.json({ answers: { yes: { type: 'noul', noul: 0.99 } } });
  } });
  assert.equal(result.stopReason, 'stop', result.errorMessage);
  assert.equal(result.answers.yes.probability, 0.99);
  assert.equal(calls, 1);
  console.log('Clean packed extension: inert load, host module resolution, classifier registration and synthetic inference passed.');
} finally { rmSync(dir, { recursive: true, force: true }); }

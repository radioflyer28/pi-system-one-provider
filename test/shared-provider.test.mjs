import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelRuntime, ModelRegistry } from '@earendil-works/pi-coding-agent';
import { InMemoryCredentialStore } from '@earendil-works/pi-ai';
import extension from '../src/extension.ts';

// Generic identity, not a deployment-specific code path. Models.json remains
// authoritative for custom chat endpoints/headers/keys; no credentials are copied.
for (const custom of [false, true]) for (const auth of ['stored', 'environment', 'missing']) {
  test(`mixed provider: ${custom ? 'custom' : 'default'} endpoint; ${auth} auth; image protocol`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'system-one-shared-'));
    const previous = { dir: process.env.PI_CODING_AGENT_DIR, key: process.env.SYSTEM_ONE_SHARED_KEY };
    process.env.PI_CODING_AGENT_DIR = dir;
    delete process.env.SYSTEM_ONE_SHARED_KEY;
    try {
      const id = 'Existing-Provider', baseUrl = 'https://example.invalid/v1';
      const effectiveUrl = custom ? 'https://custom.invalid/proxy/v1' : baseUrl;
      const config = { version: 1, providers: [{ id, baseUrl, apiKeyEnv: 'SYSTEM_ONE_SHARED_KEY', models: [{
        id: 'family/decision', contextWindow: 8192, input: ['text', 'image'],
        compat: { imageInput: 'images', sendImageOptInHeader: false },
      }] }] };
      writeFileSync(join(dir, 'system-one.json'), JSON.stringify(config));
      const modelsPath = join(dir, 'models.json');
      writeFileSync(modelsPath, JSON.stringify({ providers: { [id]: { baseUrl: effectiveUrl, api: 'openai-completions',
        headers: { 'X-Test-Custom': 'preserved' }, models: [{ id: 'chat', name: 'Existing chat', reasoning: false,
          input: ['text'], contextWindow: 8192, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } } }));
      const credentials = new InMemoryCredentialStore();
      await credentials.modify('unrelated-service', async () => ({ type: 'api_key', key: 'unrelated-synthetic-key' }));
      if (auth !== 'missing') process.env.SYSTEM_ONE_SHARED_KEY = 'environment-synthetic-key';
      if (auth === 'stored') await credentials.modify(id, async () => ({ type: 'api_key', key: 'shared-synthetic-key' }));
      const runtime = await ModelRuntime.create({ credentials, modelsPath, modelsStorePath: join(dir, 'models-store.json'), allowModelNetwork: false, refreshOnCreate: false });
      const registry = new ModelRegistry(runtime);
      extension({ registerProvider: provider => registry.registerProvider(provider) });
      const model = registry.findOfType('classifier', id, 'family/decision');
      assert.ok(model);
      assert.equal(model.baseUrl, effectiveUrl);
      assert.deepEqual(model.input, ['text', 'image']);
      assert.equal(registry.getAll().filter(m => m.provider === id).length, 1);
      const chat = registry.find(id, 'chat'); assert.ok(chat);
      const key = auth === 'stored' ? 'shared-synthetic-key' : auth === 'environment' ? 'environment-synthetic-key' : undefined;
      assert.equal((await registry.getApiKeyAndHeaders(model)).apiKey, key);
      assert.equal((await registry.getApiKeyAndHeaders(chat)).apiKey, key);
      assert.equal((await registry.getAvailableOfType('classifier', id)).length, key ? 1 : 0);
      let calls = 0;
      const result = await registry.classify(model, { state: { text: 'Synthetic image input' },
        questions: { yes: { type: 'bool', instructions: 'Synthetic?' } },
        images: [{ type: 'image', mimeType: 'image/png', data: 'fixture' }],
      }, { maxRetries: 0, timeoutMs: 1000, fetch: async (url, options) => {
        calls++;
        assert.equal(String(url), effectiveUrl + '/systemone');
        const headers = new Headers(options.headers);
        assert.equal(headers.get('Authorization'), `Bearer ${key}`);
        assert.equal(headers.get('X-Test-Custom'), 'preserved');
        assert.equal(headers.get('TypeSafe-Danger-Zone-Images'), null);
        const wire = JSON.parse(options.body);
        assert.equal(wire.model, 'family/decision');
        assert.equal(wire.questions.yes.type, 'noul');
        assert.deepEqual(wire.images, ['data:image/png;base64,fixture']);
        assert.equal(wire.assets, undefined);
        return Response.json({ answers: { yes: { type: 'noul', noul: 0.9 } } });
      } });
      assert.equal(result.stopReason, key ? 'stop' : 'error', result.errorMessage);
      assert.equal(calls, key ? 1 : 0);
      if (key) {
        assert.equal(result.answers.yes.probability, 0.9);
        const rejected = await registry.classify(model, { state: {}, questions: { yes: { type: 'bool', instructions: 'Synthetic?' } },
          images: Array.from({ length: 5 }, () => ({ type: 'image', mimeType: 'image/png', data: 'fixture' })),
        }, { maxRetries: 0, fetch: async () => assert.fail('Native image count guard must precede dispatch') });
        assert.match(rejected.errorMessage, /at most 4 images/);
      }
    } finally {
      for (const [name, value] of [['PI_CODING_AGENT_DIR', previous.dir], ['SYSTEM_ONE_SHARED_KEY', previous.key]]) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

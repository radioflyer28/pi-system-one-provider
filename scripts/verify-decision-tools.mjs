import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { InMemoryCredentialStore } from '@earendil-works/pi-ai';
import { ModelRuntime, ModelRegistry } from '@earendil-works/pi-coding-agent';
import extension from '../src/extension.ts';

assert.ok(process.argv[2], 'Supply an existing, built pi-decision-tools checkout');
const toolkit = resolve(process.argv[2]);
const { ClassifierAdapter } = await import(pathToFileURL(join(toolkit, 'dist/pi/classifier-adapter.js')).href);
const { pinModel } = await import(pathToFileURL(join(toolkit, 'dist/core/controls.js')).href);
const dir = mkdtempSync(join(tmpdir(), 'system-one-decision-tools-'));
process.env.PI_CODING_AGENT_DIR = dir;
try {
  writeFileSync(join(dir, 'system-one.json'), JSON.stringify({ version: 1, providers: [{ id: 'system-one-integration', baseUrl: 'https://example.invalid/api/v1', models: [{ id: 'family/d3-mini', contextWindow: 8192 }] }] }));
  const credentials = new InMemoryCredentialStore();
  await credentials.modify('system-one-integration', async () => ({ type: 'api_key', key: 'synthetic-integration-key' }));
  const runtime = await ModelRuntime.create({ credentials, modelsPath: null, modelsStorePath: join(dir, 'models-store.json'), allowModelNetwork: false, refreshOnCreate: false });
  const registry = new ModelRegistry(runtime);
  extension({ registerProvider: (id, config) => registry.registerProvider(id, config) });
  let calls = 0;
  const adapter = new ClassifierAdapter({
    getAvailableOfType: (...args) => registry.getAvailableOfType(...args),
    classify: (model, context, options) => {
      assert.equal(options.maxRetries, 0);
      return registry.classify(model, context, { ...options, fetch: async (url, request) => {
        calls++;
        assert.equal(String(url), 'https://example.invalid/api/v1/systemone');
        assert.equal(new Headers(request.headers).get('authorization'), 'Bearer synthetic-integration-key');
        const wire = JSON.parse(request.body);
        assert.equal(wire.model, 'family/d3-mini');
        assert.equal(wire.questions.yes.type, 'noul');
        return Response.json({ answers: {
          yes: { type: 'noul', noul: 0.9 },
          topic: { type: 'choice', choice: 'a', probabilities: { a: 0.8, b: 0.2 }, confidence: 0.6 },
          score: { type: 'score', score: 0.75, probabilities: { 0: 0.25, 1: 0.75 }, legend: { 0: 'Low', 1: 'High' }, confidence: 0.5 },
        }, usage: { input_tokens: 100, output_tokens: 5 } });
      } });
    },
  });
  await adapter.refresh();
  const available = adapter.available().find(m => m.provider === 'system-one-integration');
  assert.ok(available);
  const model = await adapter.resolve(pinModel(available));
  const result = await adapter.invoke(model, { text: 'Synthetic fixture' }, {
    yes: { type: 'bool', instructions: 'Synthetic?', criteria: { true: 'Yes', false: 'No' } },
    topic: { type: 'choice', instructions: 'Topic?', criteria: { a: 'A', b: 'B' } },
    score: { type: 'score', instructions: 'Level?', criteria: ['Low', 'High'] },
  }, new AbortController().signal, 1000);
  assert.equal(result.outcome, 'answered', JSON.stringify(result));
  assert.equal(result.answers.yes.probability, 0.9);
  assert.equal(result.answers.topic.choice, 'a');
  assert.equal(result.answers.score.score, 0.75);
  assert.equal(result.usage.totalTokens, 105);
  assert.equal(result.pricing, 'unknown');
  assert.equal(calls, 1);
  console.log('Existing decision-tools ClassifierAdapter: registry discovery, model pinning, all three answer types, unknown pricing and usage passed with one synthetic call.');
} finally { rmSync(dir, { recursive: true, force: true }); }

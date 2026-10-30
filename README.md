# pi-system-one-provider

A small, experimental Pi companion that registers configurable **System One classifiers** in Pi's existing model registry. It is not another registry, chat provider, model server, or workflow engine.

Works at the protocol boundary: D3-mini, Jev-compatible services, or another model exposed through a compatible `/systemone` endpoint. **Live compatibility and quality are not verified for any deployment.** VT ARC is a configuration example, not a hard-coded dependency or endorsement.

## Install

Requires Node >=22.19 and a Pi version supporting mixed-operation provider registration and the public System One transport. Development targets Pi **1.4.0**; peer dependencies remain unbundled and host-supplied.

```text
pi install git:github.com/radioflyer28/pi-system-one-provider
```

Or clone this repository and use `pi install ./pi-system-one-provider`. Pi loads the TypeScript source directly; no generated build is required. Nothing is registered until you supply configuration. This repository is not published to npm.

## Configure

Create `system-one.json` in your **user agent directory** (normally `~/.pi/agent`; respects `PI_CODING_AGENT_DIR`). This extension does not search project directories for configuration. SDK users setting a custom `agentDir` must also align `PI_CODING_AGENT_DIR` because the extension uses Pi's exported `getAgentDir()`.

Example for [VT ARC's D3-mini service](https://docs.arc.vt.edu/ai/011_llm_api_arc_vt_edu.html#decision-models):

```json
{
  "version": 1,
  "providers": [{
    "id": "system-one-arc",
    "name": "VT ARC System One",
    "baseUrl": "https://llm-api.arc.vt.edu/api/v1",
    "apiKeyEnv": "ARC_API_KEY",
    "models": [{
      "id": "decision.vllm-sr/d3-mini",
      "name": "D3-mini (ARC)",
      "contextWindow": 8192
    }]
  }]
}
```

Set `ARC_API_KEY` securely in the environment of the Pi process, or use Pi's `/login` to save an API key for `system-one-arc`. `apiKeyEnv` is optional when using stored credentials. Pi resolves credentials at request time; this package neither reads nor stores keys. Do not put a key, `$VARIABLE` expression, or shell command in `apiKeyEnv`: it takes only the variable **name**. Do not commit credentials.

Run `/reload` after changing the file. The provider and model ID together identify the classifier. It does **not** appear in the chat `/model` picker.

For a local server, adapt [examples/local.json](examples/local.json). Match `id` to the model name served by your backend. For an unauthenticated loopback service that ignores bearer auth, set `LOCAL_SYSTEM_ONE_KEY` to a non-secret dummy value: Pi's System One transport requires a nonempty key. Do not use a real remote credential for that purpose.

### Configuration contract

- Root: `version: 1`, `providers` array (0–16 entries). Missing file or empty array means no providers.
- Provider: `id`, `baseUrl`, `models`; optional `name`, `apiKeyEnv`.
- IDs must match `system-one-[a-z][a-z0-9-]{0,47}`. Use a unique ID; do not reuse IDs owned by another extension. Namespacing avoids overriding standard built-in providers.
- Model: `id`, positive integer `contextWindow`; optional `name`, `cost`. Up to 64 models per endpoint; duplicate IDs within a provider are rejected. Slashes in model IDs are preserved.
- `cost`, if supplied, requires nonnegative finite `input`, `output`, `cacheRead`, `cacheWrite` prices in USD per million tokens. If omitted, Pi receives zero pricing metadata. **That means no configured price, not verified free service.** Missing upstream token usage remains missing.
- `baseUrl` is the API **base**, not the full `/systemone` URL. Pi appends `/systemone`. HTTPS is required except HTTP on `localhost`, `127.0.0.1`, or `[::1]`. Embedded credentials, query strings and fragments are rejected.
- Unknown fields, unsupported versions, invalid JSON, non-regular files and files over 64 KiB are rejected. The whole configuration is validated before any registration. Diagnostics do not echo configuration values.
- Text/JSON state only. Pi exposes `bool`, `choice`, `score`; its transport maps `bool` to wire-level `noul`.
- No arbitrary request options, headers, image support, discovery calls, custom retry loops or fallback models. Backend-specific options require a documented contract and tests before being added. Being hosted by vLLM-SR alone does not establish System One compatibility.

## Use

With codemode enabled, list available classifiers using `models.getAvailableOfType("classifier")`. Once you authorize inference, a script can use:

```js
const model = await models.getModelOfType("classifier", "system-one-arc", "decision.vllm-sr/d3-mini");
if (!model) throw new Error("ARC classifier is not registered");
const result = await models.classify(model, {
  state: { text: "Synthetic example: the sky is blue." },
  questions: {
    saysBlue: { type: "bool", instructions: "Does the text say the sky is blue?", criteria: { true: "Yes", false: "No" } }
  }
}, { maxRetries: 0, timeoutMs: 60000 });
return result;
```

**Running this example sends the state to the configured server.** Installing or loading this package does not execute it. Provider availability reflects Pi's credential configuration, not a successful connectivity test.

### With pi-decision-tools

Install both packages. Select provider `system-one-arc` and model `decision.vllm-sr/d3-mini` through decision-tools' existing model controls, then explicitly enable the desired workflow. No decision-tools core changes are required by this registration design.

This companion does not enable decision-tools, grant budgets, authorize filesystem capture or initiate inference. Pi and the caller own authentication, cancellation, retry limits and accounting. When decision-tools sets `maxRetries: 0` at the transport layer, it remains zero; this companion adds no retry loop.

ARC currently documents at most **four queued/running decision requests per user**, a **30-second queue wait**, **8,192 input tokens per question**, and an **8 MiB request limit**. Its limits are deployment-specific. Start with concurrency 1–2; choose finite attempt and total-work budgets that allow the intended queue wait plus inference. Other clients share the user's quota. Context metadata does not tokenize or enforce the server's token limit; byte budgets are not token budgets.

See [verification and security notes](docs/verification.md). A separately authorized live smoke test and task-specific quality evaluation are still needed before relying on a particular deployment.

## Develop

```text
npm ci --ignore-scripts
npm run verify
npm run verify:package
```

Tests use Node's test runner, isolated temporary configuration, Pi's actual registry and System One transport, and synthetic fetch responses. A network guard blocks accidental sockets and default fetches. No real credentials or live model requests are required. This guard is not a sandbox for malicious tests.

With a separately built decision-tools checkout, `npm run verify:decision-tools -- ../pi-decision-tools` additionally exercises its actual `ClassifierAdapter` against this provider and Pi's registry using synthetic responses. That optional check reads the existing build and does not modify the toolkit; it is not an end-to-end semantic-search quality evaluation.

There is no separate model registry and no copy of Pi's HTTP/probability conversion code. This companion can become unnecessary if Pi gains equivalent custom-classifier configuration natively.

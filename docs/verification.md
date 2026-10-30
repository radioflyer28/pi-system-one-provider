# Verification and security scope

## What the checks establish

The test suite covers closed configuration validation, URL and credential-reference restrictions, bounded user-file reads, inert missing configuration, validation before registration, real Pi classifier discovery, the shared System One transport, three question types, request URL/authentication, hooks, reported and missing usage, failures without companion retries, cancellation, timeouts, text-only capability enforcement, and extension loading/reloading.

The package check packs the distribution, checks its allowlist and host peer dependencies, extracts it into a clean temporary directory and loads its declared extension through Pi. This is offline package verification, not npm publication.

Pi 1.4's extension loader aliases the pi-ai root but does not map arbitrary `api/*` imports correctly. The extension therefore obtains the existing System One classifier dispatcher through the public, host-mapped `providers/all` entry and the built-in TypeSafe provider. Only its classifier dispatcher is reused: no TypeSafe models, credentials, endpoints or registry instance are inherited. Actual request tests check the custom endpoint, model ID and credentials.

No live endpoint, semantic accuracy, latency advantage, token savings, model identity attestation, or cross-platform certification is implied. Tests target the pinned development Pi version. There is no claim that every server advertising System One implements it identically.

## Initial verification record

On Windows with Node 24.22.2 and Pi 1.4.0:

- `npm run verify`: TypeScript check passed; **41/41 tests passed**, no skips.
- `npm run verify:package`: seven allowlisted distribution files; a clean extracted package without its own host dependencies loaded through Pi and completed one synthetic classification. Missing configuration remained inert.
- `npm run verify:decision-tools -- ../pi-decision-tools`: the existing toolkit's actual classifier adapter discovered and pinned the registered model, accepted all three answer types, retained 105 synthetic usage tokens, and kept unconfigured pricing unknown. Exactly one synthetic fetch was made; transport retries remained disabled.

Failures found and corrected during development: a test used a non-public credential-store export; classifier definitions needed their own API discriminant; the Pi loader could not resolve an arbitrary `api/*` subpath (resolved by the host-mapped dispatcher described above); Windows `--import` needed a file URL in the package test launcher. No validation or execution safety checks were relaxed to obtain a pass.

A same-agent static security review examined `src/config.ts` (closed schema, bounded file read, URL and environment-name validation) and `src/extension.ts` (registration and transport delegation). The residual risks below are explicit scope limitations, not an independent security certification. No live provider request was made.

## Security boundary

This is trusted in-process extension code, not a sandbox or an authorization layer. The user chooses endpoints in their agent directory. A process able to modify that directory, Pi's other configuration, or extension code already has the ability to redirect model data. Protect those files and credentials using operating-system controls.

- **Spoofing/tampering:** provider IDs are explicit; unique namespaced IDs are recommended and duplicate configuration IDs fail. Reusing a provider ID deliberately shares its saved credentials and retains models.json chat definitions; it replaces another extension's registration for that ID. Treat this as credential/endpoint authority, not automatic ownership detection. HTTPS is required for non-loopback URLs. Do not use an ID owned by another extension; Pi registration can replace it. Display names and model IDs are configuration, not remote attestation.
- **Information disclosure:** no config values or keys are included in this package's validation errors; no request/response logging is added. Authentication and inference errors come from Pi's transport and may contain server error text. Treat sessions as potentially sensitive. This package does not sanitize server responses.
- **Elevation of privilege:** config accepts a variable name, not a shell command or literal secret. No project-config discovery, subprocess execution, automatic credential acquisition, or inference on load.
- **Denial of service:** config size and collection counts are bounded; model execution time and retry limits belong to Pi and callers. Context metadata is not a tokenizer or request-size enforcement mechanism.
- **Repudiation:** no separate audit log is created. Consumers such as decision-tools own their operation records and accounting.

The endpoint validation is a configuration guardrail, not comprehensive SSRF protection. The existing host transport owns DNS, TLS and redirect behavior; this companion does not add redirect-origin pinning, payload redaction, or network sandboxing. Trust the configured server and apply external network controls where necessary. Local HTTP exposes payloads to local infrastructure and is appropriate only for trusted loopback deployments.

Image input is explicit, text-only remains the default, and the closed configuration exposes only Pi's three native System One image formats and opt-in-header toggle. Pi's native image validation and four-image limit remain in force. No deployment-specific transport, unverified vLLM-SR fields, or arbitrary headers are added. Additional protocols belong in Pi's registry/provider system, not a second registry here.

## Generic provider composition follow-up

Native provider-object registration replaces the legacy chat-oriented configuration overload. Additional offline tests exercise a generic `Existing-Provider` with existing chat definitions, default/custom endpoints, preserved headers, saved-key precedence, environment-key fallback for both chat and classification, and refusal to dispatch with only an unrelated key. Explicit image-list serialization, absence of the TypeSafe opt-in header, and the native four-image limit are tested without live requests. The original verification record above remains historical; run the current suite for fresh counts. This is not live endpoint or model-quality certification.

## Live verification (not executed)

After explicit operator approval, configure a key through Pi and send one fixed synthetic input with retries disabled and finite limits. Confirm response identity, three question types, usage behavior and error handling against the deployment. Do not send repository/private evidence merely to establish connectivity. Semantic task quality needs a separate labeled evaluation.

ARC documentation: https://docs.arc.vt.edu/ai/011_llm_api_arc_vt_edu.html#decision-models

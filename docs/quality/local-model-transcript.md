# Local model transcript

This file records what the local-model path sends and receives, and what the product does by
default. It is a **contract transcript**, produced by the Ollama adapter tests against a stub
server in CI; no live model was called to write it, and nothing in this repository claims a
measured model-quality score for it. A live-model transcript is recorded separately on the
reference install when one is available.

## Default: zero egress

An installation configures no model provider by default.

- `resolveAiGateway({})` answers `none` with `no model provider`; `POST /api/v1/chat/completions`
  and the eval runner refuse rather than silently calling a cloud endpoint.
- The local provider is selected only when `OLLAMA_BASE_URL` (or the `ai.ollamaBaseUrl` setting)
  names it. It takes no API key.
- The settings registry marks every configured AI endpoint or credential other than
  `ai.ollamaBaseUrl` as outbound (`apps/api/src/services/local-only.ts`), so local-only mode
  refuses them before anything dials.
- An admin-typed URL still passes the outbound guard (`apps/api/src/http/outbound-guard.ts`);
  a loopback or LAN Ollama needs to be named in `LUPIN_OUTBOUND_ALLOW`, as the guard documents.

## Recorded protocol exchange

Recorded by `packages/automation/src/gateways.test.ts` (`OllamaGateway` against a stub `fetch`).
The base URL in the test is `http://ollama.test`; the request shapes and frames are what the
adapter emits.

### Catalog

Request:

```http
GET /api/tags
```

Response:

```json
{ "models": [{ "name": "llama3" }] }
```

Adapter result: `[{ "id": "llama3", "gateway": "ollama" }]`.

### Completion

Request:

```http
POST /api/chat
content-type: application/json

{ "model": "llama3", "messages": [{ "role": "user", "content": "hi" }], "stream": true }
```

Response (NDJSON):

```json
{"message":{"content":"hello"},"done":false}
{"done":true,"done_reason":"stop"}
```

Adapter chunks:

```json
[
  { "type": "text", "text": "hello" },
  { "type": "done", "finishReason": "stop" }
]
```

A tool-using response is forwarded as the caller asked (test: `forwards the tool list to
Ollama, and honours a cancelled catalog request`), and the terminal frame maps usage counts
(`prompt_eval_count`, `eval_count`) to `{ inputTokens, outputTokens, totalTokens }`.

## Evidence

- `packages/automation/src/gateways.test.ts` — the adapter tests behind the frames above.
- `apps/api/src/observability/ai-gateway.test.ts` — provider selection and the unconfigured
  refusal.
- `apps/api/src/services/local-only.test.ts` — the outbound-setting derivation.
- `apps/api/src/http/outbound-guard.ts` — the URL guard every configured provider passes.

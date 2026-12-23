# AI Provider Support Matrix

The launch target uses a dynamic Kilo gateway catalog with optional local (Ollama, vLLM) and cloud (OpenAI-compatible, Anthropic, Google Gemini) providers. Static provider lists and unsupported provider SDKs are not launch capabilities.

| Provider          | Status                                                   | Configuration                             |
| ----------------- | -------------------------------------------------------- | ----------------------------------------- |
| Kilo gateway      | Adapter implemented; wired through settings and profiles | `KILO_GATEWAY_URL`, `KILO_API_KEY`        |
| Ollama            | Optional adapter; local, no API key                      | `OLLAMA_BASE_URL`                         |
| vLLM              | Optional adapter; local OpenAI-compatible endpoint       | `VLLM_BASE_URL`                           |
| OpenAI-compatible | Adapter implemented; cloud endpoint and key              | `OPENAI_BASE_URL`, `OPENAI_API_KEY`       |
| Anthropic         | Messages API adapter with streamed text, tools and usage | `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY` |
| Google Gemini     | generateContent SSE adapter with text, usage and finish  | `GEMINI_BASE_URL`, `GEMINI_API_KEY`       |

Kilo model discovery is loaded from `/models`; it is not a hard-coded source list. Streaming preserves usage, cancellation, tool-call fragments, and terminal finish reasons. Ollama uses `/api/tags` and NDJSON chat responses. Anthropic uses `/v1/models` and `/v1/messages` SSE with an assembled tool_use block; Gemini uses `/v1beta/models` and `:streamGenerateContent?alt=sse` and strips the `models/` prefix from ids. A profile selecting a cloud provider takes its endpoint from the profile and its key from the installation's `ai.apiKey` (or the provider's environment variable); no credential is stored in a profile.

A workspace profile may set `zeroDataRetention`. Outbound message content and the profile system prompt are redacted through `redactSecrets` before any provider receives them. If the active profile fails before its first streamed chunk, the gateway retries once on the installation provider and logs/audits `ai.provider-fallback`; a profile with `zeroDataRetention` never falls back, so its data-handling promise is not silently voided by an error.

Provider credentials are vault references or environment bootstrap inputs. They are never returned through product APIs or written to model profiles. A workspace may persist several named model profiles in `model_config` (migration 0078), each with a provider, model, http(s) endpoint and optional sampling bounds; a profile stays pending until an admin approves it, only an approved profile can be the workspace's one active profile, and the live gateway and the settings screen share `activeModelProfile()` as the reader. Editing an approved profile returns it to pending.

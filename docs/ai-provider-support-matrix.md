# AI Provider Support Matrix

The launch target uses a dynamic Kilo gateway catalog with optional Ollama support. Static provider lists and unsupported provider SDKs are not launch capabilities.

| Provider     | Status                                    | Configuration                      |
| ------------ | ----------------------------------------- | ---------------------------------- |
| Kilo gateway | Adapter implemented, not production-wired | `KILO_GATEWAY_URL`, `KILO_API_KEY` |
| Ollama       | Optional adapter, not production-wired    | `OLLAMA_BASE_URL`                  |

Kilo model discovery is loaded from `/models`; it is not a hard-coded source list. Streaming preserves usage, cancellation, tool-call fragments, and terminal finish reasons. Ollama uses `/api/tags` and NDJSON chat responses.

Provider credentials are vault references or environment bootstrap inputs. They are never returned through product APIs or written to model profiles. A workspace may persist several named model profiles in `model_config` (migration 0078), each with a provider, model, http(s) endpoint and optional sampling bounds; a profile stays pending until an admin approves it, only an approved profile can be the workspace's one active profile, and the live gateway and the settings screen share `activeModelProfile()` as the reader. Editing an approved profile returns it to pending.

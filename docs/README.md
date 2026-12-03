# teleHook documentation

The detailed reference for teleHook. It is written so that an AI coding agent or a new developer can work on the project without reading every source file first. Each document is self-contained, cites the source file and symbol it describes, and states facts precisely: exact error strings, limits, defaults, and the order things happen in.

- **Working on the code?** Start with [`../CLAUDE.md`](../CLAUDE.md). It has the project facts, the rules that must not be broken, the source map, commands and the definition of done.
- **Using teleHook?** The top-level [`../README.md`](../README.md) is the user guide; [integration.md](integration.md) shows how to connect your servers.

## What teleHook is

A small, stateless NestJS service with one delivery endpoint, `POST /api/send`, plus a public `GET /health` for uptime monitors. It delivers a message, optionally with files, to the Telegram chats named in each request, and reports the outcome per chat. It is built as an alert channel for server health checks, so it delivers the alert text first, retries flaky connections, prefers a duplicate over a lost alert, and reports everything that went wrong.

## Documents

| Document                                 | Read it when you need to…                                                                                                                                  |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [architecture.md](architecture.md)       | understand the modules, the request pipeline (middleware → guard → interceptor → pipe → controller → service → Telegram) and where each concern lives      |
| [api-reference.md](api-reference.md)     | know the exact HTTP contract: fields, validation rules, response shapes, status codes, headers                                                             |
| [delivery.md](delivery.md)               | change or reason about _how_ messages and files reach each chat: caption mode, reply threading, photo detection, fallbacks, retries, warnings, concurrency |
| [telegram-client.md](telegram-client.md) | work on `TelegramService`: Bot API calls, error classification, retry policy, timeouts                                                                     |
| [configuration.md](configuration.md)     | add or change an environment variable, or look up a default, range or validation message                                                                   |
| [logging.md](logging.md)                 | work with the error log files, request IDs, or log message formats                                                                                         |
| [security.md](security.md)               | understand the threat model and the safeguards (cross-site check, token handling, limits)                                                                  |
| [testing.md](testing.md)                 | run, write or debug tests; use the manual tester `test/fire.sh`; verify against a fake Telegram                                                            |
| [integration.md](integration.md)         | deploy teleHook on a server, connect monitored servers with `telehook-watch`, or call it from your own scripts                                             |
| [development.md](development.md)         | follow the code conventions, add a feature end to end, avoid known pitfalls                                                                                |
| [error-catalog.md](error-catalog.md)     | find where an exact error, warning or log string comes from                                                                                                |
| [decisions.md](decisions.md)             | learn why things are the way they are, and which alternatives were rejected                                                                                |
| [roadmap.md](roadmap.md)                 | see every possible future feature, with IDs, fit and effort, and what is already done                                                                      |

## Glossary

| Term                  | Meaning                                                                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Alert / message**   | The `message` text of a request. Always delivered (or attempted) to every chat.                                                                                |
| **Attachment / file** | An uploaded file from the multipart `files` field. Internally an `Attachment` (`filename`, `content: Blob`, `isPhoto`).                                        |
| **Photo**             | A JPEG or PNG ≤ 10 MiB, sent with `sendPhoto` (shown inline, compressed by Telegram).                                                                          |
| **Document**          | Any other file, sent with `sendDocument` (unchanged, shown with its name).                                                                                     |
| **Caption mode**      | Exactly one attachment and a message ≤ 1024 UTF-16 units: one post, the file with the message as its caption.                                                  |
| **Reply mode**        | Several attachments, or a message too long for a caption: the message first, then each file as a silent reply.                                                 |
| **Refusal**           | A `TelegramApiError` with reason `rejected`: Telegram processed and declined the request, so nothing was sent. Safe to retry differently, never retried as-is. |
| **Delivery unknown**  | Timeout, network error, 5xx or unreadable response: the request may or may not have been delivered.                                                            |
| **Item**              | The thing a warning or error refers to: `Message` or `Attachment N ("name")`.                                                                                  |
| **Warning**           | A problem that did not stop delivery on its own (retried attempt, photo sent as file, text fallback), reported in `results[].warnings`.                        |
| **Request ID**        | Per-request identifier in `X-Request-Id` and in every error-log line of that request.                                                                          |
| **Watcher**           | `scripts/telehook-watch.sh`, the agent that checks a server and posts alerts to teleHook.                                                                      |
| **Roadmap ID**        | An identifier such as `SEC-1` for a possible feature in [roadmap.md](roadmap.md).                                                                              |

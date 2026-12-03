# CLAUDE.md

Guidance for AI coding agents working on teleHook. Read this first. Detailed references are in [`docs/`](docs/README.md); this file says what to keep in mind on every task and where to look for the rest.

## What teleHook is

A small, stateless NestJS 12 REST service with one delivery endpoint, `POST /api/send`, plus a public `GET /health` for uptime monitors. Each request names Telegram chat IDs and a message, optionally with files (screenshots, graphs, logs, diagnostic reports). The service delivers them through the Telegram Bot API and reports the outcome per chat.

It is an **alert delivery channel** for server health checks: a script on a server detects a problem, collects diagnostics and posts them here. `scripts/telehook-watch.sh` is that script. The purpose drives the design: deliver the alert text first, retry flaky connections, prefer a duplicate over a lost alert, and report everything that went wrong.

| Fact          | Value                                                                      |
| ------------- | -------------------------------------------------------------------------- |
| Runtime       | Node.js 20.19+, 22.12+ or 24+ (ESM, built-in `fetch`, `FormData`, `Blob`)  |
| Framework     | NestJS 12 on Express 5 (`@nestjs/platform-express`)                        |
| Language      | TypeScript 6, `module: nodenext`, strict, ES2023                           |
| Modules       | ESM (`"type": "module"`); relative imports end in `.js`                    |
| Uploads       | multer 2.4, memory storage (direct dependency)                             |
| Validation    | class-validator + class-transformer, global `ValidationPipe`               |
| Rate limiting | `@nestjs/throttler` 6, in memory, per client IP                            |
| Tests         | Vitest 4: unit (`*.spec.ts`) and e2e with supertest (`test/*.e2e-spec.ts`) |
| Lint / format | oxlint (type-aware), Prettier (single quotes, trailing commas)             |
| State         | None: no database, no queue, no authentication                             |

## Rules that must not be broken

These invariants are relied on by callers, tests or security. Change one only when the user asks for it, and then update the tests and docs with it.

1. **The bot token never leaves the process**: not in responses, logs or error messages. `fetch` error messages can contain the request URL, which contains the token, so only the error _code_ (e.g. `ECONNRESET`) is ever used. See [docs/security.md](docs/security.md#token-handling).
2. **Nothing is sent before the whole request is validated.** Any 4xx means no Telegram call was made. See [docs/api-reference.md](docs/api-reference.md#validation-order).
3. **The JSON contract is strict and stable.** In JSON, `chat_ids` must be an array of strings, unknown properties are rejected, and duplicates are rejected rather than removed. Only the multipart path normalizes `chat_ids`.
4. **`data.results` matches the request one-to-one, in request order.**
5. **The alert text must get through.** In every delivery mode, a file problem never prevents the message from being attempted. See [docs/delivery.md](docs/delivery.md).
6. **Refusals are never retried; delivery-unknown failures are** (up to `TELEGRAM_MAX_RETRIES`). A duplicate alert is acceptable; a lost one is not. See [docs/decisions.md](docs/decisions.md#d6-retry-transient-failures-accept-duplicates).
7. **A bad bot token is a server error (500)**, not a per-chat error.
8. **Browsers on other sites cannot use the API** (403), and only JSON and multipart bodies are accepted (415).
9. **Tests never reach the network.** `test/setup.ts` makes unmocked `fetch` reject.
10. **Client-supplied strings that reach logs are sanitized or validated.** File names lose control characters; request IDs must match `^[\w.-]{1,64}$`.

## How to work in this repository

- **Never send real Telegram messages on your own initiative.** The user's `.env` holds a real bot token, and `test/fire.sh` options 1–9 and `h` post to real chats. To test real HTTP behaviour, run the built app against the fake Bot API in [docs/testing.md](docs/testing.md#verifying-against-a-fake-telegram), with a fake token (`TELEGRAM_BOT_TOKEN=123456789:fake-token`; environment variables override `.env`). Stop any server you start.
- **Never print or copy the token.** When you need to know what `.env` contains, list key names only, not values.
- **Keep existing behaviour unless asked.** When the user asks to extend something (e.g. `fire.sh`), keep what's there working the same way and add to it.
- **Match the surrounding code.** Its comment density, naming, error-message style and structure are deliberate. See [Conventions in brief](#conventions-in-brief).
- **Prove changes work.** Run the checks in [Definition of done](#definition-of-done). For behaviour, add or adjust tests, and where useful, confirm that a test fails when the behaviour is broken.
- **Ask before long or expensive runs** when the user hasn't asked for them. They may prefer to run the full test suite themselves.
- **Don't commit or push unless asked.** Commit messages follow Conventional Commits (`feat: …`, `feat(logging): …`).

### Environment notes (Windows development machine)

- Git Bash and PowerShell are both available. Heredocs and `node -e` strings containing backticks or `$` can be expanded by Git Bash; write files with the editor tools instead.
- `curl.exe` may garble non-ASCII command-line arguments. Pass such text from a file (`-F "message=<file"`).
- `core.autocrlf=true`, and `.gitattributes` forces LF for `*.sh`, systemd units and `*.conf.example`. "LF will be replaced by CRLF" warnings are harmless.
- To stop a background server, find the process listening on its port (`Get-NetTCPConnection -LocalPort <port>`) and stop it.

## Commands

```bash
npm install
cp .env.example .env              # then set TELEGRAM_BOT_TOKEN
npm run dev                       # watch mode
npm run build && npm run prod     # production build and run
npm test                          # unit tests
npm run test:e2e                  # end-to-end tests (pinned config in vitest.config.e2e.ts)
npx vitest run -t "<test name>"   # a single test
npm run lint                      # oxlint, type-aware: keep the output empty
npx prettier --check "src/**/*.ts" "test/**/*.ts" "docs/*.md"
bash -n scripts/telehook-watch.sh test/fire.sh   # shell syntax
cd test && ./fire.sh              # interactive manual tester (sends REAL messages for 1-9, h)
docker compose -f deploy/docker-compose.yml up -d --build   # Docker deploy (host port 2929; uses .env)
```

## Definition of done

1. `npm run lint` prints no warnings or errors.
2. `npm run build` succeeds.
3. `npm test` and `npm run test:e2e` pass.
4. Prettier reports no changes for `src`, `test` and `docs`.
5. Docs are updated wherever behaviour, messages or configuration changed:
   - [docs/](docs/README.md): the topic file, [docs/error-catalog.md](docs/error-catalog.md) for any string, and [docs/roadmap.md](docs/roadmap.md) when a roadmap item is done;
   - the top-level [README.md](README.md) for user-facing changes;
   - `.env.example` for configuration.

## Source map

| Path                                                       | Role                                                                                                                | Main symbols                                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `src/main.ts`                                              | Bootstrap: buffered logs, installs `ErrorFileLogger`, disables `x-powered-by`, shutdown hooks, listens on `PORT`    | `bootstrap()`                                                                          |
| `src/app.module.ts`                                        | Root module: `ConfigModule` (global, validated), feature modules, global `ValidationPipe`                           | `AppModule`                                                                            |
| `src/config/env.validation.ts`                             | Environment schema and startup validation                                                                           | `EnvironmentVariables`, `validateEnv()`                                                |
| `src/rate-limit/rate-limit.module.ts`                      | Throttler setup and the global `ThrottlerGuard`                                                                     | `RateLimitModule`                                                                      |
| `src/rate-limit/rate-limit-message.ts`                     | 429 message with the wait in words                                                                                  | `rateLimitMessage()`                                                                   |
| `src/health/health.service.ts`                             | Background `getMe` every 60 s; cached ok/degraded/down; stale after 3 intervals; started in `main.ts`               | `HealthService`, `HealthStatus`                                                        |
| `src/health/health.controller.ts`                          | `GET /health`: body only `{"status":...}`, 200/503, `no-store`, not rate limited                                    | `HealthController`                                                                     |
| `src/logging/logging.module.ts`                            | Provides `ErrorFileLogger`; applies `assignRequestId` to all routes                                                 | `LoggingModule`                                                                        |
| `src/logging/request-context.ts`                           | Request IDs via `AsyncLocalStorage`; `X-Request-Id` header                                                          | `assignRequestId()`, `currentRequestId()`                                              |
| `src/logging/error-file.logger.ts`                         | Console logger that also appends warn/error to daily JSONL files                                                    | `ErrorFileLogger`, `ErrorLogEntry`                                                     |
| `src/telegram/telegram.module.ts`                          | Provides and exports `TelegramService`                                                                              | `TelegramModule`                                                                       |
| `src/telegram/telegram.service.ts`                         | Bot API client: `sendMessage`, `sendPhoto`, `sendDocument`; error mapping; retries                                  | `TelegramService`, `TelegramApiError`, `SendResult`, `TelegramFile`, `SendFileOptions` |
| `src/notifications/notifications.module.ts`                | Wires controller and service; middleware for cross-site and content-type checks                                     | `NotificationsModule`, `rejectCrossSiteRequests()`, `requireSupportedBody()`           |
| `src/notifications/notifications.controller.ts`            | `POST /api/send`; maps uploads to attachments; sets 200/207                                                         | `NotificationsController`, `SendNotificationResponse`                                  |
| `src/notifications/notifications.service.ts`               | Delivery: recipient limit, concurrency (5 chats), caption/reply modes, fallbacks, warnings                          | `NotificationsService`, `DeliveryResult`, `DeliverySummary`                            |
| `src/notifications/multipart-form.interceptor.ts`          | multer parsing, upload limits, error mapping, `chat_ids` normalization                                              | `MultipartFormInterceptor`, `FILES_FIELD`                                              |
| `src/notifications/attachment.ts`                          | Upload → `Attachment`: photo detection by magic bytes, file name cleanup                                            | `Attachment`, `toAttachment()`                                                         |
| `src/notifications/dto/send-notification.dto.ts`           | Request body validation rules and messages                                                                          | `SendNotificationDto`, `TELEGRAM_MAX_MESSAGE_LENGTH`                                   |
| `test/setup.ts`                                            | Shared test setup: blocks unmocked `fetch`, restores mocks                                                          | —                                                                                      |
| `test/notifications.e2e-spec.ts`                           | End-to-end tests of the full app (mocked Telegram)                                                                  | —                                                                                      |
| `test/health.e2e-spec.ts`                                  | End-to-end tests of `GET /health`                                                                                   | —                                                                                      |
| `test/fire.sh`, `test/files/`                              | Interactive manual tester (reads `.env`) and its sample files                                                       | —                                                                                      |
| `scripts/telehook-watch.sh`                                | Server watcher: disk, memory, load, services, URLs; alerts with diagnostics; `send` command                         | `check`, `test`, `send`                                                                |
| `scripts/telehook-watch.conf.example`, `scripts/systemd/`  | Watcher settings template; systemd units for the watcher and for teleHook                                           | —                                                                                      |
| `Dockerfile`, `.dockerignore`, `deploy/docker-compose.yml` | Two-stage non-root image with `HEALTHCHECK` on `/health`; Compose stack on host port 2929, logs volume, `atlas_net` | —                                                                                      |
| `vitest.config.ts`, `vitest.config.e2e.ts`                 | Test configs; the e2e one pins environment values                                                                   | —                                                                                      |
| `.env.example`                                             | Documented configuration template (`.env` is git-ignored)                                                           | —                                                                                      |

Unit tests sit next to their source as `*.spec.ts`.

## Conventions in brief

Details and the reasons behind them are in [docs/development.md](docs/development.md).

- **Imports.** Relative imports end in `.js`. Types in decorated signatures use `import type` (required by `isolatedModules` + `emitDecoratorMetadata`). Mixed imports use inline `type`.
- **Folders.** One folder per concern (`config`, `rate-limit`, `logging`, `telegram`, `notifications`, `health`). There is no `common/` folder; helpers live with the feature that uses them.
- **Configuration.** Read it once in the constructor with `config.get('NAME', { infer: true })` into `private readonly` fields.
- **Constants.** `UPPER_SNAKE_CASE` at the top of the file, each with a `/** … */` explaining the value. Module-private helper functions go at the bottom of the file.
- **Comments.** Explain _why_: constraints, Telegram limits, security reasons. Don't describe what the code plainly does.
- **Error messages are part of the API**, and tests assert them exactly.
  - Validation-style 400s are lowercase, name the field, and use an array: `new BadRequestException(['files must contain at most 5 files'])`.
  - Other HTTP exceptions take a string.
  - Per-chat errors are sentences that say whether delivery is confirmed.
- **DTO decorators run bottom-up**, with the type check closest to the property.
- **Never interpolate `fetch`/undici `error.message` or `cause.message`.** Use `errorCode()`.

## Pitfalls already hit

- **`Buffer` → `Blob` type error.** Cast with `data as Uint8Array<ArrayBuffer>`.
- **`Express.Multer.File` not found.** It needs `"multer"` in the `tsconfig.json` `types` list.
- **multer's `req.body` has no prototype.** Use `Object.hasOwn`.
- **multer limits.** Use `limits.files`, not `maxCount`, so too many files are reported as "Too many files". `defParamCharset: 'utf8'` keeps non-ASCII file names intact.
- **Fake timers.** Create the `expect(promise).rejects` before advancing timers, then await it.

More in [docs/development.md](docs/development.md#pitfalls-learned-the-hard-way).

## Documentation map

| Need                                   | Read                                               |
| -------------------------------------- | -------------------------------------------------- |
| Overview and glossary                  | [docs/README.md](docs/README.md)                   |
| Modules, request pipeline, data flow   | [docs/architecture.md](docs/architecture.md)       |
| HTTP contract                          | [docs/api-reference.md](docs/api-reference.md)     |
| How messages and files are delivered   | [docs/delivery.md](docs/delivery.md)               |
| Bot API client, retries, error classes | [docs/telegram-client.md](docs/telegram-client.md) |
| Environment variables                  | [docs/configuration.md](docs/configuration.md)     |
| Error log and request IDs              | [docs/logging.md](docs/logging.md)                 |
| Threat model and safeguards            | [docs/security.md](docs/security.md)               |
| Tests, `fire.sh`, fake Telegram        | [docs/testing.md](docs/testing.md)                 |
| Deployment and `telehook-watch`        | [docs/integration.md](docs/integration.md)         |
| Conventions, recipes, pitfalls         | [docs/development.md](docs/development.md)         |
| Every error, warning and log string    | [docs/error-catalog.md](docs/error-catalog.md)     |
| Why things are the way they are        | [docs/decisions.md](docs/decisions.md)             |
| Possible future features               | [docs/roadmap.md](docs/roadmap.md)                 |

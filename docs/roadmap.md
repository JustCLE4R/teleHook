# Roadmap: possible features

Every feature idea for teleHook collected so far, grouped by area. None of these are implemented unless marked **done**. Use the IDs (e.g. `SEC-1`) to refer to an item in issues, commits and conversations.

How to read the columns:

- **Fit**: how much it helps teleHook's main purpose, delivering server alerts with diagnostics. ★★★ = high, ★★ = medium, ★ = nice to have.
- **Effort**: S = hours, M = a day or two, L = several days or a new subsystem.
- **Notes**: dependencies, risks and related decisions.

When you implement an item, move it to [Done](#done) with a short note, and update the docs it affects (see [../CLAUDE.md](../CLAUDE.md#definition-of-done)).

## Recommended next

The five items with the best value for the current setup:

1. **SEC-1 API key authentication.** The production instance appears to be reachable from the internet, and teleHook has no login.
2. **AGT-4 heartbeat alerts**, to find out when a whole server goes silent. (OBS-1 `/health` is done and covers teleHook itself.)
3. **MED-6 Skip bad attachments with a warning**, instead of rejecting the alert ([decisions.md D2](decisions.md#d2-strict-validation-reject-instead-of-fix)).
4. **INT-1 / INT-2 Alertmanager and Grafana webhooks**, if those tools are in use.
5. **BOT-1 Acknowledge and snooze buttons**, which stop repeat alerts during an incident.

---

## 1. Security and access (SEC)

| ID     | Feature                                                                      | Fit | Effort | Notes                                                                                                                                     |
| ------ | ---------------------------------------------------------------------------- | --- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-1  | API keys (`Authorization: Bearer` or `X-API-Key`), one per server, revocable | ★★★ | S–M    | Check before the multipart interceptor, so unauthenticated uploads are never buffered ([security.md](security.md#rules-for-contributors)) |
| SEC-2  | Allowed chats per key (key `web-1` may only send to `ops`)                   | ★★  | S      | Builds on SEC-1                                                                                                                           |
| SEC-3  | Per-key rate limits and daily quotas                                         | ★★  | S      | Builds on SEC-1; throttler supports custom trackers                                                                                       |
| SEC-4  | `trust proxy` setting, so the rate limit sees real client IPs behind a proxy | ★★★ | S      | Enable only behind a trusted proxy ([security.md](security.md#rate-limiting))                                                             |
| SEC-5  | IP allow-list inside the app                                                 | ★★  | S      | Alternative to firewall rules                                                                                                             |
| SEC-6  | Built-in HTTPS (certificate and key files)                                   | ★   | S      | Usually a reverse proxy does this                                                                                                         |
| SEC-7  | Mutual TLS (client certificates)                                             | ★   | M      |                                                                                                                                           |
| SEC-8  | HMAC-signed requests (shared secret, timestamp, anti-replay)                 | ★★  | M      | Proves the body wasn't changed                                                                                                            |
| SEC-9  | Audit log: who sent to which chats, when (no message body)                   | ★★  | S      | Could reuse the JSONL logger                                                                                                              |
| SEC-10 | Allowed upload types (e.g. images, text, PDF only)                           | ★   | S      | Detect by content, as photos already are                                                                                                  |
| SEC-11 | Redact secrets (tokens, passwords, keys) from messages and attachments       | ★★  | M      | Regex-based; risk of false positives                                                                                                      |

## 2. Reliability and delivery (REL)

| ID     | Feature                                                                                          | Fit | Effort | Notes                                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------ | --- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| REL-1  | Saved outbox: accept with 202, retry for hours, survive restarts                                 | ★★★ | L      | SQLite or Redis; changes the API contract ([decisions.md D1](decisions.md#d1-stateless-unauthenticated-single-endpoint)) |
| REL-2  | Deduplication by request ID: a resent request isn't delivered twice                              | ★★★ | M      | Needs storage of recent IDs; pairs with REL-1                                                                            |
| REL-3  | Dead-letter list: view and resend permanently failed alerts                                      | ★★  | M      | Needs REL-1                                                                                                              |
| REL-4  | Fallback channels when Telegram fails (email, Slack, Discord, SMS, webhook)                      | ★★  | L      |                                                                                                                          |
| REL-5  | Fallback bot token when the main bot is blocked or rate-limited                                  | ★   | M      |                                                                                                                          |
| REL-6  | Random jitter in retry delays                                                                    | ★   | S      | Retry delays are fixed today ([telegram-client.md](telegram-client.md#retry-policy))                                     |
| REL-7  | Circuit breaker: pause calls while Telegram is down                                              | ★★  | M      |                                                                                                                          |
| REL-8  | Upload once, reuse Telegram's `file_id` for the other chats                                      | ★★  | M      | Saves bandwidth for multi-chat requests                                                                                  |
| REL-9  | Configurable Bot API base URL (self-hosted `telegram-bot-api`, uploads up to 2 GB)               | ★   | S      | `TELEGRAM_API_URL` is a constant today                                                                                   |
| REL-10 | Per-chat pacing to stay under 20 messages/minute in groups                                       | ★★  | M      |                                                                                                                          |
| REL-11 | Async mode (`?async=true`): answer immediately, report later via callback URL or status endpoint | ★★  | M      |                                                                                                                          |
| REL-12 | Caller-set time budget for a request                                                             | ★   | S      |                                                                                                                          |
| REL-13 | Graceful shutdown that waits for in-flight deliveries                                            | ★★  | S      |                                                                                                                          |

## 3. Message features (MSG)

| ID     | Feature                                                                                       | Fit | Effort | Notes                                                                         |
| ------ | --------------------------------------------------------------------------------------------- | --- | ------ | ----------------------------------------------------------------------------- |
| MSG-1  | Optional formatting (Markdown or HTML via `parse_mode`) with escaping helpers                 | ★★  | S      | Plain text stays the default ([api-reference.md](api-reference.md#json-body)) |
| MSG-2  | Severity levels (`info`, `warning`, `critical`): emoji prefix; `info` silent, `critical` loud | ★★★ | S      |                                                                               |
| MSG-3  | Named templates with variables                                                                | ★★  | M      |                                                                               |
| MSG-4  | Long messages: split over 4096 characters, or attach as `.txt`                                | ★★  | S      | Today they're rejected with 400                                               |
| MSG-5  | Inline buttons with links ("Open Grafana", "Runbook")                                         | ★★  | S      | Action buttons need BOT-*                                                     |
| MSG-6  | Silent and protected-content options per request                                              | ★   | S      | `disable_notification`, `protect_content`                                     |
| MSG-7  | Reply to an earlier alert by its ID ("resolved" appears under "problem")                      | ★★  | M      | Needs the message IDs stored                                                  |
| MSG-8  | Forum topics (`message_thread_id`)                                                            | ★   | S      |                                                                               |
| MSG-9  | Pin critical alerts                                                                           | ★   | S      | Needs pin rights in the group                                                 |
| MSG-10 | Edit an existing alert instead of sending a new one                                           | ★★  | M      | Needs stored message IDs                                                      |
| MSG-11 | Delete or expire alerts after a time                                                          | ★   | M      |                                                                               |
| MSG-12 | Link previews on or off                                                                       | ★   | S      |                                                                               |
| MSG-13 | Translation or language per chat                                                              | ★   | L      |                                                                               |
| MSG-14 | Mention the on-call person                                                                    | ★★  | M      | Pairs with RTE-3                                                              |

## 4. Media and attachments (MED)

| ID     | Feature                                                                       | Fit | Effort | Notes                                                                                                             |
| ------ | ----------------------------------------------------------------------------- | --- | ------ | ----------------------------------------------------------------------------------------------------------------- |
| MED-1  | Albums for several photos (`sendMediaGroup`)                                  | ★   | M      | All-or-nothing ([decisions.md D7](decisions.md#d7-message-first-files-as-silent-replies-reply-mode))              |
| MED-2  | Force file mode for an image (keep full quality)                              | ★★  | S      | e.g. a `send_images_as_files` field                                                                               |
| MED-3  | More types: video, audio, voice, animations                                   | ★   | M      |                                                                                                                   |
| MED-4  | Attachments in JSON (base64 or URLs)                                          | ★   | M      | For tools that can't send multipart ([decisions.md D3](decisions.md#d3-multipart-for-files-on-the-same-endpoint)) |
| MED-5  | Server-side fetch of a file by URL                                            | ★   | M      | Must block requests to internal hosts (SSRF)                                                                      |
| MED-6  | Skip empty or oversized files with a warning instead of rejecting the request | ★★★ | M      | Oversized needs a custom multer storage engine                                                                    |
| MED-7  | Compress large logs (gzip/zip) instead of rejecting them                      | ★★  | M      |                                                                                                                   |
| MED-8  | Image processing: shrink, crop very tall screenshots, convert WebP/BMP to PNG | ★   | M      | Adds an image library (e.g. sharp)                                                                                |
| MED-9  | Render text as an image (e.g. a `df` table)                                   | ★   | M      |                                                                                                                   |
| MED-10 | Graph snapshots from Grafana, Prometheus or Zabbix                            | ★★★ | M      | Server or watcher side                                                                                            |
| MED-11 | Captions on files in reply mode (option)                                      | ★   | S      | Removed by request ([decisions.md D7](decisions.md#d7-message-first-files-as-silent-replies-reply-mode))          |
| MED-12 | Thumbnails for documents                                                      | ★   | S      |                                                                                                                   |
| MED-13 | Upload to disk instead of memory, for large files on small servers            | ★★  | M      | `fs.openAsBlob` streams from disk                                                                                 |

## 5. Two-way bot (BOT)

These need teleHook to receive Telegram updates (webhook or long polling), a new subsystem.

| ID    | Feature                                                            | Fit | Effort | Notes                                         |
| ----- | ------------------------------------------------------------------ | --- | ------ | --------------------------------------------- |
| BOT-1 | Acknowledge and snooze buttons on alerts                           | ★★★ | L      | Needs storage and the watcher to respect acks |
| BOT-2 | Chat commands: `/status`, `/silence web-1 1h`, `/ack 123`          | ★★  | L      |                                               |
| BOT-3 | `/chatid` command, so users get their chat ID without `getUpdates` | ★★  | M      |                                               |
| BOT-4 | `/diag web-1`: run diagnostics on demand and reply with a snapshot | ★★  | L      | Needs a channel back to the watcher           |
| BOT-5 | Approval flows ("Restart nginx? Yes / No")                         | ★   | L      | Dangerous; needs strict allow-lists           |

## 6. Integrations (INT)

| ID     | Feature                                                               | Fit | Effort | Notes                                   |
| ------ | --------------------------------------------------------------------- | --- | ------ | --------------------------------------- |
| INT-1  | Prometheus Alertmanager webhook (`/api/hooks/alertmanager`)           | ★★★ | M      | Maps firing/resolved alerts to messages |
| INT-2  | Grafana alerting webhook, with the panel image                        | ★★★ | M      |                                         |
| INT-3  | Uptime Kuma, Zabbix, Nagios/Icinga, Netdata, Checkmk                  | ★★  | M each |                                         |
| INT-4  | Datadog, New Relic, Sentry                                            | ★   | M each |                                         |
| INT-5  | GitHub/GitLab webhooks (CI failures, deploys)                         | ★   | M      | Verify their signatures                 |
| INT-6  | Docker events (container died or restarting)                          | ★★  | M      | Watcher side                            |
| INT-7  | Kubernetes events (CrashLoopBackOff, out-of-memory kills)             | ★   | L      |                                         |
| INT-8  | Generic webhook mapping: JSON paths pick the message from any payload | ★★  | M      |                                         |
| INT-9  | Email-to-Telegram (SMTP receiver)                                     | ★   | M      |                                         |
| INT-10 | Syslog receiver with pattern alerts                                   | ★   | M      |                                         |
| INT-11 | MQTT / IoT sensors                                                    | ★   | M      |                                         |
| INT-12 | Cloud monitoring: AWS SNS, Google Cloud, Azure                        | ★   | M each |                                         |

## 7. Routing and recipients (RTE)

| ID    | Feature                                                                 | Fit | Effort | Notes                                   |
| ----- | ----------------------------------------------------------------------- | --- | ------ | --------------------------------------- |
| RTE-1 | Named groups on the server (`"ops"` → list of chat IDs)                 | ★★★ | S      | Callers stop hard-coding chat IDs       |
| RTE-2 | Routing rules by severity, host or tag                                  | ★★  | M      | Pairs with MSG-2                        |
| RTE-3 | On-call schedules with escalation when nobody acknowledges              | ★★  | L      | Needs BOT-1                             |
| RTE-4 | Quiet hours with a morning digest                                       | ★★  | M      |                                         |
| RTE-5 | `@username` recipients for chats the bot knows                          | ★   | M      | Needs BOT updates                       |
| RTE-6 | Multiple bots, chosen per request or route                              | ★   | M      |                                         |
| RTE-7 | Chat health tracking: stop sending where the bot was blocked or removed | ★★  | M      |                                         |
| RTE-8 | Follow group → supergroup ID changes automatically                      | ★   | S      | The new ID is already in the error text |

## 8. Noise control (NOI)

| ID    | Feature                                                                            | Fit | Effort | Notes                                                   |
| ----- | ---------------------------------------------------------------------------------- | --- | ------ | ------------------------------------------------------- |
| NOI-1 | Deduplication window: the same alert within N minutes is sent once, with a counter | ★★★ | M      | The watcher already repeats only every `REPEAT_MINUTES` |
| NOI-2 | Grouping alerts from many servers into one message                                 | ★★  | M      |                                                         |
| NOI-3 | Flapping detection                                                                 | ★★  | M      | Watcher side is simplest                                |
| NOI-4 | Maintenance windows (silence a host during a deploy)                               | ★★  | S–M    | API call or chat command                                |
| NOI-5 | Digest mode (hourly or daily summaries)                                            | ★   | M      |                                                         |
| NOI-6 | Per-host rate caps                                                                 | ★   | S      |                                                         |

## 9. `telehook-watch` agent (AGT)

| ID    | Feature                                                                                                                                                                                                                                     | Fit | Effort | Notes                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------ | ------------------------------------------ |
| AGT-1 | More checks: certificate expiry, DNS, ping, TCP ports, Docker containers, inodes, swap, disk I/O, temperatures, RAID/SMART, zombie processes, pending updates, failed SSH logins, backup age, replication lag, queue length, log error rate | ★★★ | S each | Listening ports done (`PORT_WATCH`)        |
| AGT-2 | Custom checks: any command, success = OK (`CHECKS="name:command"`)                                                                                                                                                                          | ★★★ | S      |                                            |
| AGT-3 | Warning and critical levels, thresholds per mount point or service                                                                                                                                                                          | ★★  | M      | Pairs with MSG-2                           |
| AGT-4 | Heartbeats: alert when a server stops reporting                                                                                                                                                                                             | ★★★ | M      | Needs teleHook to remember last-seen times |
| AGT-5 | Self-healing: restart a service before alerting, with a limit                                                                                                                                                                               | ★★  | M      |                                            |
| AGT-6 | One-command installer with interactive setup                                                                                                                                                                                                | ★★  | S      |                                            |
| AGT-7 | `.deb`/`.rpm` packages, Ansible role, Docker image                                                                                                                                                                                          | ★   | M      |                                            |
| AGT-8 | Windows (PowerShell) and macOS (launchd) versions                                                                                                                                                                                           | ★   | M      |                                            |
| AGT-9 | Auto-update                                                                                                                                                                                                                                 | ★   | M      |                                            |

## 10. Observability of teleHook (OBS)

| ID    | Feature                                                                           | Fit | Effort | Notes                          |
| ----- | --------------------------------------------------------------------------------- | --- | ------ | ------------------------------ |
| OBS-2 | Prometheus `/metrics`: requests, deliveries, failures by reason, retries, latency | ★★  | M      |                                |
| OBS-3 | Status page with recent failure rates                                             | ★   | M      |                                |
| OBS-4 | Self-alerting: warn an admin chat when the failure rate rises                     | ★★  | M      |                                |
| OBS-5 | OpenTelemetry tracing                                                             | ★   | M      |                                |
| OBS-6 | Log shipping: JSON on stdout for Loki or Elastic                                  | ★   | S      | The error log is already JSONL |
| OBS-7 | Log level set by environment variable                                             | ★   | S      |                                |

## 11. Admin, UI and API (ADM)

| ID    | Feature                                                    | Fit | Effort | Notes                                                |
| ----- | ---------------------------------------------------------- | --- | ------ | ---------------------------------------------------- |
| ADM-1 | Web dashboard: history, failures, resend, chats, test send | ★   | L      | Needs storage (REL-1)                                |
| ADM-2 | Delivery history API: `GET /api/deliveries/:requestId`     | ★★  | M      | Needs storage                                        |
| ADM-3 | Chat API: list known chats, test-ping a chat               | ★   | M      |                                                      |
| ADM-4 | OpenAPI/Swagger docs at `/docs`                            | ★★  | S      | `@nestjs/swagger`                                    |
| ADM-5 | Versioned API (`/api/v1/send`)                             | ★   | S      | Keep `/api/send` as an alias                         |
| ADM-6 | CLI (`telehook send …`) as an npm package or single binary | ★★  | M      | `scripts/telehook-watch.sh send` covers part of this |
| ADM-7 | Client SDKs (Python, Go, Node, PHP)                        | ★   | M each |                                                      |
| ADM-8 | Config reload without a restart                            | ★   | M      |                                                      |

## 12. Deployment and operations (OPS)

| ID    | Feature                                                                | Fit | Effort | Notes                                                       |
| ----- | ---------------------------------------------------------------------- | --- | ------ | ----------------------------------------------------------- |
| OPS-2 | Helm chart                                                             | ★   | M      |                                                             |
| OPS-3 | Several instances with a shared rate limit and queue (Redis)           | ★   | M      |                                                             |
| OPS-4 | Single-file build (Node SEA or bun): no Node install needed on servers | ★   | M      |                                                             |
| OPS-5 | AppArmor or seccomp profile for the container                          | ★   | S      | Compose already sets read-only, non-root, no-new-privileges |
| OPS-6 | Automated releases: CI pipeline, changelog, version tags               | ★★  | M      |                                                             |

## 13. Code quality and maintenance (QA)

| ID   | Feature                                                  | Fit | Effort | Notes |
| ---- | -------------------------------------------------------- | --- | ------ | ----- |
| QA-1 | CI: lint, tests and build on every push (GitHub Actions) | ★★★ | S      |       |
| QA-2 | Contract tests against recorded Telegram responses       | ★   | M      |       |
| QA-3 | Load tests: memory and latency under concurrent uploads  | ★★  | M      |       |
| QA-4 | Mutation testing                                         | ★   | M      |       |
| QA-5 | Dependency update bot (Renovate or Dependabot)           | ★★  | S      |       |

## 14. Beyond alerting (EXT)

| ID    | Feature                                                                               | Fit | Effort | Notes               |
| ----- | ------------------------------------------------------------------------------------- | --- | ------ | ------------------- |
| EXT-1 | Scheduled messages and reminders                                                      | ★   | M      |                     |
| EXT-2 | Daily server reports (uptime, disk trends, top errors)                                | ★★  | M      | Watcher side        |
| EXT-3 | Broadcasts to subscribers with opt-in/opt-out                                         | ★   | L      |                     |
| EXT-4 | Multi-tenant SaaS mode (organisations, users, billing)                                | ★   | L      | A different product |
| EXT-5 | Other messengers behind the same API: WhatsApp, Signal, Matrix, Discord, Slack, Teams | ★   | L      |                     |

---

## Done

Features already in teleHook, for reference:

| Feature                                                                                          | Where documented                                            |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| JSON text messages to many chats, per-chat results (200/207)                                     | [api-reference.md](api-reference.md)                        |
| File attachments over multipart; photos detected by content; photo → file fallback               | [delivery.md](delivery.md#photo-or-document)                |
| Single file sent with the message as its caption; several files as silent replies                | [delivery.md](delivery.md#choosing-the-mode-per-chat)       |
| Retries of temporary failures, with warnings in the response                                     | [telegram-client.md](telegram-client.md#retry-policy)       |
| Text fallback when a captioned file can't be delivered                                           | [delivery.md](delivery.md#caption-mode)                     |
| Cross-site browser protection, strict validation, upload limits                                  | [security.md](security.md)                                  |
| Per-IP rate limit with a countdown in the 429 message                                            | [api-reference.md](api-reference.md#error-responses)        |
| Structured error log (JSONL) with request IDs and retention                                      | [logging.md](logging.md)                                    |
| `telehook-watch` server agent and systemd units                                                  | [integration.md](integration.md)                            |
| Interactive manual tester `test/fire.sh`, reading `.env`                                         | [testing.md](testing.md#manual-testing-with-testfiresh)     |
| QA-6: top-level README aligned with the current version (watcher, docs links, project structure) | [README.md](../README.md)                                   |
| OBS-1: public `GET /health` (ok/degraded/down) from a background `getMe` check, not rate limited | [api-reference.md](api-reference.md#get-health)             |
| OPS-1: Dockerfile (non-root, health check) and `deploy/docker-compose.yml` on port 2929          | [integration.md](integration.md#a-run-telehook-with-docker) |

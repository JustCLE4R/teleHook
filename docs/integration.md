# Connecting your servers

How to get alerts from your own servers into Telegram through teleHook. There are two parts:

- **A. Run teleHook with Docker** on one server on your private network that your other servers can reach (skip this if it already runs).
- **B. Install `telehook-watch` on each server you want to monitor.** It checks the server every minute and, when something breaks, posts an alert with diagnostics attached to teleHook. It runs from a systemd timer (or cron) on that server.

```text
your server ──(telehook-watch: checks every minute)──► teleHook API ──► Telegram Bot API ──► your chats
             POST /api/send (multipart, diagnostics attached)
```

Files in this repository:

| File                                               | Purpose                                                      |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `Dockerfile`, `deploy/docker-compose.yml`          | Runs the teleHook API in Docker on port 2929 (part A)        |
| `scripts/telehook-watch.sh`                        | The watcher, plus a `send` command for your own scripts      |
| `scripts/telehook-watch.conf.example`              | Its settings, installed as `/etc/telehook-watch.conf`        |
| `scripts/systemd/telehook-watch.service`, `.timer` | Runs the watcher every minute on a monitored server (part B) |

---

## A. Run teleHook with Docker

Docker Compose is the supported way to deploy teleHook. The setup follows the other services on the server (Atlas, Rhea, Charon): a two-stage `node:24-slim` image that runs as the non-root `node` user, and a Compose stack in `deploy/`. For development on your own machine, use `npm run dev` instead (see the [README](../README.md#running)).

Requirements: Docker with Compose v2.24+, outbound HTTPS to `api.telegram.org`.

```bash
git clone <your repo URL> telehook && cd telehook
cp .env.example .env && nano .env                 # set TELEGRAM_BOT_TOKEN (required)
chmod 600 .env                                    # it holds the bot token
docker network create atlas_net                   # skip if Atlas already created it
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml ps    # wait for "healthy"
curl -s http://127.0.0.1:2929/health              # {"status":"ok"}
curl -sS http://127.0.0.1:2929/api/send -F chat_ids=<your chat id> -F "message=teleHook is up"   # sends a real message
```

| Setting              | Value                                                                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host port            | `2929`, published on all interfaces, mapped to `3000` in the container. Compose forces `PORT=3000`, so a `PORT` in `.env` has no effect.                                    |
| Configuration        | `../.env` via `env_file` (required: it holds the token). The `.env` is never copied into the image (`.dockerignore`).                                                       |
| Error log            | Named volume `telehook_logs` at `/app/logs` (`ERROR_LOG_DIR=/app/logs`). Read it with `docker compose -f deploy/docker-compose.yml exec telehook cat /app/logs/<file>`.     |
| Health               | Docker `HEALTHCHECK` on `GET /health` every 30 s: healthy for `ok` and `degraded`, unhealthy only for `down` (503, token rejected).                                         |
| Network              | `atlas_net` (external), so Atlas can also check `http://telehook:3000/health` from inside Docker.                                                                           |
| Limits and hardening | 0.5 CPU, 512 MB (uploads are held in memory), read-only root filesystem with a `/tmp` tmpfs, `no-new-privileges`, `init: true`, json-file logs capped at 3 × 10 MB.         |
| Restart              | `restart: unless-stopped`: the container comes back after a crash or a reboot, unless you stopped it.                                                                       |
| Shutdown             | On `stop`, `down` or a redeploy, teleHook stops accepting connections and finishes the requests in flight. Docker waits up to 60 s (`stop_grace_period`) before killing it. |

**Rate limit.** `/api/send` allows 10 requests per minute per client IP by default. Servers on the LAN keep their own IP through Docker's port mapping, so each has its own counter. Requests made from the Docker host itself (for example through `127.0.0.1:2929`, or a tunnel or proxy running on the host) all appear to come from Docker's bridge gateway and share one counter. Raise `RATE_LIMIT_MAX_REQUESTS` in `.env` if that becomes a problem.

### Manage the container

Run these from the repository folder. `dc` stands for `docker compose -f deploy/docker-compose.yml`; set it with `alias dc='docker compose -f deploy/docker-compose.yml'`, or type the full command.

| Task                      | Command                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Status and health         | `dc ps` (the `STATUS` column shows `healthy` or `unhealthy`)                                                                                 |
| Console log               | `dc logs -f telehook` (startup, warnings, errors)                                                                                            |
| Error log files           | `dc exec telehook ls /app/logs`, then `dc exec telehook cat /app/logs/errors-<date>.jsonl`                                                   |
| Apply a `.env` change     | `dc up -d` recreates the container with the new values. `dc restart` is not enough: it keeps the environment the container was created with. |
| Update to the latest code | `git pull && dc up -d --build`, then `docker image prune -f` to delete the old image                                                         |
| Stop / start              | `dc stop` / `dc start`                                                                                                                       |
| Remove (keep the logs)    | `dc down`                                                                                                                                    |
| Remove everything         | `dc down -v --rmi local` deletes the container, the `telehook_logs` volume and the image. Then delete the repository folder.                 |

After an update, check `dc ps` for `healthy` and `curl -s http://127.0.0.1:2929/health`. `.env` is git-ignored, so `git pull` never touches it. If the token is no longer needed anywhere, also revoke it with `/revoke` in @BotFather.

### Exposure

teleHook is meant to run on a private network and **not** be exposed to the internet. It has no authentication (see [security.md](security.md)): anyone who can reach `/api/send` can send messages as your bot.

**Normal setup: LAN only.** Port 2929 is published on all interfaces, so servers on the LAN post to `http://<server-lan-ip>:2929/api/send`, and that is the `TELEHOOK_URL` the watcher uses. The router's NAT is the boundary: never forward 2929. **Docker-published ports bypass ufw**, so a firewall rule on the host does not restrict the port. To limit it to one interface, change `ports` in `deploy/docker-compose.yml`, e.g. `"192.168.1.10:2929:3000"` for the LAN address only, or `"127.0.0.1:2929:3000"` for the host only.

**Temporary public exposure.** If you need to reach teleHook from outside for a while, put authentication in front of `/api/*` for the whole time it is exposed, keep the watchers on the LAN URL, and remove the exposure afterwards. Two ways:

- **Cloudflare Tunnel:** the host's `cloudflared` routes a hostname such as `https://telehook.yudistira.dev` to `http://127.0.0.1:2929`. Without protection, `/api/send` is **public**. Protect `/api/*` with a Cloudflare Access application and let only `/health` bypass it (see [Behind Cloudflare](#uptime-monitoring-with-health)). An Access service token needs two headers (`CF-Access-Client-Id` and `CF-Access-Client-Secret`), and `telehook-watch` sends at most one extra header (`TELEHOOK_HEADER`), so the watcher cannot authenticate through Access: keep it on the LAN URL.
- **nginx with TLS and auth:** publish the port on loopback only (as above) and put nginx in front. **Always** require authentication for `/api/`. `TELEHOOK_HEADER` can carry the basic-auth header. Example:

  ```nginx
  server {
      server_name telehook.example.com;
      # listen 443 ssl; ssl_certificate …; (e.g. via certbot)
      client_max_body_size 60m;            # ≥ MAX_ATTACHMENTS_PER_REQUEST × MAX_ATTACHMENT_SIZE_MB
      proxy_read_timeout 300s;             # teleHook may retry Telegram for a while
      location /api/ {
          auth_basic "teleHook";
          auth_basic_user_file /etc/nginx/telehook.htpasswd;   # htpasswd -c … alerts
          proxy_pass http://127.0.0.1:2929;
          proxy_set_header Host $host;
          proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      }
      # Public status for uptime monitors (GET /health). Exact match: only this
      # path skips authentication; /api/ above still requires it.
      location = /health {
          limit_except GET { deny all; }   # GET also allows HEAD
          proxy_pass http://127.0.0.1:2929;
          proxy_set_header Host $host;
          proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
          proxy_read_timeout 5s;
      }
  }
  ```

### Uptime monitoring with `/health`

`GET /health` answers `200 {"status":"ok"}`, `200 {"status":"degraded"}` or `503 {"status":"down"}` from a background Telegram check (contract in [api-reference.md](api-reference.md#get-health)). It needs no credentials.

On the private network, a monitor such as Atlas checks it directly: over the shared Docker network at `http://telehook:3000/health`, or from the LAN at `http://<server-lan-ip>:2929/health`. Check it after a deploy:

```bash
curl -si http://127.0.0.1:2929/health
# expect: HTTP/1.1 200, Cache-Control: no-store, body {"status":"ok"}
```

While teleHook is exposed publicly, whatever authenticates `/api/*` must let `/health` through, as in the `location = /health` block above, if a monitor checks the public URL.

**Behind Cloudflare** (only while exposed through a tunnel). None of this lives in the repo; set it in the Cloudflare dashboard for the zone:

- **Cache:** Cloudflare does not cache JSON by default and honours `Cache-Control: no-store`. To be explicit, and to override any "Cache Everything" page rule, add a Cache Rule: _URI Path equals `/health`_ → **Bypass cache**. Check that no Page Rule or Transform Rule rewrites or redirects `/health`.
- **Cloudflare Access:** if an Access application protects the hostname, add a second application for exactly `telehook.yudistira.dev/health` with a **Bypass** policy (Include: Everyone). Otherwise Atlas is redirected to the Access login page on another host, which it counts as down.
- **WAF and bots:** Bot Fight Mode, Browser Integrity Check or a managed challenge would answer Atlas with a challenge page. If one is enabled, add a WAF custom rule _URI Path equals `/health`_ → **Skip** those features. Keep a Cloudflare rate-limiting rule on the path if you want edge protection.
- **Redirects:** "Always Use HTTPS" redirects only on the same host, which Atlas follows. Monitor the `https://` URL anyway.

**Rate limit.** teleHook does not rate-limit `/health`: a request only reads the cached status, so it costs almost nothing, and a monitor can never get a 429 because other clients share an IP. For abuse protection, add a Cloudflare rate-limiting rule on _URI Path equals `/health`_ (generous, e.g. 60 requests per minute per IP), or nginx `limit_req` in the `location = /health` block.

---

## B. Install `telehook-watch` on a monitored server

Requirements: Linux with bash 4.4+, curl 7.52+, coreutils, procps, and systemd (or cron). Optional: `flock` (prevents overlapping runs), `logger` (writes to syslog/journal).

### 1. Copy the files

From your machine with this repository:

```bash
scp scripts/telehook-watch.sh scripts/telehook-watch.conf.example \
    scripts/systemd/telehook-watch.service scripts/systemd/telehook-watch.timer \
    user@your-server:/tmp/
```

On the server:

```bash
sudo install -m 755 /tmp/telehook-watch.sh /usr/local/bin/telehook-watch.sh
sudo install -m 600 /tmp/telehook-watch.conf.example /etc/telehook-watch.conf
sudo nano /etc/telehook-watch.conf
```

If the repository was cloned on Windows, make sure the script has LF line endings (`sed -i 's/\r$//' /usr/local/bin/telehook-watch.sh`), or bash will fail with `$'\r': command not found`.

### 2. Configure

The minimum settings:

```bash
TELEHOOK_URL="https://telehook.example.com/api/send"     # or http://127.0.0.1:3000/api/send on the same host
TELEHOOK_CHAT_IDS="123456789,-1001234567890"
TELEHOOK_HEADER="Authorization: Basic $(printf 'alerts:password' | base64)"   # only behind an auth proxy
```

Then pick the checks:

| Setting                     | Default | Alerts when                                                                                                                              |
| --------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `DISK_MAX_PERCENT`          | `90`    | Any filesystem is at least this full (tmpfs, overlay, snap and similar are skipped; `DISK_EXCLUDE` is a regex of mount points to ignore) |
| `MEM_MIN_AVAILABLE_PERCENT` | `10`    | `MemAvailable` drops below this share of RAM                                                                                             |
| `LOAD_MAX_PER_CPU`          | `2.0`   | The 5-minute load average divided by the CPU count exceeds this                                                                          |
| `SERVICES`                  | empty   | A listed systemd unit is not `active` (e.g. `"nginx docker postgresql"`)                                                                 |
| `URLS`                      | empty   | A listed URL does not answer 2xx/3xx within `URL_TIMEOUT` seconds (redirects are followed)                                               |
| `PORT_WATCH`                | empty   | A listed TCP/UDP port is not listening, or `PORT/PROCESS` is held by another process (e.g. `"22/sshd 80/nginx 2929/docker-proxy"`)       |

And what gets attached:

| Setting          | Default | Meaning                                                                                      |
| ---------------- | ------- | -------------------------------------------------------------------------------------------- |
| `LOG_FILES`      | empty   | The last `LOG_LINES` (200) lines of each readable file are attached                          |
| `MAX_FILES`      | `5`     | Keep ≤ the server's `MAX_ATTACHMENTS_PER_REQUEST`                                            |
| `MAX_FILE_BYTES` | 9 MiB   | Larger files are cut to their last N bytes; keep below the server's `MAX_ATTACHMENT_SIZE_MB` |

`PORT_WATCH` entries are separated by spaces or `|`. The process is matched by name prefix, case ignored, against what `ss -tulnp` shows (`netstat -tulnp` when `ss` is missing). A port published by Docker shows `docker-proxy`, or no process at all when Docker's userland proxy is off, so list such ports without a process. Only root sees the process of every socket: run as another user, the watcher tries `sudo -n`, and a port whose process it cannot see is reported as "listening, but its process cannot be seen" rather than as held by the wrong process. If neither tool works, it reports one `Cannot check ports` problem instead of every port as down.

Alert behaviour: `REPEAT_MINUTES` (60) re-alerts about a problem that lasts, `NOTIFY_RESOLVED` (1) sends a "resolved" message when it clears, and `STATE_DIR` (`/var/lib/telehook-watch`) remembers what was reported.

### 3. Test

```bash
sudo telehook-watch.sh test
```

You should receive "🧪 Test alert from <host>" with `diagnostics.txt` attached, and see teleHook's JSON response. To see a real alert, temporarily set `DISK_MAX_PERCENT=1` and run `sudo telehook-watch.sh check`.

### 4. Schedule

With systemd:

```bash
sudo install -m 644 /tmp/telehook-watch.service /tmp/telehook-watch.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now telehook-watch.timer
systemctl list-timers telehook-watch.timer       # next run
journalctl -t telehook-watch -f                  # what it did
```

Or with cron (`sudo crontab -e`):

```cron
* * * * * /usr/local/bin/telehook-watch.sh check
```

### 5. Update or remove

**Update** the script (your settings in `/etc/telehook-watch.conf` are kept). Copy the new `scripts/telehook-watch.sh` to `/tmp/` as in step 1, then:

```bash
sudo install -m 755 /tmp/telehook-watch.sh /usr/local/bin/telehook-watch.sh
sudo telehook-watch.sh test                      # sends a test alert through the new version
```

Compare `scripts/telehook-watch.conf.example` with your `/etc/telehook-watch.conf` for new settings; missing ones use their defaults. The timer picks up the new script on its next run. If the `.service` or `.timer` files changed, install them again and run `sudo systemctl daemon-reload`.

**Remove:**

```bash
sudo systemctl disable --now telehook-watch.timer
sudo rm /etc/systemd/system/telehook-watch.service /etc/systemd/system/telehook-watch.timer
sudo systemctl daemon-reload
sudo rm /usr/local/bin/telehook-watch.sh /etc/telehook-watch.conf
sudo rm -rf /var/lib/telehook-watch              # state: open problems and last alert times
```

With cron, delete the line from `sudo crontab -e` instead of the systemd steps.

## What an alert looks like

One message per run, listing every current problem, with the diagnostics as files replying to it (silently):

```text
🔥 web-1: 2 problem(s)
• Disk / is 93% full (limit 90%)
• Service nginx is failed
   ↳ diagnostics.txt        uptime, load, memory, disks, top CPU/memory processes, failed units, kernel messages, watched ports
   ↳ nginx.journal.txt      last 200 journal lines of the failed service
   ↳ error.log              last 200 lines of each LOG_FILES entry
```

- A problem alerts when it first appears, then again every `REPEAT_MINUTES` while it lasts. Runs in between stay quiet.
- When it clears: `✅ web-1: 1 problem(s) resolved` / `• was: Disk / is 93% full (limit 90%)`.
- With a single attachment, teleHook sends one post with the alert as its caption (see [delivery.md](delivery.md)).

## Reliability built in

- **teleHook unreachable:** curl retries 3 times, 5 seconds apart (`--retry-connrefused`). teleHook itself retries Telegram for up to about 47 s, so the script waits up to `SEND_TIMEOUT` (180 s).
- **Files rejected** (400/413, e.g. limits lower on the server than in the script): the alert is re-sent as text only, so it is not lost. Other 4xx answers are not re-sent this way, because the files were not the problem.
- **Rate limited** (429): curl's own retries come first; if teleHook still refuses, the script waits as long as its `Retry-After` header says (at most `RATE_LIMIT_MAX_WAIT`, 60 s) and tries once more, files included.
- **Long messages** are cut to 4000 bytes with a `[truncated]` line, without splitting a UTF-8 character, whatever the system locale (Telegram refuses invalid UTF-8).
- **Failed delivery:** the problem is not marked as reported, so the next run tries again.
- Empty files are never attached (teleHook would reject the whole request).
- The message is sent from a file, so emoji and text starting with `@` arrive unchanged.
- Each request carries `X-Request-Id: telehook-watch-<host>-<time>`, which you can find in teleHook's error log. The host part is cut to 38 characters so the ID stays within teleHook's 64-character limit.
- Overlapping runs are prevented with `flock`.

## Use it from your own scripts

The `send` command delivers any message with files, using the same settings and fallbacks:

```bash
# After a backup
if ! /usr/local/bin/backup.sh > /tmp/backup.log 2>&1; then
    telehook-watch.sh send "❌ Backup failed on $(hostname)" /tmp/backup.log
fi

# After a deploy
telehook-watch.sh send "🚀 Deployed $(git rev-parse --short HEAD) to $(hostname)"

# Wrap any cron job: alert with its output when it fails
out=$(mktemp); /usr/local/bin/nightly-job > "$out" 2>&1 || telehook-watch.sh send "nightly-job failed on $(hostname)" "$out"; rm -f "$out"
```

A config file other than `/etc/telehook-watch.conf` can be used with `TELEHOOK_WATCH_CONF=/path/to.conf telehook-watch.sh …`. Settings in the config file override environment variables.

## Without the script

Any tool that can send HTTP can post directly. See [api-reference.md](api-reference.md#examples):

```bash
curl -sS https://telehook.example.com/api/send -u alerts:password \
  -F "chat_ids=123456789" --form-string "message=Disk full on $(hostname)" -F files=@/tmp/df.txt
```

## Troubleshooting

| Symptom                                          | Check                                                                                                                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TELEHOOK_URL and TELEHOOK_CHAT_IDS must be set` | `/etc/telehook-watch.conf` exists and is readable by the user running the script                                                                                 |
| `alert not accepted by teleHook (HTTP 000)`      | The server cannot reach `TELEHOOK_URL` (firewall, DNS, TLS); the curl error follows in the log                                                                   |
| `HTTP 401`                                       | Proxy authentication: check `TELEHOOK_HEADER`                                                                                                                    |
| `HTTP 403 Cross-site requests…`                  | Something adds an `Origin` header; plain curl doesn't                                                                                                            |
| `HTTP 429`                                       | teleHook's rate limit; behind a proxy all servers share one IP (see part A)                                                                                      |
| `HTTP 207` with per-chat errors                  | Delivery to some chats failed: wrong chat ID, bot blocked or not in the group; see [error-catalog.md](error-catalog.md#4-per-chat-error-in-dataresults-http-207) |
| Alert repeats every minute                       | `STATE_DIR` is not writable, so nothing is remembered                                                                                                            |
| `Port … process cannot be seen`                  | The watcher is not running as root; the systemd unit and `sudo crontab` run it as root                                                                           |
| Never alerts                                     | Run `sudo telehook-watch.sh check` by hand with a low threshold; check `journalctl -t telehook-watch`                                                            |
| `$'\r': command not found`                       | Windows line endings: `sed -i 's/\r$//' /usr/local/bin/telehook-watch.sh`                                                                                        |

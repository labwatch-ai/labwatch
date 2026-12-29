# Deployment, operations and maintenance

This is the runbook used to put LABWATCH on one **Fly.io Sprite** and keep it healthy. The deployed instance is `labwatch` in the `personal` organization (`adriel-joseph`), live at <https://labwatch-caqrw.sprites.app/>. No container image, build step or npm install is required on the Sprite; Node.js 26 is part of the Sprite base environment and the app uses only Node built-ins.

> **Billing note:** the deployment runs on Fly.io's Free plan with the temporary welcome credit and no card. See [EVALUATION.md](EVALUATION.md#11-costs-actually-incurred). Keeping the live URL up after the credit expires needs a payment method or credit; that decision was intentionally left to the owner.

## 1. Prerequisites

- A Fly.io account and organization. The CLI must be authenticated (`fly auth login`); in this build it was logged in through the CLI browser flow.
- `flyctl`/`fly` (v0.5.x used here).
- A Box account (free Individual is sufficient) and a Fly.io Box OAuth connection.
- Groq and OpenRouter API keys, stored in Fly.io custom API connectors — **never** in the Sprite or repository.
- Node.js ≥ 22.5 locally only for development and tests (the Sprite has Node 26).

## 2. Create the Sprite

```bash
fly sprites create labwatch -o personal \
  --max-cpus 1 --max-ram-gb 1 --max-disk-gb 10 \
  --idle-timeout 2m --skip-console
```

- Use at least a 10 GB disk: creation with a 5 GB disk failed on the selected base image.
- 1 CPU / 1 GB RAM / 10 GB disk with a 2-minute idle timeout was comfortably within the Free-plan contribution and enough for the app, SQLite, and the 10 MB demo video.
- `--idle-timeout 2m` lets the Sprite pause when idle and wake on the next request.
- Record the Sprite URL (`https://<name>-<suffix>.sprites.app`); it was `https://labwatch-caqrw.sprites.app` in this build.

Check state:

```bash
fly sprites list -o personal
fly sprites config -o personal labwatch
```

## 3. Connectors (credentials stay in Fly.io)

### 3.1 Box

1. In the Fly.io dashboard: **Sprites → Connectors → Add connector → Box**, choose the Sprite `labwatch`, continue with Box and approve access. The OAuth token is stored encrypted in the Fly.io organization.
2. Restrict the access policy. The Box integration grants a `root_readwrite` provider scope; LABWATCH constrains what its code can do with a name-prefix policy and endpoint allowlist. Example (replace the connection ID):

```json
{
  "access_policy": {
    "allow_all": false,
    "name_prefix": "labwatch",
    "allowed_endpoints": [
      "/2.0/folders",
      "/2.0/folders/*",
      "/2.0/files/*",
      "/upload/files/*"
    ]
  }
}
```

```bash
fly sprites api /v1/oauth/connections/<BOX_CONNECTION_ID> -X PUT \
  -H 'Content-Type: application/json' --data-binary @box-policy.json
```

3. Confirm the Box connection appears alongside the custom API connectors:

```bash
fly sprites api /v1/oauth/connections
```

4. The OAuth access token has a one-hour lifetime; the Fly.io connector refreshes it. A live Box read after the first expiry succeeded. If the connection is ever revoked, reconnect Box from the dashboard and re-run the policy update.

### 3.2 Groq

Create a **custom API connector** in the Fly.io dashboard (or API) with:

- Name/prefix policy: `name_prefix: "labwatch"`, `allow_all: false`
- Allowed endpoint: `/chat/completions`
- Base URL: `https://api.groq.com/openai/v1`
- Auth: Bearer header with a Groq API key created for this project (the key is held by Fly.io, not the app)
- Provider key alias: `labwatch-groq`

### 3.3 OpenRouter

Same pattern:

- Name/prefix policy: `name_prefix: "labwatch"`, `allow_all: false`
- Allowed endpoint: `/chat/completions`
- Base URL: `https://openrouter.ai/api/v1`
- Auth: Bearer header with an OpenRouter key (held by Fly.io); free model variant is capped at 50 requests/day until credits are purchased, so it is a third-priority fallback.
- Provider key alias: `labwatch-openrouter`

Do not add the keys to `.env` or the Sprite environment. The app discovers gateway URLs from `http://sprite.internal/v1/gateway/list` and sends no `Authorization` header.

### 3.4 Verify connectors from inside the Sprite

```bash
fly sprites exec -o personal -s labwatch -- sh -lc 'sprite-env connectors find box'
fly sprites exec -o personal -s labwatch -- sh -lc 'sprite-env connectors find labwatch-groq'
fly sprites exec -o personal -s labwatch -- sh -lc 'sprite-env connectors find labwatch-openrouter'
```

From the app:

```bash
curl -s https://labwatch-caqrw.sprites.app/api/status | jq '.box, .model'
```

Expected: `box.connected=true`, `box.gatewayReachable=true`, `model.connected=true` with three routes.

## 4. Upload the application

The Sprite runs the repository directly from `/home/sprite/labwatch`.

### 4.1 Build a clean release archive (do this outside the Sprite)

Include `server.js`, `package.json`, `src/`, `public/`, `content/`, `scripts/`, `tests/`, `LICENSE`, `README.md` and `docs/`. Exclude `data/*.sqlite*`, `.env`, `.git`, `.tools`, `node_modules`, and any credentials. The release tar used for this build was ~10.6 MB, dominated by the hosted demo video.

```powershell
# from the repository root; stage a top-level labwatch/ folder so extraction is predictable
$stage = 'C:\temp\lw-release\labwatch'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null
foreach ($item in 'server.js','package.json','src','public','content','scripts','tests','LICENSE','README.md','docs') {
  Copy-Item $item (Join-Path $stage $item) -Recurse -Force
}
New-Item -ItemType Directory -Force (Join-Path $stage 'data') | Out-Null
tar -czf labwatch-release.tar.gz -C (Split-Path $stage) labwatch
```

### 4.2 Push and extract

```bash
fly sprites file push -o personal -s labwatch labwatch-release.tar.gz /tmp/labwatch-release.tar.gz
fly sprites exec -o personal -s labwatch --timeout 2m -- sh -lc \
  'tar -xzf /tmp/labwatch-release.tar.gz -C /home/sprite && mkdir -p /home/sprite/labwatch/data'
```

The archive contains a top-level `labwatch/` directory, so extraction into `/home/sprite` produces `/home/sprite/labwatch/...`. The existing `/home/sprite/labwatch/data` directory is left in place by extraction. Confirm with `ls /home/sprite/labwatch`.

### 4.3 Register the service

```bash
fly sprites services register -o personal labwatch http \
  --port 8080 --protocol http --restart always \
  --cwd /home/sprite/labwatch \
  --env PORT=8080 \
  --env LABWATCH_RUNTIME=sprite \
  --env LABWATCH_DATA_DIR=/home/sprite/labwatch/data \
  -- node server.js
```

- Service name `http` is the one the Sprite URL routes to.
- `LABWATCH_RUNTIME=sprite` tells the app it may use the Sprites connector gateway and Box.
- No secrets are passed via `--env`. `PORT` and the data path are the only runtime configuration needed.
- Data (SQLite) persists in `/home/sprite/labwatch/data/labwatch.sqlite`. It is excluded from Git and the release archive; extracting a new archive does not delete it.

### 4.4 Make the URL public

```bash
fly sprites config update -o personal labwatch --url-auth public
fly sprites url -o personal labwatch
```

Public URL in this build: `https://labwatch-caqrw.sprites.app`. The Sprite service's direct URL (`https://http--labwatch--default--adriel-joseph.sprites.app`) is also public when the Sprite URL auth is public.

### 4.5 Seed the Box teaching vault

From inside the Sprite:

```bash
fly sprites exec -o personal -s labwatch --timeout 3m -- \
  sh -lc 'cd /home/sprite/labwatch && LABWATCH_RUNTIME=sprite node scripts/seed-box.js'
```

This creates **LabWatch Teaching Vault** if absent, uploads the nine files from `content/box/`, and uploads a new Box file version when local content changes. It verifies the listing from Box. Re-run it after any change to `content/box/`.

### 4.6 Verify

```bash
curl -s https://labwatch-caqrw.sprites.app/api/health
curl -s https://labwatch-caqrw.sprites.app/api/status
curl -s https://labwatch-caqrw.sprites.app/api/vault
curl -sI https://labwatch-caqrw.sprites.app/demo/labwatch-demo.mp4
```

Expected: health 200 with `documents:66`, `benchmarks:220`; status with Box connected, gateway reachable, model connected and usage counters; vault source `box` with 9 files; demo video `206`/`video/mp4` on a range request.

A complete regression pass is:

```bash
node scripts/browser-qa.js --base=https://labwatch-caqrw.sprites.app
```

This uses live model calls (knowledge + scenario turns) and archives a test report to Box; run sparingly against free tiers.

## 5. Updating the deployment

1. Pull the latest source.
2. Run `npm test`, `npm run validate:library`, and `npm run eval` locally.
3. Build a fresh release archive (Section 4.1).
4. Push and extract over `/home/sprite/labwatch`; `data/` stays in place.
5. If `content/box/` changed, re-run the Box seed; if only `content/library/`, `content/benchmark/`, `public/`, `src/` or `server.js` changed, no Box seed is required.
6. Restart: `fly sprites services restart -o personal labwatch http`; check `fly sprites services status -o personal labwatch http` and `/api/health`, `/api/status`, `/api/vault`.
7. Update the GitHub repo (same commit) and, if the demo changed, re-upload the MP4/poster and rerun the demo page check.

Avoid committing or pushing `data/` or credentials. If a prompt/safety change is made, re-run the relevant behavioural spot-check and record it in `docs/EVALUATION.md`.

## 6. Routine operations

### Logs

```bash
fly sprites services logs -o personal labwatch http
# or, inside the Sprite:
fly sprites exec -o personal -s labwatch -- sh -lc 'sprite-env services logs http --lines 100'
```

The server logs JSON lines (`labwatch_startup`, `labwatch_listening`, request failures) without secrets. Provider error bodies are not logged with keys; model audit rows are in SQLite (`model_audit`) and usage counters in `ai_usage`.

### Health and status

- `/api/health` — process liveness, version, document and benchmark counts, uptime; no external calls. Good for uptime monitors.
- `/api/status?refresh=1` — forces live connector/model probes; includes Box reachability, model route state/cooldowns, UTC-day call counts, remaining calls, library/benchmark counts, database stats. Use sparingly (it makes gateway calls).
- `/api/vault?refresh=1` — real Box listing (or labelled local mirror).
- `/api/evidence/box-status` — connector probe.

### Model budget

- Global cap: 180 model calls per UTC day (`DAILY_MODEL_CALL_LIMIT`), enforced in `src/model-router.js`; per-conversation limit 24 messages.
- Counters reset at UTC midnight. `model.usage.calls` and `remainingCalls` are shown in `/api/status` and the UI.
- If a route returns 429/5xx/auth/network/malformed output, it enters cooldown and the next route is tried; if all fail, the agent returns the labelled offline grounded answer.
- To change the cap, set the constant deliberately in `src/config.js`, redeploy, and consider the provider terms and spend risk. No paid plan or purchase is made automatically.
- To add/rotate provider keys, update the Fly.io custom API connector(s); no code change is needed. To revoke a route, disable/remove the connector.

### Box vault

- Seed: `LABWATCH_RUNTIME=sprite node scripts/seed-box.js` inside the Sprite.
- The vault is `LabWatch Teaching Vault`; archived reports go to `Shift Reports — Synthetic`.
- Verify from inside the Sprite (examples in `logs/` during the build were Python gateway scripts; they are not part of the deployed repo) or by inspecting the Box web UI as the account owner.
- If `LW-QC-001` or another teaching file is edited locally, re-seeding detects the content change and uploads a new version to Box. Version metadata comes from the document front matter; keep front-matter versions aligned with filenames.
- Box connection issues: re-authorize from the Fly dashboard, re-apply the access policy, then confirm `/api/status` and `/api/vault`. The app will continue in local-mirror mode and label it honestly until Box is back.

### Data and backup

- Single SQLite DB: `/home/sprite/labwatch/data/labwatch.sqlite` (+ `-wal`/`-shm` while running).
- No automated backup. For a snapshot, use SQLite's backup or copy the DB while the service is stopped; e.g. inside the Sprite copy to a timestamped file and pull it with `fly sprites file pull`.
- Training sessions and quiz profiles are not precious; losing them affects history only. Do not treat this as durable institutional storage.
- Reset the demo state: stop the service, remove `data/labwatch.sqlite*`, restart. Box archived reports are not removed by this.

### Service lifecycle

```bash
fly sprites services status -o personal labwatch http   # definition + running/ready
fly sprites services restart -o personal labwatch http
fly sprites services stop -o personal labwatch http
fly sprites services start -o personal labwatch http
fly sprites services unregister -o personal labwatch http
fly sprites config -o personal labwatch                  # URL auth, resources, idle policy
fly sprites config update -o personal labwatch --url-auth public
```

The service is registered `restart: always`; the Sprite itself pauses on idle and resumes on demand. First request after a pause may take longer than warm requests.

### URL/auth and access

- `--url-auth public` makes the app reachable without Fly SSO; this was necessary for the Hack-mas entry and the app's no-login design. Set back to a private auth mode if the demo should no longer be public.
- There is no application login. Do not put real patient data, PHI, or confidential material into it. Session IDs are random and act as training-session capabilities only.

## 7. Troubleshooting

| Symptom | Checks | Fix |
|---|---|---|
| `/api/status` says Box not connected / local mirror | `sprite-env connectors find box`; Box OAuth in Fly dashboard; connection policy and expiry; `fly sprites api /v1/oauth/connections` | Reconnect Box OAuth; re-apply policy; confirm `sprite-env` shows the connection; app should recover without code change. Until then it uses the labelled local mirror. |
| Box 403 / authorization errors | Policy endpoint allowlist; the app only calls `/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*`, `/upload/files/*`; scope `root_readwrite` | Restore allowlist entries; re-authorize if scope/connection lost; don't broaden `allow_all`. |
| Model routes unavailable / offline answers | `/api/status` route availability and cooldown; provider keys/rate limits; daily cap; UTC day | Wait for cooldown/UTC reset; check provider free-tier quotas; rotate connector key; for production add paid capacity. The offline fallback is intentional and labelled. |
| Model returns invalid/empty output | Check `model_audit`, server logs, and UI badge; try a retry | Router cooldown/fallback should handle; if persistent, adjust model route or prompt; see behavioural limitations. |
| `seeded` but vault shows local mirror | Is `LABWATCH_RUNTIME=sprite` set for the service? Is `/api/status` gateway reachable? | Register service env correctly; restart; check Sprite connector list. |
| `/demo/labwatch-demo.mp4` doesn't play | File present in `/home/sprite/labwatch/public/demo/`; server supports range; response `206` + `video/mp4` | Re-upload `public/demo/`; restart; verify with a range request. |
| Deployment doesn't persist | Data dir path; file permissions; archive extraction may not have preserved `data/` | Use `LABWATCH_DATA_DIR=/home/sprite/labwatch/data`; ensure dir exists; don't delete data on deploy. |
| Service won't start | `fly sprites services logs ...`; `node --check server.js`; Node version; port 8080 not already bound by another process | Fix code/port; restart; the `http` service is the only process that should bind 8080. |
| Bill/credit concern | `fly billing -o personal`, `fly billing credits -o personal` | Free plan only; no auto-upgrade; add a payment method/credit deliberately if the demo should outlive the welcome credit. |

## 8. Security and incident response

- No provider secrets are on the Sprite. If the app is compromised, revoke/rotate the Fly.io connectors and Box OAuth connection from the Fly.io organization; no repository change is required.
- To take the demo offline immediately: `fly sprites services stop -o personal labwatch http` (or set `--url-auth` to a private mode), then `fly sprites config update` / remove the Sprite if desired. This does not affect Box or provider accounts beyond the connector credentials, which should be revoked separately if exposure is suspected.
- The database contains only training data (synthetic cases, self-entered learner display names/messages/actions/quiz attempts) and model usage/audit metadata. It does not store provider keys or Box tokens.
- Reports archived to Box are synthetic training reports; delete them from the vault if the demo data should be reset.
- No production PHI, no real patient data, no clinical use. See [SECURITY.md](SECURITY.md).

## 9. Current resource/account state (for handover)

- Fly org: personal / `adriel-joseph`; Sprite `labwatch`; 1 CPU / 1 GB / 10 GB; idle 2 min; restart always; URL auth public.
- Connectors: Box + `labwatch-groq` (Groq custom API) + `labwatch-openrouter` (OpenRouter custom API).
- Box vault: **LabWatch Teaching Vault** with nine teaching files and `Shift Reports — Synthetic` containing archived QA/demo reports.
- Model usage: free-tier routes only; daily cap 180; no card.
- Data lives on the Sprite at `/home/sprite/labwatch/data`; repository at <https://github.com/labwatch-ai/labwatch>.
- Submission/entry details and confirmation: [SUBMISSION.md](SUBMISSION.md).

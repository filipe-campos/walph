# Remote access (relay)

Walph Remote lets you follow and drive the Claude sessions of your desktops from any browser, phone included. It has
three parts:

- **the desktop app** (`apps/desktop`), which owns every workspace and Claude conversation;
- **the web app** (`apps/web`), an installable PWA;
- **the relay** (`apps/api`), a small Node.js server that serves the web app and routes the traffic between them.

The relay is single owner: every registered desktop and every paired device belong to the same person, so every device
sees every desktop. It keeps no Claude data. It only stores the registered desktops, the paired devices (with their Web
Push subscriptions) and its VAPID keys, in two JSON files of its data folder (`state.json` and `vapid.json`).

## Topology

```
 desktop ──(outbound wss: /ws/desktop)──▶ relay ◀──(https + wss: /ws/web)── browser (PWA)
                                           │
                                           └──▶ Web Push service ──▶ browser notifications
```

- The desktop opens an **outbound** WebSocket to the relay, so it needs no open port, no port forwarding and no public
  address. It authenticates with the token it received when it was registered.
- The browser loads the web app from the relay and opens its own WebSocket to it, authenticated by the device cookie set
  at pairing.
- The relay forwards the RPC calls of the web app to the desktop (and the results back), fans the desktop events out to
  the browsers (a conversation's full event flow only to the browsers looking at it), and sends the desktop
  notifications as Web Push.

The wire contract lives in `packages/shared/src/remote/` (`protocol.ts` for the WebSocket frames, `http.ts` for the HTTP
endpoints, `rpc.ts` for the methods a browser can call on a desktop).

## Deploying

The relay ships as one Docker image that also contains the built web app. Build it from the repository root:

```sh
docker build -f apps/api/Dockerfile -t walph-relay .
```

Run it with a volume for the data folder:

```sh
docker run -d --name walph-relay \
  -p 8080:8080 \
  -v walph-relay-data:/data \
  -e PUBLIC_URL=https://relay.example.com \
  -e REGISTRATION_TOKEN="$(openssl rand -base64 32)" \
  walph-relay
```

Keep the token you generated: it is typed once in each desktop to register it. Any value of at least 24 characters
works; `openssl rand -base64 32` gives a good one.

**HTTPS is mandatory in production.** Service workers, Web Push and the installable PWA only work in a secure context,
and the device cookie is marked `Secure`. Put the container behind your hosting provider's TLS termination or behind a
reverse proxy (Caddy, nginx, Traefik) that forwards WebSockets. Plain `http://localhost` is accepted for local
development only.

The image runs as a non-root user, listens on port 8080, keeps its state in the `/data` volume and has a health check on
`/healthz`. It shuts down gracefully on `SIGTERM` (sockets closed, state written to disk).

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `PUBLIC_URL` | (required) | Public origin of the relay, e.g. `https://relay.example.com` (no path). Used for the pairing QR code, the notification links and the `Origin` checks. `http://` is only accepted for localhost. |
| `REGISTRATION_TOKEN` | (required) | Secret of at least 24 characters that a desktop presents once to register. |
| `PORT` | `8080` | Listening port. |
| `HOST` | `0.0.0.0` | Listening address. |
| `DATA_DIR` | `/data` | Folder of the state and the generated VAPID keys. |
| `WEB_ROOT` | set by the image | Folder of the built web app. Without it the relay serves only the API. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | generated | Web Push keys, set together. Without them a pair is generated on the first boot and kept in the data folder; changing the keys invalidates every push subscription. |
| `VAPID_SUBJECT` | `mailto:walph@<host of PUBLIC_URL>` | Contact sent to the push services (`mailto:` or `https://`). |
| `TRUST_PROXY` | `false` | Set behind a reverse proxy so the client address (used by the rate limits) comes from `X-Forwarded-For`: `true`, a number of proxy hops, or a comma separated list of proxy addresses. Leave it off when the relay is exposed directly. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Logs are JSON lines on stdout. |

### Running from source

```sh
PUBLIC_URL=http://localhost:8080 REGISTRATION_TOKEN=change-me-to-something-long DATA_DIR=./relay-data \
  pnpm --filter @walph/api dev
```

`pnpm --filter @walph/api build` produces the bundle `apps/api/dist/main.js`, which runs with plain `node`.

## Development

Run the relay and the web dev server side by side, each in its own terminal:

```sh
PUBLIC_URL=http://localhost:8080 REGISTRATION_TOKEN=change-me-to-something-long DATA_DIR="$PWD/relay-data" \
  pnpm dev:api
pnpm dev:web
```

Both commands run from the repository root (`pnpm --filter` starts in the package folder, hence the absolute paths).
Open the web dev server (`http://localhost:5173`, with hot reload). It proxies `/api`, `/ws` (WebSocket) and `/healthz`
to the relay on `http://localhost:8080`; set `WALPH_RELAY_URL` to point it elsewhere. The relay only accepts the web
socket and the state-changing calls from an `Origin` equal to its `PUBLIC_URL`, so the proxy rewrites that header to the
relay's own origin: the browser keeps talking to the dev server while the relay sees its own page. Register a desktop
against `http://localhost:8080` (Settings, Remote access) and pair the browser with the code it shows.

The service worker is only registered in production builds, so the dev server has no offline cache and no Web Push. To
exercise them, build the web app and let the relay serve it (the service worker needs `localhost` or HTTPS):

```sh
pnpm build:web
WEB_ROOT="$PWD/apps/web/dist" PUBLIC_URL=http://localhost:8080 REGISTRATION_TOKEN=change-me-to-something-long \
  DATA_DIR="$PWD/relay-data" pnpm dev:api
```

Then open `http://localhost:8080` directly. After a change to the service worker, reload twice (the new worker takes over
at once, the open page keeps the old one until it reloads) or use "Update on reload" in the browser's devtools.

The end-to-end suite builds the web app, starts a real relay on a free port with a temporary data folder and a fake
desktop, and drives Chromium:

```sh
pnpm --filter @walph/web test:e2e
```

## Desktop setup

1. In Walph, open the settings (Claude Code section) and set **Remote access server** (`remote.serverUrl`) to the
   relay's `PUBLIC_URL`, then turn on **Remote access** (`remote.enabled`). Both keys are user-only: a repository's
   `.walph/settings.json` cannot point your sessions at another server. `https://` is required; `http://` is only
   accepted for a relay on this machine (`localhost`, `127.0.0.1`).
2. Run **Remote Access: Manage** from the command palette (or click the broadcast icon in the status bar). The first
   time, paste the `REGISTRATION_TOKEN`: the desktop registers itself and keeps only its own desktop token, encrypted
   with the OS keychain (`safeStorage`). On Linux without a keychain (`basic_text` backend) registration is refused.
3. The same modal shows the connection state, creates pairing codes (with the QR code) and lists the paired devices,
   where each one can be revoked. **Forget server** unregisters the desktop and deletes its local credentials.

The desktop connects out to the relay (`wss://…/ws/desktop`) and reconnects with backoff (also when the computer wakes
up). A paired device can do what the Claude panel of the window does:

- the Claude sessions of every open workspace: listing workspaces and sessions, reading conversations, answering
  permission requests, questions and elicitations (a URL elicitation page opens on the device), opening, resuming,
  duplicating, rewinding, exporting and closing sessions, prompts with text, images and workspace files (`@path`),
  optionally with the file and selection open in the computer's editor, slash commands and favorite commands (editable
  from the device too), interrupting, and changing mode, model, effort, title and favorite;
- the local commands: `/clear`, `/usage`, `/mcp` (the MCP manager; an MCP login page opens on the device, and when the
  server redirects to `localhost` the device pastes that callback URL back), `/login` and `/logout`. `/login` runs
  `claude auth login` in a hidden terminal on the computer: the device opens the sign-in page and pastes back the code
  it shows. Walph asks the CLI not to open the computer's browser; if a sign-in page opens there anyway, ignore it. One
  sign-in runs at a time: starting one from another device ends the previous one. Signing in or out restarts the idle
  conversations of every window, since the account belongs to the computer;
- bypass mode (no permission prompts) follows the window's rule: offered and accepted only while
  `claude.allowBypassPermissions` is on, and a new session starts in `claude.initialPermissionMode`;
- an edit approved remotely is applied only if the file has no unsaved changes on the desktop and still matches what
  Claude proposed against (otherwise it is refused, or denied back to Claude, as in the window);
- a workspace that is dormant is loaded in the background when a device opens a session there, without changing what
  the window shows, and a workspace a device is following does not hibernate;
- what leaves the desktop is bounded: large images become a note and long texts are cut (the window keeps everything),
  so no frame goes over the relay's limit.

Nothing outside the Claude panel is reachable (no file tree, editor, terminal, git or settings), but the panel itself
runs code on the computer: approving a tool, adding a stdio MCP server or turning on bypass from a device is the same
as doing it at the keyboard.

Notifications follow the desktop's own moments (finished, asked for something, failed) and are skipped for muted
workspaces and for a device that is already looking at that conversation. Every push shows a notification (browsers
revoke subscriptions that receive silent ones); the web app closes a conversation's notifications when it opens it.

## Pairing a browser

1. On a registered desktop, ask for a pairing code. The desktop shows a code (`XXXX-XXXX`) and a QR code.
2. Scan the QR code with the phone, or open the relay in a browser and type the code.
3. The browser becomes a paired device and stays signed in for 400 days. Devices can be listed and revoked from any
   desktop or any paired device.

## Security

- **Tokens are never stored in clear.** Desktop and device tokens are 32 random bytes; the relay keeps only their
  SHA-256 and compares in constant time. The registration token is compared in constant time too.
- **Device cookie.** A paired browser holds its token in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie that scripts
  cannot read.
- **Origin checks.** The browser WebSocket is only accepted with the device cookie and an `Origin` equal to
  `PUBLIC_URL`. Requests that change state on behalf of a cookie must be JSON and come from that same origin.
- **Pairing codes** are random, single use, expire after 5 minutes, and redeeming is rate limited per client address.
  Registration is rate limited too.
- **Strict headers.** The web app is served with a restrictive Content Security Policy, `X-Content-Type-Options`,
  `Referrer-Policy: no-referrer` and HSTS (over HTTPS). Tokens, cookies and `Authorization` headers are never logged.
- **What the relay sees.** Traffic is encrypted by TLS between each peer and the relay, but the relay itself sees the
  messages in clear text (prompts, Claude answers, file names in tool calls). Run it on infrastructure you trust.
- **A paired device drives the computer.** It can approve tools, add MCP servers, switch to bypass (when the desktop
  allows it) and sign the Claude account in or out. Treat it like an SSH key: pair only browsers you control and revoke
  the ones you no longer use.
- **Revocation.** Revoking a device or logging out closes its sockets at once and drops its push subscription.
  Unregistering a desktop closes its socket and invalidates its pending pairing codes.

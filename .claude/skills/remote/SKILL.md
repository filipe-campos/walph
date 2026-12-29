---
name: remote
description: Remote access patterns: the wire protocol (packages/shared/src/remote), the desktop side (apps/desktop/src/main/remote: relay connection, DesktopRpcApi dispatcher, event stream, Web Push, credentials, leases; claude/mirror.ts, claude/remoteRequests.ts), the relay (apps/api) and the remote web app (apps/web). Use when creating or reviewing anything that crosses desktop ↔ relay ↔ web, a new remote RPC method or event, or code in apps/api, apps/web or apps/desktop/src/main/remote.
---

# Remote access (`packages/shared/src/remote`, `apps/desktop/src/main/remote`, `apps/api`, `apps/web`)

Topology, deployment and the user-facing rules: `docs/remote.md`. The desktop owns every piece of Claude state; the
relay only authenticates and routes; the web app rebuilds conversations with the same reducer as the desktop.

## Protocol (`packages/shared/src/remote/`)

- `protocol.ts`: JSON text frames per direction (`DesktopToRelay`, `RelayToDesktop`, `WebToRelay`, `RelayToWeb`),
  `decodeFrame` + one `parse*` per receiver (a frame that does not fit is dropped, never thrown), heartbeat and close
  codes. The desktop authenticates with its first frame (`hello`), never with handshake headers; the web socket with
  the device cookie plus an `Origin` check at the upgrade.
- `rpc.ts`: `DesktopRpcApi` (what a device may ask a desktop) and `desktopRpcSpec` (per-method deadline). A new method
  = an entry in both (the type forces the spec entry), a handler in `remote/dispatcher.ts`, and the web client gets it
  for free from `desktopClient.ts`. The passthrough of `ClaudeApi` methods is a mapped type: keep the signatures in
  line with `ClaudeApi`.
- `types.ts`: workspace ids are a hash of the folder (`remote/workspaces.ts` `remoteWorkspaceId`), stable across
  restarts; conversation ids are not (a desktop restart invalidates them).
- `http.ts`: relay endpoints, DTOs, pairing code alphabet and `normalizePairingCode`, `parseServerUrl`/`relayUrl`
  (https, http only on loopback).

## Desktop (`apps/desktop/src/main/remote/`)

- `service.ts` follows the user-only settings `remote.enabled` / `remote.serverUrl`, keeps one `RemoteStatus`
  (`remote:status` to every view) and owns the session (connection + event stream + push). App-wide, not per view.
- `connection.ts`: Node's WebSocket, backoff with jitter, app-level heartbeat, `reconnectNow` on `powerMonitor`
  resume, fatal close codes stop retrying.
- `dispatcher.ts`: every argument is `unknown` and goes through the `claude/validate.ts` and `claude/mcp.ts` parsers.
  A device can do what the panel does, with the window's own gates: bypass is accepted only as main accepts it from
  the window (`claude.allowBypassPermissions`, reported per workspace as `allowBypassPermissions`); `send` resolves
  `attachments` (workspace-relative) with `resolveInsideRoot` and adds `editorContextOf(wc)` only with `autoContext`;
  an `allow` on an `edit` re-checks the dirty buffer and the disk against `request.original`. MCP logins never open the
  computer's browser (`authenticate(name, { openBrowser: false })`). Local commands are run by the device through
  their own methods (`mcp*`, `usage`, `authStatus`, `logout`, `login*`), never as prompt text. Failures become
  `RemoteFailure` codes (`errors.ts` `toRemoteError`: unexpected errors are logged and sent as a generic text, they
  may carry local paths).
- `claude/remoteLogin.ts`: `claude auth login` in a hidden pty (one at a time, the account is the computer's; a new
  one ends the previous), the sign-in URL scraped from the output (the `code=true` one wins over the `localhost`
  redirect), a no-op `BROWSER` so the CLI does not open the computer's browser where it honours it, and the code
  written back. `loginId` ties the code and a cancel to the run that produced the URL. node-pty reports a killed
  process as `exitCode: 0` plus the signal: only a clean exit of a run nobody ended is a sign-in, and then the idle
  conversations of every view restart (`restartEveryView`, also after a remote `logout`). Account calls build their
  CLI context from the user settings (`remoteAuthStatus`/`remoteSignOut`/`remoteLoginCommand` in `authCli.ts`), so
  they never wake a dormant view.
- Favorites saved by a device are pushed to the view of that folder (`claude:favoriteCommandsChanged`), which reloads
  them.
- Opening and closing tabs goes through the panel: `claude/remoteRequests.ts` `requestFromView` queues a
  `claude:remoteRequest` (`window/viewDelivery.ts`, same wait as "Start with Claude", every request delivered) and
  waits for `claude:remoteDone`; a reload, crash, folder change or the deadline fails it. The renderer side is
  `renderer/src/claudeRemote.ts` + `openForRemote` in `claudeLifecycle.ts` (no focus, no tab switch, the error goes
  back instead of a toast). A session already live in main is returned directly; `claude:start` refuses resuming a
  session already open in the view.
- Dormant workspaces are loaded with `loadWorkspaceInBackground` (`window/windows.ts`); a queued request survives the
  first navigation of that view (only a delivered one dies with a reload), and a request whose caller gave up is
  cancelled. `leases.ts` keeps watched or recently used folders out of hibernation (`remoteWatched`).
- `events.ts`: the full `claude` flow only for the `interest` targets; the workspace list (debounced) whenever a
  summary field changes; everything goes through `projection.ts` (large images become a note, long texts are cut)
  and `service.ts` refuses to send a frame over the relay's limit (an answer becomes a `tooLarge` error).
  `notifications.ts` reuses `notificationContent` and skips muted workspaces; there is no dismiss push (every push
  must show a notification, or iOS revokes the subscription), and the relay skips devices watching the conversation.
- `credentials.ts`: the desktop token is encrypted with the async `safeStorage` API; Linux `basic_text` is refused.
  `WALPH_REMOTE_PLAIN_CREDENTIALS=1` (unpackaged only) keeps it in clear text for E2E.
- `claude/mirror.ts`: the client view of every conversation, kept by `reduceEvent` from the conversation event bus
  (`registry.ts` `onConversationEvent`/`onConversationStarted`), deltas excluded. It is the snapshot a device gets.
  New `ClaudeEvent` variants must keep the mirror, the desktop renderer and the web in line (`permissionResolved`,
  `controls` and `sessionMeta` exist so every client converges after a change made by another one).

## Relay (`apps/api`)

- Imports only `@shared`. `hub.ts` routes RPC (pending calls with a deadline, failed when either side goes),
  events (`workspaces` and `conversationRemoved` to every device, `claude` only to subscribers) and the `interest`
  union, sent right away: the device subscribes and then asks for the snapshot, and the socket order makes the desktop
  see the interest first. Never debounce it.
- Tokens are stored hashed; the state file is written atomically; pairing codes are single use, 5 minutes, rate
  limited. Cookie-authenticated writes need JSON and the right `Origin`.

## Web (`apps/web`)

- Same shape as the desktop renderer: one zustand store (`store.ts`), actions in the modules beside it
  (`desktopActions.ts`, `conversationState.ts` / `conversationEvents.ts` / `conversationSync.ts` /
  `conversationCommands.ts`, `connectionActions.ts`, `authActions.ts`, `pushActions.ts`, `preferencesActions.ts`,
  `routerActions.ts`), pure helpers in `lib/`, pages in `components/`, startup in `bootstrap.ts`.
- Transport: `remote/socket.ts` (`RelaySocket`: rpc with the spec deadline, counted subscriptions renewed after a
  reconnect, `probe()` when the tab comes back, since a phone can keep a dead socket looking open),
  `remote/desktopClient.ts`, `apps/web/src/remote/http.ts`; `link.ts` wraps the socket (tests swap in a fake).
- Ordering: the conversation page subscribes, then asks for the snapshot. While it is in flight that conversation's
  events are held (`lib/eventBuffer.ts`): discarded when the snapshot arrives (it already has them), replayed onto the
  conversation still shown if it fails. A `gone` failure leaves the page; other failures retry with a capped backoff.
  Deltas are batched per frame and flushed before any other event. Every relay `hello` and every new `connectedAt` of
  a desktop re-reads its workspaces and re-snapshots what is on screen. Older pages are prepended only if the
  conversation still starts where expected, shifting `notes[].at`.
- A hidden page unsubscribes from what it shows and resubscribes (with a snapshot) when shown again, so the relay's
  "this device is watching" push suppression stays true.
- `hosts.ts` builds one `ClaudeHost` per workspace (conversation ids are only unique inside a desktop and workspace),
  without the IDE-only capabilities (the edit card falls back to the inline diff); a model change resets an effort the
  new model does not accept, and bypass is offered only when the workspace reports `allowBypassPermissions`.
- Parity with the panel: local commands are intercepted like on the desktop (`/clear` opens a session with the same
  controls and closes the old one, `/mcp` opens the shared MCP manager through an `McpHost`, `/login` a sheet that
  opens the sign-in page on the device and sends back the code, `/logout` a confirm), plus rewind, duplicate, export
  (downloaded), favorites editing, `@` mentions over `projectFiles`, history and drafts in localStorage and the
  `autoContext` toggle. What is shared with the desktop lives in `@ui` (MCP manager, session history, notices,
  favorites popover, prompt menus); only the prompt box itself is per app.
- PWA: `sw/` is built as a second, self-contained entry (served as sw.js at the site root, production only). Push `show` is skipped when a
  every push shows a notification, the page closes the notifications of the conversation it opens, a click focuses a
  client and posts `navigate`. The asset cache keeps only what the current shell references.
- Shared with the desktop through `@ui`: the conversation UI, `UsageReport`, `StatusDot`, `relativeSentence`.
  Code blocks use the portable highlight of `packages/ui/src/lib/codeTokens.ts`.
- `vite.config.ts` proxies `/api`, `/ws` and `/healthz` to the relay on :8080 in dev (rewriting `Origin`).

## Tests

- Unit: `packages/shared/src/remote/*.test.ts`, `apps/desktop/src/main/remote/*.test.ts`,
  `claude/remoteRequests.test.ts`, `renderer/src/claudeRemote.test.ts`, `apps/api/src/*.test.ts`,
  `apps/web/src/**/*.test.ts`.
- E2E: `apps/desktop/e2e/remote.spec.ts` runs the real relay from source (tsx) with the fake Claude SDK and a device
  played by a WebSocket client; `apps/web/e2e/` drives the PWA against an in-process relay and a fake desktop.

# Cursor Drop Theme Authoring Prompt

Build a phone theme for Cursor Drop (落字), a local-first macOS/Windows app: the user scans a QR code, pairs, types or uses the phone's voice input method, taps send, and the desktop pastes at the cursor. Deliver one self-contained static folder; assume no repository or external paths.

## 1. Deliverable

One folder named `<id>` (the manifest `id`): required `manifest.json`, `index.html`, `preview.png`; optional `style.css`, `app.js`, `assets/`.

- Relative paths only (`./style.css`); no leading `/`, `..`, `\`, control chars, `:`, hidden segments (`.` prefix), or symlinks.
- Offline: no external requests or remote assets; static files are public, so no tokens or private data.
- `preview.png`: valid PNG, real first-screen screenshot; recommended 780×1688 (2× 390×844).
- Install under `<data dir>/themes/<id>/`: macOS `~/Library/Application Support/io.github.yinheli.cursordrop/themes/<id>/`; Windows `%APPDATA%\io.github.yinheli.cursordrop\themes\<id>\`. Rescan happens on startup/panel open; invalid themes are skipped. Keep third-party licenses; state `author`/`license` truthfully.

## 2. manifest.json

UTF-8 JSON; no comments, trailing commas, or extra fields. All required except `featured`:

- `schemaVersion`: integer `1`.
- `id`: `^[a-z0-9]+(?:-[a-z0-9]+)*$`, ≤128 chars, equals folder name; immutable after publish.
- `name`, `description`: `{ "zh": non-empty, "en": non-empty }`, no other keys.
- `version`: `major.minor.patch`, no leading zeros/suffixes.
- `author`, `license`: non-empty (SPDX recommended).
- `entry`: `index.html`; `preview`: `preview.png`.
- `order`: 0–9999, ascending.
- `featured`: optional boolean, default `false`.
- `minAppVersion`: `major.minor.patch`; app rejects lower; use `0.1.0`.
- `tags`: 2–4 unique lowercase slugs (same pattern, ≤128 chars).

## 3. Runtime and API

Served for the LAN as `http://<LAN-IP>:<port>/`; QR URL `http://<LAN-IP>:<port>/#pair=<pairToken>`. Same-origin requests only. APIs return JSON (UTC ms); non-2xx errors: `{"error":{"code","message"}}`.

**Pairing.** On load: stored `deviceToken` → `GET /api/session` (`200` authorized; `401` clear); else `pairToken` (saved or URL) → `POST /api/pair/request`, save `requestId`, show waiting, poll `GET /api/pair/status?requestId=...` (~1–1.5 s); else ask to scan the computer QR. Never fake connected. `pending`: wait/cancel; `approved`: save `deviceToken`/`device.name`, clear `pairRequestId`, authorize; `denied`: keep `pairToken`, allow retry; `expired`: allow restart. `401 reapproval_required`: clear token, re-pair with saved `pairToken`, else ask to scan. Network/non-JSON/5xx: retryable error. Pending requests die on app restart; results expire after ~2 min. Save `#pair=<pairToken>` from `location.hash` to `cursordrop.pairToken`, then strip it via `history.replaceState`. `pairToken` only permits pairing requests; access needs the `deviceToken` from Allow. Keep tokens, message text, and clipboard data out of console/titles/URLs/external requests.

**localStorage (shared):** `cursordrop.pairToken`, `cursordrop.deviceToken`, `cursordrop.pairRequestId`, `cursordrop.deviceId` (8–64 `[A-Za-z0-9._-]`), `cursordrop.deviceName` (1–80 chars), `cursordrop.autoEnter` (`"1"`/`"0"`, default off), `cursordrop.sound.<id>` (optional).

**Endpoints** (all except pairing need `Authorization: Bearer <deviceToken>`; auth errors 401 `unauthorized`):

- `POST /api/pair/request`: `{token,deviceId,name,client:"web"}` → `{status:"pending",requestId}`; 403 `invalid_pair_token`, 400 `invalid_request`, 429 `too_many_pending` (max 32 pending; same `deviceId` reuses request; `name` ≤80 chars).
- `GET /api/pair/status?requestId=...`: `{status}` = `pending` | `approved` (+`deviceToken`,`device:{id,name}`) | `denied` | `expired`.
- `GET /api/session`: `{authorized:true,device:{id,name},remembered:true}`; 401 `unauthorized`/`reapproval_required`.
- `POST /api/messages`: `{clientId,text,source,autoEnter}` → 200 `{ok:true,message}` or `{ok:false,code,error,message}`; 400 `empty_text`/`invalid_request`.
- `GET /api/messages?limit=30&before=<id>`: `{messages,hasMore}` newest first; `limit` 1–100; 400 `invalid_request`.
- `DELETE /api/messages/{id}`: `{ok:true}`; idempotent (unknown/deleted id also succeeds); any paired device may delete any saved message; id 1–128 non-control chars; 400 `invalid_request`; 401 `unauthorized`; 500 `internal`.
- `GET /api/themes`: `{themes:[{id,nameZh,nameEn,builtin}],selectedTheme}`.
- `POST /api/theme`: `{themeId}` → `{ok:true,selectedTheme}`; 400 `invalid_request`/`invalid_theme`.

**Sending.** `clientId` (1–128 chars, per device) is an idempotency key: repeating it replays the result without double paste. New sends, resends, and retries after definite failure (`ok:false`/400) use a new key; after unclear outcomes (network, timeout, 5xx, non-JSON), first retry reuses the original, later retries use a new one. `text` is trimmed then stored/landed verbatim (no limit/truncation); `\r\n`→`\n`. `source`: `"text"` (default) or `"dictation"` only for real inserted speech-recognition results; keyboard dictation edited by the user sends `"text"`. `autoEnter` (default `false`): true waits ~40 ms after a successful paste, then presses one unmodified Return, never after failed paste; non-bool → 400; replays add no Enter. `message` fields: `id`, `clientId`, `text`, `source`, `createdAt`, `status` (`delivered`/`failed`), `error`, `errorDetail`, `latencyMs`, `deviceId`, `deviceName`.

`ok:true` + `delivered` means clipboard written and ⌘V/Ctrl+V simulated (+ Enter if enabled); actual insertion depends on the target app. Landing failure still returns HTTP 200 with `ok:false`, `code`, `error`, `status:"failed"`. Codes: `accessibility_missing`, `secure_input`, `clipboard_read`, `clipboard_write`, `target_not_focused`, `paste_failed`, `enter_failed` (pasted, Enter failed), `internal`. Show a localized reason per code + `errorDetail`; never show success; `enter_failed` tells the user to press Enter on the computer. Landing saves/restores the old clipboard (macOS all items; Windows text/files/image; if another app overwrites it, keep the new content). History is permanent by default: phone users can delete one persisted item via `DELETE /api/messages/{id}`; desktop clears all/6/12 months; history is lazy-loaded in pages.

**Themes.** `GET /api/themes` rescans each call; render every returned theme, never hardcode. `POST /api/theme` persists immediately, wakes the desktop panel, and next `GET /`/assets serve it; selecting the current theme succeeds; switching preserves tokens and history.

## 4. UI and interaction

- Mobile-first 390×844; adapt 320/360/390, no horizontal scroll; first screen shows state + input (no marketing page/login) and completes "type → send" at 390×844.
- **Header/brand:** include the shared Cursor Drop "landed cursor" mark beside the 落字 wordmark, not an invented substitute glyph or a tiled badge in the header. Use the 32-unit geometry: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9.4 6.6h8.2M13.5 6.6v18.8M9.4 25.4h8.2" fill="none" stroke="currentColor" stroke-width="2.65" stroke-linecap="round"/><circle cx="23.9" cy="22.3" r="3.2"/></svg>`. On light backgrounds use dark ink beam + `#2b6e49` dot; on dark backgrounds use `#f6f3ea` paper beam + `#b8f56a` signal-green dot. Keep it crisp and aligned with the wordmark; do not add a background tile.
- **Input:** native `<textarea>` with label, placeholder, font-size ≥16px, live Unicode code-point count. No length limit (`maxlength`, `/500`, truncation forbidden). Auto-grow to ~half viewport (e.g. `max(200px, 50vh)`), then scroll inside; send stays reachable at 320–390. `Enter` = newline; `⌘/Ctrl+Enter` = send; disable duplicate submits, show progress. Empty/whitespace: local message, no request, no success. Clear on send/success; on failure restore text unless user typed more. No microphone/dictation/record button; phone voice input method suffices; never fake dictation or claim recording/ASR/audio upload.
- **Truthful states:** cover not paired (scan QR), waiting, denied, expired, reapproval, offline, service error, each with next step/retry. Show delivered only on `ok:true`; otherwise specific reason + retry, never generic "Something went wrong".
- **Auto-enter:** top-bar one-tap "Enter On/Off", default off, no confirmation; `aria-pressed`, visible state text + `aria-label`, explanatory `title`; text visible at 320. Persist `cursordrop.autoEnter` (`"1"`/`"0"`) across themes; all sends/retries/resends carry current value; toggling makes no request (optional cue sound). Never show delivered on `enter_failed`.
- **Theme picker:** visible entry when authorized (recommended top bar), hidden or "after pairing" otherwise. Open calls `GET /api/themes`; list every theme (`nameZh`/`nameEn`) with non-color-only current marker in a scrollable accessible dialog; generic style for unknown themes; truncate long names. Selecting another theme immediately calls `POST /api/theme` (no Save/Apply), disables repeats, shows "Applying…". On success reload keeping tokens: save draft in `sessionStorage` (`cursordrop.themeDraft`) + one-time flag (`cursordrop.themeSwitch="1"`); reload restores draft only if input empty, removes both keys, stays authorized without re-pairing. Selecting current only closes. Failure keeps page and shows `role="alert"` error in overlay: retry network/5xx, refresh list on `invalid_theme`, clear token and re-pair on 401; list failure shows Retry; close if auth lost.
- **History:** fetch only `GET /api/messages?limit=30` on authorized/open; empty state, no fake records. Items show text, time, source, status (omit a redundant per-row “computer”/destination label); failed show reason + Retry (clientId rule), delivered may offer "Send again" (new clientId); persisted delivered/failed rows offer Delete (never pending/local rows). Delete opens a localized confirmation dialog (Cancel/Delete); on confirm call `DELETE /api/messages/{id}`, remove the row only on `{ok:true}`, keep it on failure and show a visible retryable error; 401 forces re-pairing; do not claim success on network/server failure. Deleting the oldest loaded row must still allow loading older messages; if the loaded list becomes empty while `hasMore` was true, reload history. "Load earlier" uses oldest loaded id as `before` while `hasMore`; optional auto-load at edge; keep scroll anchor on older loads, bring new messages into view. Virtualize rows near viewport + overscan; DOM nodes stay ~≤50 across pages; measure variable heights, recompute on resize; never keep all pages. Render text via `textContent`/safe DOM; escape interpolations; never raw `innerHTML`.
- **Appearance/a11y:** distinct design, type hierarchy, palette; state never color-only; contrast ≥4.5:1. Semantic landmarks/headings/labels, native controls, keyboard operable, visible focus; `role="status"`/`aria-live="polite"` for status, `role="alert"` for errors; touch targets ≥44px (secondary text ≥32px tall), body ≥14px; `env(safe-area-inset-*)`; reduced motion disables animation; top bar no overlap/overflow at 320/360/390 (auto-enter text stays visible; optional sound may be icon-only below 360 with `aria-label`); overlay usable at 320×568.
- **Sounds (optional):** Web Audio only (no files), no autoplay (resume after interaction), quiet ~35% default, off switch in `cursordrop.sound.<id>`; reduced motion doesn't affect it.

## 5. Self-test checklist

Verify before delivering; report anything unverifiable:

- [ ] Folder `<id>/` has valid `manifest.json`, `index.html`, `preview.png`; name = `id`; all 13 fields valid, no extras; `entry`/`preview` fixed; 2–4 unique lowercase `tags`; offline and relative-only paths (no `..`, leading `/`, hidden files, symlinks).
- [ ] First open: empty storage shows scan prompt; `#pair=<token>` saves `cursordrop.pairToken` and strips fragment; never fakes connected. Allow saves token; denied/expired/offline show next steps; refresh stays authorized; revoked/`reapproval_required` re-pairs or asks to scan.
- [ ] Input/send: auto-grow, Unicode count, no limit/`maxlength`/truncation; Enter newline, Cmd/Ctrl+Enter sends; empty blocked; no mic button; failure restores unchanged draft; correct `clientId` reuse/new; no fake dictation/ASR.
- [ ] Failures: `ok:false` shows specific code reason + `errorDetail`, never delivered; `enter_failed` asks user to press Enter on computer.
- [ ] Header uses the shared landed-cursor mark (32-unit I-beam + baseline dot, light/dark colors above) beside 落字, with no substitute glyph or tile.
- [ ] History: first request `limit=30`; no fake empty records; `before`/`hasMore` keeps scroll anchor; DOM nodes ~≤50 across pages; text never runs as HTML; persisted rows can be deleted after confirmation, pending rows cannot; failed delete keeps row + visible error; delete + boundary load-more/reload works.
- [ ] Themes/auto-enter: `GET /api/themes` list + current marker; selection applies immediately and reloads keeping draft/tokens/pairing; current closes only; overlay errors/retry/401; auto-enter defaults off, persists in `cursordrop.autoEnter`, gets sent on every request, shows text state at 320; no 320 overflow.
- [ ] Responsive/a11y: no horizontal scroll 320/360/390; first-screen send 390×844; targets ≥44px, input ≥16px; labels/focus/keyboard/live regions/reduced motion; contrast ≥4.5:1; non-color state; overlay usable at 320×568.
- [ ] Privacy/preview: no tokens/text/clipboard in console/title/URLs/external requests; `preview.png` real capture.

## 6. Output

- Give a short design concept and directory tree, then complete runnable files one by one; never omit code or write "same as above"/"omitted".
- Do not paste binary data; save `preview.png` as a real first-screen capture at 390×844 (recommended 780×1688), or provide exact local capture steps.
- Report each self-test result and anything unverifiable.

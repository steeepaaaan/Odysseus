# Implementation Plan: Replace Hydra Cloud with Free Alternative

**Target repository:** `C:\Users\admin\AI\Odysseus-hydra_fork` (fork of `https://github.com/steeepaaaan/Odysseus`)
**Scope:** Personal use only. Do not distribute prebuilt executables. Do not advertise as "cracked Hydra."

---

## Reality Check (Read First)

**Client-side changes alone will NOT unlock Hydra Cloud paid features.**
Subscription enforcement happens on Hydra's servers (`validateOptions` in `src/main/services/hydra-api.ts` lines 638-664). Every paid endpoint (`/profile/cloud-saves/prepare-snapshot`, `/profile/emulation-saves/upload-url`, etc.) checks subscription server-side. Removing `needsSubscription: true` from client code will cause Hydra's API to return errors.

**Therefore:** To replace Hydra Cloud, you must build a **new backend** (e.g., per-user Google Drive) and rewire the app to call it instead of Hydra's paid API. This is a substantial engineering project, not a config toggle.

---

## Current Status (Dec 4 2026)

Phases 0-4 are complete for the personal fork, and the Phase 5 build path is verified. Google Drive is the default cloud-save backend (`ODYSSEUS_CLOUD_BACKEND=google-drive`); setting `ODYSSEUS_CLOUD_BACKEND=hydra` restores the original Hydra Cloud path.

- The Drive backend is implemented behind the existing cloud-save contract, so the sync, conflict-resolution and UI layers did not need to be rewritten.
- The Phase 4 UI shows **Connect Google Drive** instead of the Hydra subscription paywall.
- The packaged app builds and runs from `dist/win-unpacked/Odysseus.exe`.
- Drive upload and restore were verified end-to-end against a real Google account. A restore bug that rejected Drive `accessToken` download entries was found and fixed, with a regression test.
- Setup, architecture and verification steps are documented in [docs/google-drive-cloud-saves.md](../docs/google-drive-cloud-saves.md).
- The original Hydra Cloud architecture remains documented in [06-hydra-cloud-saves.md](06-hydra-cloud-saves.md).

Known limitations: Google Drive API quotas apply, and the pre-existing Windows-only test failures documented in `PHASE_4_HANDOFF.md` are unrelated to cloud saves.

---

## Phase 0: Setup & Side-by-Side Installation

**Goal:** Your fork installs and runs next to official Hydra without conflicts.

### Files to edit

| File                      | Change                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `electron-builder.yml`    | Change `appId` to `com.steeepaaaan.odysseus`, `productName` to `Odysseus`, `win.executableName` to `Odysseus`        |
| `src/main/index.ts`       | Change `PROTOCOL` from `"hydralauncher"` to `"odysseus"`; change `setAppUserModelId` to `"com.steeepaaaan.odysseus"` |
| `package.json` (optional) | Change `"name"` to `"odysseus-launcher"`                                                                             |

### Verification

- Build: `yarn build:unpack`
- Install official Hydra and your `Odysseus.exe` side by side
- Confirm separate Start Menu entries and separate `%APPDATA%` / userData folders
- Confirm `odysseus://` deep links open your app, `hydralauncher://` opens official app

---

## Phase 1: Secret Management (.env)

**Goal:** Never commit API keys to the public fork.

### Files to create/edit

| File           | Action                                                         |
| -------------- | -------------------------------------------------------------- |
| `.gitignore`   | Ensure `.env`, `.env.local`, `*.env` are ignored               |
| `.env.example` | Add template lines for your keys (no real values)              |
| `.env`         | Create locally with your real Google OAuth keys (never commit) |

### Example `.env.example`

```ini
# Your own keys (fill in .env, never commit real values)
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_REDIRECT_URI=http://127.0.0.1:42813/oauth2callback
# Optional: set to "hydra" to keep using Hydra Cloud.
ODYSSEUS_CLOUD_BACKEND=google-drive
```

### Code usage

- Main process: read via `process.env` (dotenv or manual parse)
- Renderer: Vite exposes `RENDERER_VITE_*` prefixed vars via `import.meta.env`

---

## Phase 2: Google Drive Backend (Per-User Storage) ÔÇö Ôťů Complete

**Goal:** Replace Hydra's cloud save API with each user's own Google Drive account.

### Implemented files

| File                                                       | Purpose                                                                     | Status |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- | ------ |
| `src/main/services/google-oauth.ts`                        | OAuth2 loopback flow, token refresh, LevelDB auth record                    | Ôťů     |
| `src/main/services/google-drive.ts`                        | Drive API wrapper: upload, download, list, delete, folder management        | Ôťů     |
| `src/main/services/cloud-backend.ts`                       | Backend dispatch: Google Drive by default, Hydra when explicitly configured | Ôťů     |
| `src/main/services/cloud-save-backend-adapter.ts`          | Maps the cloud-save snapshot/manifest/blob contract onto Drive files        | Ôťů     |
| `src/main/events/cloud-save/google-drive.ts`               | IPC status/connect/disconnect events                                        | Ôťů     |
| `src/renderer/src/hooks/use-cloud-save-backend-status.ts`  | Renderer status hook and `connect-drive` access action                      | Ôťů     |
| `src/main/services/cloud-save/cloud-save-contract.ts`      | Shared snapshot validation; strips Drive `accessToken` before strict checks | Ôťů     |
| `src/main/services/cloud-save/cloud-save-contract.test.ts` | Contract and Drive download-token regression tests                          | Ôťů     |

### Design as implemented

The backend abstraction is the seam: the existing upload, restore, sync, conflict-resolution and UI code continue to call the same cloud-save contract, while `cloud-backend.ts` chooses Drive or Hydra. This avoided editing every Hydra API call site and kept Hydra Cloud available as a fallback.

- Each user authorizes their **own** Google account (no shared account).
- The app uses the non-sensitive `drive.appdata` scope, so it can only see files it created.
- Refresh tokens are stored in the `google-drive-auth` LevelDB record, not in the snapshot files.
- Drive layout: `appDataFolder/odysseus/cloud-saves/game-<shop>-<objectId>/snapshot.json`, with content-addressed blobs under `appDataFolder/odysseus/blobs/<sha256>`.
- Snapshot hashing, sync anchors, conflict resolution and automatic sync remain the original Hydra logic; only the remote transport changed.
- Achievement souvenirs, download sources, custom artwork, emulation cloud saves, and Linux game capture also back up to Drive when Drive is connected; they fall back to Hydra API (subscription required) when Drive is not connected.

---

## Phase 3: Free Feature Preservation

**Goal:** Keep login, leaderboards, friends, chat, and downloads working via Hydra's free API.

### No changes needed (these already work without subscription)

- `src/main/services/hydra-api.ts` login flow (`needsAuth: true`, `needsSubscription: false`)
- `src/main/events/auth/` ÔÇö login/logout
- `src/main/events/friends/` ÔÇö friends list
- `src/main/services/leaderboard-notifications.ts` ÔÇö leaderboards
- `src/main/services/download/` ÔÇö game downloads

### What to avoid

- Do not point these free features at your own backend unless you want to rebuild Hydra's social infrastructure. Keep them talking to `https://api.hydralauncher.gg`.

---

## Phase 4: UI Changes ÔÇö Ôťů Complete

**Goal:** Remove paywall messaging for features now handled by your free backend.

### What changed

- Added the `"connect-drive"` access action alongside `"sign-in"`, `"paywall"` and `"open"`.
- `cloud-save-v2-context.tsx`, `game-options-modal.tsx` and `cloud-saves-section.tsx` now show **Connect Google Drive** instead of the Hydra subscription lock when Drive is configured but not connected.
- Added the `connect_google_drive` locale string.
- Hydra Cloud remains selectable with `ODYSSEUS_CLOUD_BACKEND=hydra`, in which case the original paywall/sign-in behavior is preserved.

### Files changed

- `src/renderer/src/hooks/use-cloud-save-backend-status.ts` (new)
- `src/renderer/src/hooks/index.ts`
- `src/renderer/src/pages/game-details/cloud-save-v2/cloud-save-v2-context.tsx`
- `src/renderer/src/pages/game-details/modals/game-options-modal.tsx`
- `src/renderer/src/pages/settings/emulation/cloud-saves-section.tsx`
- `src/shared/cloud-save-access.ts`
- `src/locales/en/translation.json`

---

## Phase 5: Build & Package

**Goal:** Produce a working local build.

### Version

The app version is bumped to `4.4.3` (package.json). The user-facing title bar shows `4.4.3-Odysseus` via a dedicated `appDisplayVersion` constant (`app.getVersion() + "-Odysseus"`), while plain semver `appVersion` continues to drive API `User-Agent` headers and update/release URLs.

### Commands

```powershell
# Install dependencies (builds native addon automatically)
yarn install

# Typecheck
npm run typecheck

# Build unpacked (easier to test/iterate)
yarn build:unpack

# Or full installer
yarn build:win
```

### Verification checklist

- [x] App launches as `Odysseus.exe` (`dist/win-unpacked/Odysseus.exe`, built Dec 4 2026)
- [ ] Separate from official Hydra (side-by-side) ÔÇö app identity is configured, but the final side-by-side install check was not repeated
- [ ] Login to Hydra free account works ÔÇö unchanged from upstream and not re-verified in the final session
- [x] Google Drive OAuth connects (real account: `hrnakstepan417@gmail.com`)
- [x] Cloud save upload/download works via Drive (snapshot `steam:379430` v1, 28 files, 140,052,540 bytes)
- [x] Restore works end-to-end from the packaged app (`remote-ahead` Ôćĺ `synced`, 25 files written, 3 identical files skipped)
- [x] Restored file hashes match the Drive manifest (28/28 verified independently)
- [x] No hardcoded keys in source
- [x] `.env` is in `.gitignore`
- [x] `npm run typecheck:node` and `npm run typecheck:web` pass
- [x] `cloud-save-contract.test.ts` passes (10/10)

Detailed setup and test commands: [docs/google-drive-cloud-saves.md](../docs/google-drive-cloud-saves.md). The end-to-end evidence is recorded in [PHASE_4_HANDOFF.md](../PHASE_4_HANDOFF.md).

---

## Risk & Scope Summary

| Item                        | Reality                                                                 |
| --------------------------- | ----------------------------------------------------------------------- |
| **Effort**                  | Large ÔÇö replacing Hydra Cloud is rebuilding a sync engine               |
| **Server-side enforcement** | Cannot be bypassed by client edits alone; must replace backend entirely |
| **Google Drive quotas**     | Per-Google-Cloud-Project limits apply (10 GB/day default)               |
| **OAuth app review**        | Required if distributing publicly with sensitive scopes                 |
| **ToS risk**                | Personal use only; do not distribute cracked binaries                   |
| **Side-by-side install**    | Fully supported via `appId` + protocol changes                          |

---

## Where to Start Now

The implementation is complete. For setup on a new machine, follow [docs/google-drive-cloud-saves.md](../docs/google-drive-cloud-saves.md). For architecture context, read the backend seam in `src/main/services/cloud-backend.ts` and the Drive mapping in `src/main/services/cloud-save-backend-adapter.ts`. Use `ODYSSEUS_CLOUD_BACKEND=hydra` to compare behavior against the original Hydra Cloud path.

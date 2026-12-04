# Implementation Plan: Replace Hydra Cloud with Free Alternative

**Target repository:** `C:\Users\admin\AI\Odysseus-hydra_fork` (fork of `https://github.com/steeepaaaan/Odysseus`)
**Scope:** Personal use only. Do not distribute prebuilt executables. Do not advertise as "cracked Hydra."

---

## Reality Check (Read First)

**Client-side changes alone will NOT unlock Hydra Cloud paid features.**
Subscription enforcement happens on Hydra's servers (`validateOptions` in `src/main/services/hydra-api.ts` lines 638-664). Every paid endpoint (`/profile/cloud-saves/prepare-snapshot`, `/profile/emulation-saves/upload-url`, etc.) checks subscription server-side. Removing `needsSubscription: true` from client code will cause Hydra's API to return errors.

**Therefore:** To replace Hydra Cloud, you must build a **new backend** (e.g., per-user Google Drive) and rewire the app to call it instead of Hydra's paid API. This is a substantial engineering project, not a config toggle.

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
GOOGLE_REDIRECT_URI=urn:ietf:wg:oauth:2.0:oob
```

### Code usage

- Main process: read via `process.env` (dotenv or manual parse)
- Renderer: Vite exposes `RENDERER_VITE_*` prefixed vars via `import.meta.env`

---

## Phase 2: Google Drive Backend (Per-User Storage)

**Goal:** Replace Hydra's cloud save API with each user's own Google Drive account.

### New files to create

| File                                              | Purpose                                                       |
| ------------------------------------------------- | ------------------------------------------------------------- |
| `src/main/services/google-oauth.ts`               | OAuth2 flow: authorize, refresh tokens, store per-user        |
| `src/main/services/google-drive.ts`               | Drive API wrapper: upload, download, list, delete files       |
| `src/main/services/cloud-backend.ts`              | Abstraction layer: Hydra Cloud OR Google Drive (configurable) |
| `src/main/services/cloud-save-backend-adapter.ts` | Translates Hydra's snapshot/anchor format to Drive files      |

### Files to modify

| File                                                          | Change                                                                                          |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `src/main/services/cloud-save/upload-local-game-snapshot.ts`  | Replace `/profile/cloud-saves/prepare-snapshot` + presigned URL upload with Google Drive upload |
| `src/main/services/cloud-save/restore-remote-snapshot.ts`     | Replace Hydra download URLs with Google Drive download                                          |
| `src/main/services/cloud-save/sync-game-cloud-save.ts`        | Remove `assertCloudSaveSubscription()`; route through new backend                               |
| `src/main/services/cloud-save/cloud-save-access.ts`           | Remove `SubscriptionRequiredError` throw (or make optional)                                     |
| `src/main/services/cloud-sync.ts`                             | Remove `SubscriptionRequiredError` check                                                        |
| `src/main/services/emulators/emulation-cloud-saves.ts`        | Remove `needsSubscription: true`; route to Google Drive                                         |
| `src/main/services/achievements/grouped-souvenir-worker.ts`   | Remove subscription pause logic; upload souvenir images to Drive                                |
| `src/main/services/achievements/achievement-image-service.ts` | Remove `needsSubscription: true`                                                                |
| `src/main/services/achievements/merge-achievements.ts`        | Remove subscription gate                                                                        |
| `src/main/events/user-preferences/update-user-preferences.ts` | Remove subscription check for emulator tracking                                                 |
| `src/main/events/download-sources/add-download-source.ts`     | Remove subscription check                                                                       |
| `src/main/events/download-sources/remove-download-source.ts`  | Remove subscription check                                                                       |

### Key design decisions

- Each user authorizes their **own** Google account (no shared account)
- Store Google refresh tokens in LevelDB (`levelKeys.userPreferences` or new sublevel)
- Map Hydra `gameKey` → Google Drive file/folder ID
- Rebuild snapshot hashing, sync anchors, and conflict resolution logic on top of Drive

---

## Phase 3: Free Feature Preservation

**Goal:** Keep login, leaderboards, friends, chat, and downloads working via Hydra's free API.

### No changes needed (these already work without subscription)

- `src/main/services/hydra-api.ts` login flow (`needsAuth: true`, `needsSubscription: false`)
- `src/main/events/auth/` — login/logout
- `src/main/events/friends/` — friends list
- `src/main/services/leaderboard-notifications.ts` — leaderboards
- `src/main/services/download/` — game downloads

### What to avoid

- Do not point these free features at your own backend unless you want to rebuild Hydra's social infrastructure. Keep them talking to `https://api.hydralauncher.gg`.

---

## Phase 4: UI Changes

**Goal:** Remove paywall messaging for features now handled by your free backend.

### Files to check

- `src/renderer/src/pages/settings/` — Hydra Cloud subscription UI
- `src/renderer/src/components/` — any "Pro" or "Subscribe" badges
- `src/main/services/cloud-save/get-cloud-save-overview.ts` — update suggested action text
- `src/main/constants.ts` — any paywall-related strings

### What to change

- Hide or disable "Subscribe to Hydra Cloud" buttons for cloud saves
- Replace with "Connect Google Drive" UI
- Update tooltip text accordingly

---

## Phase 5: Build & Package

**Goal:** Produce a working local build.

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

- [ ] App launches as `Odysseus.exe`
- [ ] Separate from official Hydra (side-by-side)
- [ ] Login to Hydra free account works
- [ ] Google Drive OAuth connects
- [ ] Cloud save upload/download works via Drive
- [ ] No hardcoded keys in source
- [ ] `.env` is in `.gitignore`

---

## Risk & Scope Summary

| Item                        | Reality                                                                 |
| --------------------------- | ----------------------------------------------------------------------- |
| **Effort**                  | Large — replacing Hydra Cloud is rebuilding a sync engine               |
| **Server-side enforcement** | Cannot be bypassed by client edits alone; must replace backend entirely |
| **Google Drive quotas**     | Per-Google-Cloud-Project limits apply (10 GB/day default)               |
| **OAuth app review**        | Required if distributing publicly with sensitive scopes                 |
| **ToS risk**                | Personal use only; do not distribute cracked binaries                   |
| **Side-by-side install**    | Fully supported via `appId` + protocol changes                          |

---

## Suggested First Step

Start with **Phase 0** (side-by-side installation) and **Phase 1** (.env secrets). Once those work, pick **one** cloud-save file to rewrite (e.g., `upload-local-game-snapshot.ts`) and route it to Google Drive. Test locally before touching the rest.

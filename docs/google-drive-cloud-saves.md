# Google Drive cloud saves

This fork can store game-save snapshots in the user's own Google Drive instead of
Hydra Cloud. Google Drive is the default backend; Hydra Cloud remains available as
an explicit fallback.

The original Hydra Cloud architecture is documented in
[`research/06-hydra-cloud-saves.md`](../research/06-hydra-cloud-saves.md). The
implementation plan and completion status are in
[`research/00-implementation-plan.md`](../research/00-implementation-plan.md).

## Backend selection

| `ODYSSEUS_CLOUD_BACKEND`         | Active backend              |
| -------------------------------- | --------------------------- |
| unset, empty, or any other value | Google Drive (default)      |
| `hydra`                          | Hydra Cloud (original path) |

Values are case-insensitive. An existing process environment variable takes
precedence over the same key in `.env`.

Only game saves move to Drive. Achievements, souvenirs and the rest of the Hydra
social features keep using Hydra's free API.

## Prerequisites

- A Google account.
- A Google Cloud project with the **Google Drive API** enabled.
- An OAuth client of type **Desktop app**.
- The app built and able to run locally. `npm run build:unpack` requires the Rust
  toolchain for the native addon.

## Google Cloud setup

1. Create or select a project in the
   [Google Cloud Console](https://console.cloud.google.com/).
2. Enable **Google Drive API** under **APIs & Services → Library**.
3. Configure the **OAuth consent screen**:
   - User type: **External** is fine for personal use.
   - Add your Google account under **Test users** while the app is in testing.
   - The app requests `drive.appdata`, `openid`, `email` and `profile`.
4. Create credentials under **APIs & Services → Credentials**:
   - **Create credentials → OAuth client ID**.
   - Application type: **Desktop app**.
   - Copy the client ID and client secret.
5. The app uses the loopback redirect
   `http://127.0.0.1:42813/oauth2callback` by default. Desktop OAuth clients
   accept loopback redirects; register the URI if your project configuration
   requires it. The port must be free while connecting.

`drive.appdata` is a non-sensitive scope. The app can only see files it created
in its own hidden application-data folder; it cannot browse the rest of the
user's Drive.

## Local configuration

Create `.env` in the repository root (or next to the packaged executable) from
[`.env.example`](../.env.example):

```ini
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_REDIRECT_URI=http://127.0.0.1:42813/oauth2callback
ODYSSEUS_CLOUD_BACKEND=google-drive
```

`.env` and `*.env` are gitignored. Never commit real credentials.

The main process loads `.env` at runtime from these locations, in order; the
first value found for a key wins:

1. The current working directory.
2. The directory containing the executable (`path.dirname(process.execPath)`).
3. Electron's resources directory (`process.resourcesPath`).

Both `.env` and `.env.local` are checked at each location. Values already present
in `process.env` are not overwritten.

For the unpacked Windows build, placing `.env` next to
`dist/win-unpacked/Odysseus.exe` is the most reliable option.

## Connecting Drive

1. Launch the app.
2. Open a game's cloud-save section (game options) or **Settings → Emulation →
   Cloud saves**.
3. Click **Connect Google Drive**.
4. Complete the Google consent flow in the browser. The app waits on the loopback
   redirect and stores the resulting auth record.
5. The UI should show the connected account. Use the same section to disconnect.

The auth record is stored in the app's LevelDB under the `google-drive-auth` key.
It contains the refresh token and the granted scopes. Treat the app's user-data
directory as sensitive.

## Drive layout

Everything lives in Drive's hidden `appDataFolder`:

```text
appDataFolder/
  odysseus/
    cloud-saves/
      game-<shop>-<objectId>/
        snapshot.json
    blobs/
      <sha256>
```

- `snapshot.json` is the manifest for the latest snapshot of one game. It stores
  the schema version, shop/object ID, version, aggregate snapshot hash, variants
  and the file list (relative path, raw save path, hash and size).
- Blobs are content-addressed by SHA-256 and shared between snapshots. A file is
  uploaded only when its hash is not already present.
- Game folders use a Drive-safe `game-<shop>-<objectId>` name, for example
  `game-steam-379430`.
- Because `appDataFolder` is hidden, the files do not appear in the normal Drive
  file list. Use `scripts/test-drive-restore.mjs` to inspect them.

## How sync works

The existing cloud-save contract is unchanged; only the remote transport is
swapped in `src/main/services/cloud-backend.ts`.

- **Upload:** build the local snapshot, prepare the upload, upload missing blobs,
  then commit `snapshot.json`. Existing blobs with the same hash are skipped.
- **Restore:** read the remote manifest, download the required blobs, verify each
  SHA-256 hash, write the files to their save paths and update the local sync
  anchor.
- **Conflict resolution, automatic sync, custom paths and emulator saves** keep
  using the original Hydra logic on top of the new transport.
- There is one active `snapshot.json` per game folder; each upload increments its
  version and rewrites the manifest.

## Verification

### Static checks

```powershell
npm run typecheck:node
npm run typecheck:web
node --import ./scripts/register-ts-node.mjs --test "src/main/services/cloud-save/cloud-save-contract.test.ts"
```

### Packaged build

```powershell
npm run build:unpack
```

The executable is written to `dist\win-unpacked\Odysseus.exe`.

### Drive inspection

Close the app first so the LevelDB copy is stable. The script reads `.env` from
the current working directory and the stored auth record from the app's user-data
directory (`%APPDATA%\odysseus-launcher\hydra-db` on Windows).

```powershell
# Walk snapshots and confirm every referenced blob exists
node scripts/test-drive-restore.mjs

# Also download the smallest blob and verify its SHA-256
node scripts/test-drive-restore.mjs --download

# Verify that the restored local files match the Drive manifest
node scripts/test-drive-restore.mjs --verify-local
```

`--verify-local` expands the manifest's `<home>` and `<winPublic>` path tokens, so
it verifies saves restored on the same Windows profile that produced the snapshot.

### End-to-end restore through the packaged app

1. Upload a save first so a remote snapshot exists.
2. Close the app and back up the local save folder.
3. Delete or rename the local save folder.
4. Launch `dist\win-unpacked\Odysseus.exe` and trigger the cloud-save sync for the
   game (for example from the game options modal).
5. Expect the state to move from `remote-ahead` to `synced` with action `restore`.
6. Run `node scripts/test-drive-restore.mjs --verify-local` and confirm every local
   file matches the manifest.

For renderer-level automation, `scripts/cdp-eval.mjs <expression-file>` evaluates
JavaScript in the running Electron renderer over CDP. Launch the app with remote
debugging on port 9222 first.

### Verification record

On **Dec 4 2026** the packaged app restored `steam:379430` (Kingdom Come:
Deliverance) from Drive:

- Remote snapshot v1: 28 files, 28 blobs, 140,052,540 bytes.
- Initial state `remote-ahead` (`suggestedAction: "restore"`) → final state
  `synced`.
- 25 files downloaded and written; 3 identical INI files skipped.
- All 28 restored local files matched the Drive manifest SHA-256 hashes.
- `cloud-save-contract.test.ts` passed 10/10, including the Drive download-token
  regression test.

## Troubleshooting

| Symptom                               | Likely cause and fix                                                                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `Google Drive is not configured`      | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are missing. Put `.env` in the working directory or next to the executable.                     |
| `Google Drive reconnect required`     | The refresh token was revoked, the OAuth client changed, or a testing-mode token expired. Disconnect and connect again.                     |
| Consent page reports a redirect error | Port `42813` is busy or the redirect URI is malformed. Free the port or change `GOOGLE_REDIRECT_URI` to another loopback URL and reconnect. |
| `403` / `insufficientPermissions`     | Google Drive API is not enabled, or the granted scopes are wrong. Enable the API, disconnect, then reconnect to grant `drive.appdata`.      |
| `Invalid Cloud Save snapshot file`    | An older build rejected Drive `accessToken` download entries. Update to the build containing the `validateRestoreDownloadUrls` fix.         |
| Snapshot hash mismatch during restore | Local files changed while the snapshot was being prepared. Retry the sync without editing saves.                                            |
| Drive appears empty                   | Expected: `appDataFolder` is hidden. Inspect it with `scripts/test-drive-restore.mjs`.                                                      |
| App unexpectedly uses Hydra Cloud     | `ODYSSEUS_CLOUD_BACKEND=hydra` is set in the process environment or `.env`. Remove it; process environment wins over `.env`.                |
| `429` / quota errors                  | The Google Cloud project hit Drive API limits. Wait for the quota window or use a project with higher limits.                               |

## Known limitations

- One Google account per app installation; switching accounts requires
  disconnecting first.
- One active snapshot per game folder. There is no remote version history beyond
  the current manifest and its blobs.
- Achievement souvenirs remain Hydra-only and are not uploaded to Drive.
- Google Drive API quotas and OAuth testing-mode token expiry still apply. For
  long-lived personal use, publish the OAuth app or re-consent when the refresh
  token expires.
- The restore verification script assumes Windows save-path tokens (`<home>`,
  `<winPublic>`) for its `--verify-local` check.

## Security notes

- Keep `.env`, the app's LevelDB directory and OAuth tokens private.
- The app requests the least-privilege `drive.appdata` scope.
- Do not distribute builds containing your credentials. Each user should create
  their own Google Cloud OAuth client.

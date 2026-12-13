# Hydra Launcher ÔÇö Hydra Cloud: Game Saves Backup

## Overview

Hydra Cloud provides cloud save backup/sync with conflict resolution. It works for PC games and emulator games (including memory cards). Requires an active Hydra subscription. Uses LevelDB for local state and the Hydra API for remote storage.

## Odysseus fork: Google Drive backend

The fork keeps the cloud-save engine documented below but replaces the remote
transport with the user's own Google Drive. Google Drive is the default backend;
`ODYSSEUS_CLOUD_BACKEND=hydra` opts back into the Hydra Cloud path.

- `src/main/services/cloud-backend.ts` dispatches between Drive and Hydra while
  preserving the existing snapshot/manifest contract.
- `src/main/services/cloud-save-backend-adapter.ts` maps snapshots and blobs to
  `appDataFolder/odysseus/cloud-saves/game-<shop>-<objectId>/snapshot.json` and
  `appDataFolder/odysseus/blobs/<sha256>`.
- `src/main/services/google-oauth.ts` handles the loopback OAuth flow, token
  refresh and the stored auth record.
- Upload, restore, conflict resolution and automatic sync continue to use the
  files in `src/main/services/cloud-save/`; only the remote calls are routed
  through the backend abstraction.

Setup, verification and troubleshooting are documented in
[`docs/google-drive-cloud-saves.md`](../docs/google-drive-cloud-saves.md).

## Core Directory

`src/main/services/cloud-save/` ÔÇö 197 files

## Core Sync Flow

| File                                                         | Size        | Purpose                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/services/cloud-save/sync-game-cloud-save.ts`       | ~1068 lines | **Main cloud save sync orchestrator.** `syncGameCloudSave()` is the entry point. Analyzes local vs remote state, plans sync direction (upload/restore/merge/none), handles conflicts, uploads local snapshots, restores remote snapshots, deletes local targets, manages sync anchors. Uses operation gate to prevent concurrent syncs per game |
| `src/main/services/cloud-save/upload-local-game-snapshot.ts` | ~204 lines  | Uploads local save files to Hydra Cloud. Builds snapshot, calls `/profile/cloud-saves/prepare-snapshot` API, gets presigned upload URLs, uploads blobs via `NativeAddon.uploadLocalSaveBlob()` (Rust native), concurrent uploads (max 8), skips unchanged files by hash                                                                         |
| `src/main/services/cloud-save/restore-remote-snapshot.ts`    | ~436 lines  | Restores a remote cloud save snapshot to local. Downloads from temp URLs, verifies file integrity via hash, applies replacements to local save paths, registers custom path bindings, updates sync anchor. Cleans temp files via `NativeAddon.cleanupRestoreTempSnapshot()`                                                                     |
| `src/main/services/cloud-save/build-local-game-snapshot.ts`  | ÔÇö           | Scans local game save directories based on rules, builds local snapshot with file hashes, sizes, metadata                                                                                                                                                                                                                                       |
| `src/main/services/cloud-save/analyze-cloud-save-state.ts`   | ÔÇö           | Analyzes whether local or remote is ahead, computes merge proposals, detects conflicts                                                                                                                                                                                                                                                          |
| `src/main/services/cloud-save/sync-anchor.ts`                | ÔÇö           | Saves/loads sync anchors (base snapshot ID, version, aggregate hash, file entries) to track sync state between sessions                                                                                                                                                                                                                         |
| `src/main/services/cloud-save/get-cloud-save-overview.ts`    | ~80 lines   | Returns cloud save overview for a game: sync state, local/remote size, suggested action, automatic sync status, unresolved entries                                                                                                                                                                                                              |

## Automatic Sync

| File                                                                | Purpose                                                               |
| ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `src/main/services/cloud-save/automatic-sync.ts`                    | Automatic cloud save sync trigger                                     |
| `src/main/services/cloud-save/automatic-sync-mode.ts`               | Sync modes (manual, automatic, disabled)                              |
| `src/main/services/cloud-save/automatic-sync-settings.ts`           | Per-game automatic sync settings stored in LevelDB                    |
| `src/main/services/cloud-save/automatic-sync-observation.ts`        | Records observations of cloud save state for automatic sync decisions |
| `src/main/services/cloud-save/automatic-sync-outcome.ts`            | Records outcomes of automatic sync runs                               |
| `src/main/services/cloud-save/automatic-sync-default-migration.ts`  | Migrates default automatic sync settings                              |
| `src/main/services/cloud-save/automatic-sync-emulator-migration.ts` | Migrates emulator cloud save defaults                                 |

## Cloud Save Access & Subscription

| File                                                      | Purpose                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `src/main/services/cloud-save/cloud-save-access.ts`       | `assertCloudSaveSubscription()` ÔÇö checks if user has active subscription required for cloud saves |
| `src/main/services/cloud-save/cloud-save-environment.ts`  | Environment tracking (hostname, platform) for cloud save isolation                                |
| `src/main/services/cloud-save/cloud-save-game-context.ts` | Builds game context (platform, paths, environment) for cloud save operations                      |

## Custom Paths (User-defined save locations)

| File                                                    | Purpose                                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `src/main/services/cloud-save/custom-path.ts`           | Custom path binding resolution, overlap detection, kind inference (file vs directory) |
| `src/main/services/cloud-save/custom-path-approval.ts`  | Approval flow for custom paths (user must approve save locations)                     |
| `src/main/services/cloud-save/custom-path-selection.ts` | Selection logic for which custom paths to use                                         |
| `src/main/services/cloud-save/custom-path-store.ts`     | Persists custom path bindings to LevelDB                                              |
| `src/main/services/cloud-save/custom-path-overlap.ts`   | Detects overlapping custom path bindings                                              |

## Cloud Save Launch Guard

| File                                                      | Purpose                                                                     |
| --------------------------------------------------------- | --------------------------------------------------------------------------- |
| `src/main/services/cloud-save/launch-guard.ts`            | Prevents game launch while cloud save sync is active; manages launch guards |
| `src/main/services/cloud-save/cloud-save-game-context.ts` | Gets cloud save game context for launch decisions                           |

## IPC Events for Cloud Save

Located in `src/main/events/cloud-save/`:

| File                                             | Purpose                                |
| ------------------------------------------------ | -------------------------------------- |
| `get-cloud-save-overview.ts`                     | Returns cloud save overview for a game |
| `sync-game-cloud-save.ts`                        | Triggers cloud save sync               |
| `sync-game-cloud-save-from-modal.ts`             | Sync from modal dialog                 |
| `sync-cloud-save-after-custom-path-rebind.ts`    | Sync after rebinding custom paths      |
| `sync-cloud-save-on-game-page.ts`                | Sync from game page                    |
| `resolve-cloud-save-conflict.ts`                 | Resolve upload/restore conflicts       |
| `set-cloud-save-automatic-sync-enabled.ts`       | Toggle automatic sync                  |
| `select-cloud-save-custom-path.ts`               | Select custom path                     |
| `rebind-cloud-save-custom-path.ts`               | Rebind custom path                     |
| `remove-cloud-save-custom-path.ts`               | Remove custom path                     |
| `confirm-cloud-save-custom-path-approval.ts`     | Approve custom path                    |
| `dismiss-cloud-save-custom-path-approval.ts`     | Dismiss custom path approval           |
| `delete-game-cloud-save-data.ts`                 | Delete game cloud save data            |
| `download-game-artifact.ts`                      | Download cloud save artifact           |
| `get-cloud-save-v2-file-details.ts`              | Get file details for cloud save v2     |
| `get-pending-cloud-save-custom-path-approval.ts` | Get pending approvals                  |
| `select-cloud-save-custom-path-approval.ts`      | Select pending approval                |

## LevelDB Sublevels for Cloud Save

Located in `src/main/level/sublevels/`:

- `cloud-save-automatic-sync-settings.ts`
- `cloud-save-custom-paths.ts`
- `cloud-save-emulator-destinations.ts`
- `cloud-save-local-hash-cache.ts`
- `cloud-save-pending-deletions.ts`
- `cloud-save-prefix-generations.ts`
- `cloud-save-retroarch-bindings.ts`
- `cloud-save-sync-anchors.ts`

## Types (`src/types/cloud-save.types.ts`)

- `CloudSaveGameId`, `CloudSaveRule`, `CloudSaveCustomPath`, `CloudSaveCustomPathBindings`
- `CloudSaveOverview`, `CloudSaveSyncProgressPayload`, `CloudSaveSyncTrigger`
- `CloudSaveConflictResolution`, `RemoteGameSnapshot`, `SnapshotFile`
- `SyncGameCloudSaveResult`, `CloudSaveModalSyncResult`
- `CloudSaveCustomPathApproval`, `ConfirmCloudSaveCustomPathApprovalResult`

## Native Integration (Save Providers)

| File                                                      | Purpose                                   |
| --------------------------------------------------------- | ----------------------------------------- |
| `src/main/services/cloud-save/retroarch-save-provider.ts` | RetroArch save file detection             |
| `src/main/services/cloud-save/rpcs3-save-provider.ts`     | RPCS3 save detection                      |
| `src/main/services/cloud-save/shadps4-save-provider.ts`   | shadPS4 save detection                    |
| `src/main/services/cloud-save/emulator-save-provider.ts`  | Generic emulator save provider resolution |
| `src/main/services/cloud-save/emulator-disc-identity.ts`  | Emulator disc identity for save isolation |

## Sync Flow Summary

1. `syncGameCloudSave()` is called (trigger: manual, automatic, upload-only, restore-only)
2. Asserts cloud save subscription and runtime availability
3. Analyzes cloud save state (local vs remote)
4. Plans sync: none, restore-only, or applied sync (upload/merge)
5. If upload: builds local snapshot Ôćĺ prepare-snapshot API Ôćĺ presigned URLs Ôćĺ upload blobs via native addon
6. If restore: download remote snapshot Ôćĺ verify hashes Ôćĺ apply replacements Ôćĺ register custom paths
7. Save sync anchor to track state
8. Emit progress events to renderer throughout

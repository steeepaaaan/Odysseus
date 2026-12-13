# Hydra Launcher ÔÇö Hydra Cloud: Achievement Souvenirs

## Overview

Achievement souvenirs are screenshots captured at the moment an achievement unlocks. They are uploaded to Hydra Cloud and synced with the achievement data. Each souvenir has a screenshot image and associated achievements.

## Core Directory

`src/main/services/achievements/`

## Core Files

| File                                                              | Size        | Purpose                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/services/achievements/grouped-souvenir-worker.ts`       | ~1087 lines | **Grouped souvenir sync worker.** `GroupedSouvenirWorker` class manages pending achievement souvenirs. Authorizes image upload via presigned URLs, syncs achievements + souvenir to `/profile/games/achievements`, retries with exponential backoff, handles terminal/paused states, cleans up expired records |
| `src/main/services/achievements/grouped-souvenir-store.ts`        | ÔÇö           | Store for pending grouped souvenirs (screenshot path, achievements, client ID, status)                                                                                                                                                                                                                         |
| `src/main/services/achievements/grouped-souvenir-payload.ts`      | ÔÇö           | Builds the sync payload for grouped souvenirs                                                                                                                                                                                                                                                                  |
| `src/main/services/achievements/grouped-souvenir-sync-item.ts`    | ÔÇö           | Builds sync item for display                                                                                                                                                                                                                                                                                   |
| `src/main/services/achievements/grouped-souvenir-retry-policy.ts` | ÔÇö           | Retry/failure classification (terminal, pause, reauthorize, rotate ID, rebuild, abandon)                                                                                                                                                                                                                       |
| `src/main/services/achievements/grouped-souvenir-sync-status.ts`  | ÔÇö           | Computes sync status (pending/failed counts, error codes)                                                                                                                                                                                                                                                      |
| `src/main/services/achievements/achievement-souvenir-store.ts`    | ~23 lines   | In-memory store of souvenir data per game                                                                                                                                                                                                                                                                      |
| `src/main/services/achievements/get-achievement-souvenirs.ts`     | ÔÇö           | Retrieves souvenirs for a game                                                                                                                                                                                                                                                                                 |
| `src/main/services/screenshot.ts`                                 | ~18 KB      | Captures the screenshot frame used as the souvenir image                                                                                                                                                                                                                                                       |
| `src/main/services/achievements/achievement-image-service.ts`     | ÔÇö           | Authorizes achievement image uploads (presigned URLs)                                                                                                                                                                                                                                                          |
| `src/main/services/achievements/achievement-sync-worker.ts`       | ÔÇö           | Syncs achievements (without souvenir image) for recovery mode                                                                                                                                                                                                                                                  |

## Souvenir Flow

1. Achievement unlocks during gameplay Ôćĺ `screenshot.ts` captures a frame
2. `grouped-souvenir-worker` creates a `PendingAchievementSouvenir` record (screenshot path, achievements, client ID)
3. Worker authorizes image via `AchievementImageService.authorizeAchievementImage()` Ôćĺ gets presigned upload URL
4. Image uploaded to presigned S3 URL
5. Worker syncs achievements + souvenir reference to `/profile/games/achievements` API
6. Server acknowledges with souvenir ID
7. Local state reconciled, souvenir marked as synced/terminal

## Souvenir Status Lifecycle

- `pending` ÔÇö Waiting to be synced
- `synced` ÔÇö Successfully uploaded and acknowledged by server
- `terminal` ÔÇö Failed permanently (stopped retrying)
- `paused` ÔÇö Paused (e.g., subscription expired)

## Retry / Failure Actions

| Action                   | Meaning                                     |
| ------------------------ | ------------------------------------------- |
| `terminal`               | Stop retrying permanently                   |
| `pause`                  | Pause and wait (e.g., subscription renewal) |
| `reauthorize_same_id`    | Reauthorize with same client ID             |
| `rotate_id_and_reupload` | Generate new client ID and reupload         |
| `rebuild`                | Rebuild achievements list from catalogue    |
| `abandon`                | Abandon souvenir, sync achievements only    |

## Retry Configuration

- `SOUVENIR_RETRY_BASE_DELAY_MS` ÔÇö Base delay for retries
- `SOUVENIR_RETRY_MAX_DELAY_MS` ÔÇö Max delay (exponential backoff)
- `SOUVENIR_TERMINAL_RETENTION_MS` ÔÇö How long terminal records are kept
- `SOUVENIR_PAUSED_RETENTION_MS` ÔÇö How long paused records are kept
- `SOUVENIR_SYNC_METADATA_TIMEOUT_MS` ÔÇö Timeout for fetching achievement metadata
- `REJECTED_REQUEST_ATTEMPTS = 20` ÔÇö Max rejected request attempts before terminal
- `AUTOMATIC_RETRY_ATTEMPTS = 200` ÔÇö Max automatic retry attempts before pause
- `CONCURRENT_UPDATE_ATTEMPTS = 3` ÔÇö Retries for concurrent update conflicts

## LevelDB Sublevels for Souvenirs

- `src/main/level/sublevels/pending-achievement-souvenirs.ts` ÔÇö Pending souvenirs waiting to sync
- `src/main/level/sublevels/grouped-achievement-souvenirs.ts` ÔÇö Grouped souvenir records
- `src/main/level/sublevels/pending-grouped-achievement-souvenirs.ts` ÔÇö Pending grouped achievements

## IPC Events for Souvenirs

Located in `src/main/events/index.ts` (imported from `grouped-souvenir-worker`):

- `getAchievementSouvenirSyncStatus()` ÔÇö Returns sync status (pending/failed counts)
- `getAchievementSouvenirSyncDetails()` ÔÇö Returns detailed sync items
- `retryAchievementSouvenirSync()` ÔÇö Manual retry of all pending souvenirs
- `cleanupAchievementSouvenirSync()` ÔÇö Cleans up all souvenir data

## Worker Behavior

- `GroupedSouvenirWorker.trigger()` ÔÇö Starts a sync run
- `GroupedSouvenirWorker.run()` ÔÇö Processes all pending souvenirs (respects retry delays)
- `GroupedSouvenirWorker.scheduleNextRun()` ÔÇö Schedules next run based on earliest retry time
- `groupedSouvenirWorker.resumeAfterSubscriptionRefresh()` ÔÇö Resumes paused souvenirs after subscription refresh

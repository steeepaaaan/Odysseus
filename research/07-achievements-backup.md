# Hydra Launcher ÔÇö Hydra Cloud: Achievements Backup

## Overview

Achievements are backed up to Hydra Cloud. Steam, Epic, and emulator achievements are merged into a single list per game. Achievement unlocks trigger in-game notifications and can generate souvenirs (screenshots at unlock moment).

## Core Directory

`src/main/services/achievements/`

## Core Files

| File                                                                      | Size       | Purpose                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/main/services/achievements/achievement-sync-worker.ts`               | ~332 lines | **Achievement sync worker.** `AchievementSyncWorker` class enqueues achievement updates, syncs them to `/profile/games/achievements` API with retry/backoff, handles concurrent updates, fingerprints to avoid redundant syncs |
| `src/main/services/achievements/achievement-sync-coordinator.ts`          | ~112 lines | Coordinator that serializes achievement merge/request operations per game to prevent races                                                                                                                                     |
| `src/main/services/achievements/unlocked-achievements-cache.ts`           | ~236 lines | Client-side cache of unlocked achievements with TTL (30 seconds), dependency tracking, invalidation                                                                                                                            |
| `src/main/services/achievements/achievement-memory-store.ts`              | ~124 lines | In-memory store of achievement catalogues and unlocked states per game. Provides `resolveAchievementCount()` and `resolveUnlockedAchievementCount()` for computing totals                                                      |
| `src/main/services/achievements/merge-unlocked-achievements.ts`           | ÔÇö          | Merges achievement lists from multiple sources (Steam, Epic, local)                                                                                                                                                            |
| `src/main/services/achievements/reconcile-achievement-memory.ts`          | ÔÇö          | Reconciles remote achievement responses with local memory store                                                                                                                                                                |
| `src/main/services/achievements/achievement-unlock-notifications.ts`      | ~112 lines | Publishes in-game achievement unlock notifications with rarity detection, platinum detection, custom position, and sound                                                                                                       |
| `src/main/services/achievement-notification-presenter-electron.ts`        | ÔÇö          | Presents achievement notifications as custom windows (non-OS notifications)                                                                                                                                                    |
| `src/main/services/achievements/achievement-watcher-manager.ts`           | ÔÇö          | Watches for achievement unlocks during gameplay                                                                                                                                                                                |
| `src/main/services/achievements/collect-game-achievement-files.ts`        | ÔÇö          | Collects achievement files from game directories                                                                                                                                                                               |
| `src/main/services/achievements/scan-game-directory-achievement-files.ts` | ÔÇö          | Scans game directories for achievement files                                                                                                                                                                                   |
| `src/main/services/achievements/parse-achievement-file.ts`                | ÔÇö          | Parses achievement files (Steam/RetroAchievements formats)                                                                                                                                                                     |
| `src/main/services/achievements/metadata-export/`                         | ÔÇö          | Generates achievement metadata for emulator games                                                                                                                                                                              |

## Achievement Sync Flow

1. Game unlocks an achievement (detected by watcher or metadata export)
2. Achievement is enqueued in `AchievementSyncWorker`
3. Worker syncs to `/profile/games/achievements` via `HydraApi.put()`
4. Retry with exponential backoff on failure (max server errors: 10, retryable statuses: 408, 409, 429)
5. On success, reconcile with local memory store and cache
6. Renderer receives updated achievement lists via IPC

## Achievement Metadata Export (for emulators)

Located in `src/main/services/achievements/metadata-export/`:

| File                                 | Purpose                                                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                           | Entry point: `runAchievementMetadataExport(gameKey, game)`. Generates metadata, downloads icons, sends launcher status |
| `generate-achievement-metadata.ts`   | Fetches English achievements from API, finds existing image dirs, reads existing entries, builds metadata targets      |
| `build-achievement-metadata.ts`      | Builds achievement metadata entries (displayName, description, hidden, icon, icongray paths) and icon URL lists        |
| `download-achievement-icons.ts`      | Downloads achievement icons                                                                                            |
| `find-steam-settings-directories.ts` | Finds Steam settings directories for achievement data                                                                  |

## Achievement Memory Store API

- `AchievementMemoryStore.get(shop, objectId)` ÔÇö Returns `{ achievements, unlockedAchievements, language?, catalogueValidator? }`
- `resolveAchievementCount(shop, objectId, persistedCount?)` ÔÇö Total achievements for a game
- `resolveUnlockedAchievementCount(shop, objectId, remoteCount?)` ÔÇö Unlocked achievements count (filters by catalogue validity)
- `mergePersistedAchievementTotals(local, remote)` ÔÇö Merges local and remote totals (Epic uses remote-only, others use max)

## IPC Events for Achievements

Located in `src/main/events/notifications/`:

- `achievement-notification-lifecycle.ts` ÔÇö Handles renderer notification host readiness
- `show-achievement-test-notification.ts` ÔÇö Shows test achievement notification
- `update-achievement-notification-window.ts` ÔÇö Updates notification window position

## Achievement Unlock Notification Features

- Custom notification position (top-left, top-right, bottom-left, bottom-right)
- OS notifications vs in-app custom notifications
- Achievement sound (configurable via themes)
- Rarity detection: `isRareAchievement(points)` ÔÇö formula `(50 - sqrt(points)) * 2 < 10`
- Platinum detection: last achievement in a completed game
- Hide/show hidden achievement descriptions

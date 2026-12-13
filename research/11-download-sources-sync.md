# Hydra Launcher ÔÇö Download Sources Sync

## Overview

Download sources are external sources from which games can be downloaded (e.g., catalogue sources, hoster links, debrid sources). They are synced between the local LevelDB and the Hydra Cloud API so that download options persist across devices.

## Core Directory

`src/main/events/download-sources/`

## Core Files

| File                                     | Size      | Purpose                                                                                                                                              |
| ---------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `add-download-source.ts`                 | ~45 lines | Adds a download source: posts to `/download-sources` API, saves to `downloadSourcesSublevel`, also syncs to profile via `/profile/download-sources`  |
| `get-download-sources.ts`                | ÔÇö         | Reads all download sources from LevelDB sublevel                                                                                                     |
| `remove-download-source.ts`              | ÔÇö         | Removes download source (deletes from API and LevelDB)                                                                                               |
| `sync-download-sources.ts`               | ~29 lines | Syncs download sources with Hydra Cloud API (`POST /download-sources/sync`). Sends local source IDs, receives merged remote sources, updates LevelDB |
| `get-download-sources-check-baseline.ts` | ÔÇö         | Checks baseline for download sources                                                                                                                 |
| `get-download-sources-since-value.ts`    | ÔÇö         | Gets download sources since a value                                                                                                                  |

## Sync Flow (`sync-download-sources.ts`)

```typescript
const downloadSources = await downloadSourcesSublevel.values().all();
const response = await HydraApi.post<DownloadSource[]>(
  "/download-sources/sync",
  { ids: downloadSources.map((ds) => ds.id) },
  { needsAuth: false }
);
// Merge remote changes into local LevelDB
for (const downloadSource of response) {
  await downloadSourcesSublevel.put(downloadSource.id, {
    ...existingDownloadSource,
    ...downloadSource,
  });
}
```

## Add Download Source Flow (`add-download-source.ts`)

1. Check existing sources in `downloadSourcesSublevel`
2. POST to `/download-sources` API to create the source
3. POST to `/profile/download-sources` to associate with user profile
4. Save to `downloadSourcesSublevel` locally
5. Return the created download source

## Remove Download Source Flow (`remove-download-source.ts`)

1. DELETE from `/profile/download-sources?downloadSourceId=...`
2. Clear or delete from `downloadSourcesSublevel`

## LevelDB Sublevel

- `src/main/level/sublevels/download-sources.ts` ÔÇö Stores download source records locally

## Startup Integration (`src/main/main.ts`)

- Line 145: Imports `syncDownloadSourcesFromApi` from `./services/user`
- Line 151: Calls `migrateDownloadSources()` then `DownloadSourcesChecker.checkForChanges()`
- `src/main/helpers/migrate-download-sources.ts` ÔÇö Migrates legacy download sources to new API format
- `src/main/services/download-sources-checker.ts` ÔÇö Periodically checks for download source changes from API

## Usage in Catalogue

- `src/main/events/catalogue/get-game-shop-details.ts` ÔÇö Includes `downloadSources` in game shop details (lines 231, 387-388)
- Download sources determine where a game can be downloaded from

## Types

- `DownloadSource` type defined in `src/types/` (referenced in sync-download-sources.ts)

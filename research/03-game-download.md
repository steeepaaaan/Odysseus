# Hydra Launcher ÔÇö Game Download

## Overview

Downloads are orchestrated by the **main process** `DownloadManager` class. The renderer requests downloads through IPC, and DownloadManager routes them to HTTP, torrent, or debrid downloaders. Progress is persisted to LevelDB.

## Core Files

| File                                                    | Size       | Purpose                                                                                                                                                                                             |
| ------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/services/download/download-manager.ts`        | ~111 KB    | Central download orchestration: start/pause/resume, torrent vs HTTP routing, debrid integration, hoster downloads, pause/resume with range requests, disk space checks, queue verification, seeding |
| `src/main/services/download/js-http-downloader.ts`      | ~48 KB     | JavaScript HTTP downloader: parallel range requests, resume support, throttle, retry logic, stall detection                                                                                         |
| `src/main/services/download/real-debrid.ts`             | ~13 KB     | Real-Debrid API client (unrestrict links, download via debrid, user info)                                                                                                                           |
| `src/main/services/download/premiumize.ts`              | ~15 KB     | Premiumize.de API client                                                                                                                                                                            |
| `src/main/services/download/torbox.ts`                  | ~6 KB      | TorBox debrid API client                                                                                                                                                                            |
| `src/main/services/download/torbox-files.ts`            | ~5 KB      | TorBox file selection                                                                                                                                                                               |
| `src/main/services/download/torbox-batch-downloader.ts` | ~10 KB     | TorBox batch download orchestration                                                                                                                                                                 |
| `src/main/services/download/all-debrid.ts`              | ~14 KB     | AllDebrid API client                                                                                                                                                                                |
| `src/main/services/download/torrent-service.ts`         | ~336 bytes | Thin wrapper around native libtorrent bridge                                                                                                                                                        |
| `src/main/services/download/download-completion.ts`     | ÔÇö          | Determines when a download is finished and triggers post-processing                                                                                                                                 |
| `src/main/services/download/download-queue-verify.ts`   | ÔÇö          | Verifies queued downloads before starting                                                                                                                                                           |
| `src/main/services/download/parallel-range-download.ts` | ÔÇö          | Splits large HTTP downloads into parallel range requests                                                                                                                                            |
| `src/main/services/download/range-download-state.ts`    | ÔÇö          | Persists partial download progress for resume                                                                                                                                                       |
| `src/main/services/hosters/`                            | ÔÇö          | Individual hoster API clients: GofileApi, DatanodesApi, MediafireApi, PixelDrainApi, FuckingFastApi, VikingFileApi, RootzApi, FileKeeperApi                                                         |
| `src/main/services/game-files-manager.ts`               | ~41 KB     | Manages downloaded game files, extraction, installation paths                                                                                                                                       |
| `src/main/services/7zip.ts`                             | ÔÇö          | 7-Zip archive extraction                                                                                                                                                                            |
| `src/main/services/archive-extraction.ts`               | ÔÇö          | Archive extraction logic                                                                                                                                                                            |
| `native/hydra-native/src/in_place_extraction.rs`        | ÔÇö          | Rust native in-place archive extraction                                                                                                                                                             |

## Supported Download Methods

1. **HTTP/HTTPS direct download** ÔÇö `JsHttpDownloader` with range resume and parallel chunks
2. **Torrent** ÔÇö Native libtorrent via `torrent-bridge` C++ bridge
3. **Debrid services** ÔÇö Real-Debrid, Premiumize, AllDebrid, TorBox (unrestrict links then download)
4. **Hoster downloads** ÔÇö Gofile, Datanodes, Mediafire, PixelDrain, etc. via individual API clients

## Download Flow

1. Renderer calls preload-exposed IPC (e.g., `startDownload`)
2. IPC handler in `src/main/events/` routes to `DownloadManager.startDownload()`
3. DownloadManager selects the appropriate downloader based on `downloader` type
4. Progress persisted to LevelDB `downloads` sublevel (`src/main/level/sublevels/downloads.ts`)
5. Renderer receives progress updates via IPC events

## Download Sources (Sync with Hydra Cloud)

### Directory: `src/main/events/download-sources/`

| File                                     | Purpose                                                                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `add-download-source.ts`                 | Adds a download source: posts to `/download-sources` API, saves to `downloadSourcesSublevel`, also syncs to profile via `/profile/download-sources`  |
| `get-download-sources.ts`                | Reads all download sources from LevelDB sublevel                                                                                                     |
| `remove-download-source.ts`              | Removes download source (deletes from API and LevelDB)                                                                                               |
| `sync-download-sources.ts`               | Syncs download sources with Hydra Cloud API (`POST /download-sources/sync`). Sends local source IDs, receives merged remote sources, updates LevelDB |
| `get-download-sources-check-baseline.ts` | Checks baseline for download sources                                                                                                                 |
| `get-download-sources-since-value.ts`    | Gets download sources since a value                                                                                                                  |

### LevelDB Sublevel

- `src/main/level/sublevels/download-sources.ts` ÔÇö Stores download source records locally

### Startup (src/main/main.ts)

- Line 151: Calls `migrateDownloadSources()` and `DownloadSourcesChecker.checkForChanges()` on startup
- `src/main/helpers/migrate-download-sources.ts` ÔÇö Migrates legacy download sources to new API format
- `src/main/services/download-sources-checker.ts` ÔÇö Periodically checks for download source changes from API

## Download Types (`src/types/`)

- `src/types/download.types.ts` ÔÇö Download status, progress types
- `src/types/download-contract.ts` ÔÇö Download placement, renderer download buckets, download layout state

## Download State

- `Downloader` enum: Torrent, HTTP, etc.
- Download statuses: queued, downloading, paused, completed, error, seeding, verifying
- Progress tracked: bytes downloaded, total bytes, speed, ETA, peers, seeds

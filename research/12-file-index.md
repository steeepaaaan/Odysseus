# Hydra Launcher ÔÇö Complete File Index for Researched Features

## Game Download

```
src/main/services/download/download-manager.ts              # Central download orchestration (111 KB)
src/main/services/download/js-http-downloader.ts            # HTTP downloader with range resume (48 KB)
src/main/services/download/real-debrid.ts                   # Real-Debrid API client
src/main/services/download/premiumize.ts                    # Premiumize API client
src/main/services/download/torbox.ts                        # TorBox API client
src/main/services/download/torbox-files.ts                  # TorBox file selection
src/main/services/download/torbox-batch-downloader.ts       # TorBox batch downloader
src/main/services/download/all-debrid.ts                    # AllDebrid API client
src/main/services/download/torrent-service.ts               # Native libtorrent wrapper
src/main/services/download/download-completion.ts           # Download completion detection
src/main/services/download/download-queue-verify.ts         # Queue verification
src/main/services/download/parallel-range-download.ts       # Parallel range HTTP download
src/main/services/download/range-download-state.ts          # Persisted partial download state
src/main/services/hosters/                                  # Hoster API clients (Gofile, Mediafire, etc.)
src/main/services/game-files-manager.ts                     # Game file management (41 KB)
src/main/services/7zip.ts                                   # 7-Zip extraction
src/main/services/archive-extraction.ts                     # Archive extraction
native/hydra-native/src/in_place_extraction.rs              # Rust in-place extraction
```

### Download Sources (Sync)

```
src/main/events/download-sources/add-download-source.ts
src/main/events/download-sources/get-download-sources.ts
src/main/events/download-sources/remove-download-source.ts
src/main/events/download-sources/sync-download-sources.ts
src/main/events/download-sources/get-download-sources-check-baseline.ts
src/main/events/download-sources/get-download-sources-since-value.ts
src/main/helpers/migrate-download-sources.ts
src/main/services/download-sources-checker.ts
src/main/level/sublevels/download-sources.ts
```

## Game Launch

```
src/main/helpers/launch-game.ts                             # Main launch entry (31 KB)
src/main/helpers/launch-classics-game.ts                    # Emulator/classic launch (9 KB)
src/main/helpers/launch-retroarch-game.ts                   # RetroArch launch
src/main/helpers/open-classics-game.ts                      # Open classic/recompilation games
src/main/helpers/find-game-executable.ts                    # Find game executable
src/main/helpers/find-game-installer.ts                     # Find game installer
src/main/helpers/resolve-launch-command.ts                  # Resolve launch command
src/main/helpers/spawn-detached-emulator.ts                 # Spawn detached emulator
src/main/helpers/windows-batch-command.ts                   # Windows batch launch
src/main/services/process-watcher.ts                        # Process monitoring (25 KB)
src/main/services/game-running-state.ts                     # Game running detection
src/main/services/game-launcher-status.ts                   # Launcher status updates
src/main/events/library/open-game.ts                        # IPC: open game from library
src/main/events/library/open-classics-game.ts               # IPC: open classics game
src/main/index.ts                                           # handleRunGame (deep link launch)
```

## Thumbnails, Screenshots, Artwork

```
src/main/services/screenshot.ts                             # Screenshot capture (18 KB)
src/main/services/screenshot-input.ts                       # Screenshot hotkeys/gamepad (16 KB)
src/main/services/screenshots/                              # Screenshot feature directory
src/main/services/native-addon.ts                           # Native addon wrapper
src/main/services/game-artwork.ts                           # Artwork resolution (14 KB)
src/main/services/game-artwork-cloud.ts                     # Cloud artwork sync
src/main/services/epic-library-artwork.ts                   # Epic artwork
src/main/services/epic-library-artwork-queue.ts             # Epic artwork queue
src/main/services/steam-grid-db-cache.ts                    # SteamGridDB cache
src/shared/artwork-resolver.ts                              # Shared artwork composition
src/main/services/achievement-image-service.ts              # Achievement image authorization
src/main/services/achievements/download-achievement-icons.ts # Download achievement icons
src/main/services/achievements/metadata-export/             # Achievement metadata export
src/main/level/sublevels/games-artwork-selection.ts         # Artwork selections LevelDB
src/main/level/sublevels/game-shop-assets.ts                # Game shop assets LevelDB
src/types/artwork.types.ts                                  # Artwork type definitions
```

## Hydra Cloud: Game Saves

```
src/main/services/cloud-save/                               # 197 files
  sync-game-cloud-save.ts                                   # Main sync orchestrator (1068 lines)
  upload-local-game-snapshot.ts                             # Upload local saves (204 lines)
  restore-remote-snapshot.ts                                # Restore remote saves (436 lines)
  build-local-game-snapshot.ts                              # Build local snapshot
  analyze-cloud-save-state.ts                               # Analyze local vs remote
  sync-anchor.ts                                            # Sync anchors
  get-cloud-save-overview.ts                                # Cloud save overview (80 lines)
  automatic-sync.ts                                         # Automatic sync
  automatic-sync-mode.ts                                    # Sync modes
  automatic-sync-settings.ts                                # Per-game sync settings
  automatic-sync-observation.ts                             # Sync observations
  automatic-sync-outcome.ts                                 # Sync outcomes
  cloud-save-access.ts                                      # Subscription check
  cloud-save-environment.ts                                 # Environment tracking
  cloud-save-game-context.ts                                # Game context
  custom-path.ts                                            # Custom path bindings
  custom-path-approval.ts                                   # Custom path approval
  custom-path-selection.ts                                  # Custom path selection
  custom-path-store.ts                                      # Custom path store
  custom-path-overlap.ts                                    # Custom path overlap
  launch-guard.ts                                           # Launch guard
  retroarch-save-provider.ts                                # RetroArch saves
  rpcs3-save-provider.ts                                    # RPCS3 saves
  shadps4-save-provider.ts                                  # shadPS4 saves
  emulator-save-provider.ts                                 # Emulator save provider
src/main/events/cloud-save/                                 # IPC handlers
  get-cloud-save-overview.ts
  sync-game-cloud-save.ts
  resolve-cloud-save-conflict.ts
  set-cloud-save-automatic-sync-enabled.ts
  select-cloud-save-custom-path.ts
  confirm-cloud-save-custom-path-approval.ts
  delete-game-cloud-save-data.ts
  (and 12 more)
src/main/level/sublevels/cloud-save-*.ts                    # Cloud save LevelDB sublevels
src/types/cloud-save.types.ts                               # Cloud save types
native/hydra-native/src/cloud_save/                         # Rust cloud save hashing
```

## Hydra Cloud: Achievements

```
src/main/services/achievements/                             # Achievements directory
  achievement-sync-worker.ts                                # Achievement sync worker (332 lines)
  achievement-sync-coordinator.ts                           # Sync coordinator (112 lines)
  unlocked-achievements-cache.ts                            # Achievement cache (236 lines)
  achievement-memory-store.ts                               # Memory store (124 lines)
  merge-unlocked-achievements.ts                            # Merge achievements
  reconcile-achievement-memory.ts                           # Reconcile memory
  achievement-unlock-notifications.ts                       # Unlock notifications (112 lines)
  achievement-watcher-manager.ts                            # Achievement watcher
  achievement-image-service.ts                              # Image authorization
  achievement-notification-presenter-electron.ts            # Notification presenter
  collect-game-achievement-files.ts                         # Collect achievement files
  scan-game-directory-achievement-files.ts                  # Scan directories
  parse-achievement-file.ts                                 # Parse achievement files
  metadata-export/                                          # Metadata export
    index.ts
    generate-achievement-metadata.ts
    build-achievement-metadata.ts
    download-achievement-icons.ts
    find-steam-settings-directories.ts
src/main/events/notifications/                              # IPC handlers
  achievement-notification-lifecycle.ts
  show-achievement-test-notification.ts
  update-achievement-notification-window.ts
src/main/level/sublevels/pending-achievement-souvenirs.ts   # Pending souvenirs LevelDB
src/main/level/sublevels/grouped-achievement-souvenirs.ts   # Grouped souvenirs LevelDB
src/main/level/sublevels/pending-grouped-achievement-souvenirs.ts
src/types/steam.types.ts                                    # Steam achievement types
src/types/steam-integration.types.ts                        # Steam integration types
src/types/epic-integration.types.ts                         # Epic integration types
```

## Hydra Cloud: Achievement Souvenirs

```
src/main/services/achievements/grouped-souvenir-worker.ts   # Souvenir worker (1087 lines)
src/main/services/achievements/grouped-souvenir-store.ts    # Souvenir store
src/main/services/achievements/grouped-souvenir-payload.ts  # Sync payload builder
src/main/services/achievements/grouped-souvenir-sync-item.ts # Sync item builder
src/main/services/achievements/grouped-souvenir-retry-policy.ts # Retry policy
src/main/services/achievements/grouped-souvenir-sync-status.ts # Sync status
src/main/services/achievements/achievement-souvenir-store.ts # In-memory souvenir store (23 lines)
src/main/services/achievements/get-achievement-souvenirs.ts # Get souvenirs
src/main/services/screenshot.ts                             # Screenshot capture for souvenirs
src/main/services/achievements/achievement-image-service.ts # Image upload authorization
```

## Achievement Points

```
src/main/services/achievements/achievement-memory-store.ts  # resolveAchievementCount, resolveUnlockedAchievementCount
src/main/services/achievements/achievement-unlock-notifications.ts # isRareAchievement(points)
src/types/steam.types.ts                                    # SteamAchievement.points
```

## Profile Customization

```
src/main/events/themes/                                     # Theme management (16 files)
  add-custom-theme.ts
  update-custom-theme.ts
  toggle-custom-theme.ts
  delete-custom-theme.ts
  get-active-custom-theme.ts
  get-all-custom-themes.ts
  copy-theme-achievement-sound.ts
  get-theme-sound-data-url.ts
  (and more)
src/main/events/user-preferences/                           # User preferences (8 files)
  get-user-preferences.ts
  update-user-preferences.ts                                # Main update handler (242 lines)
  authenticate-real-debrid.ts
  authenticate-premiumize.ts
  authenticate-all-debrid.ts
  authenticate-torbox.ts
  auto-launch.ts
src/main/constants.ts                                       # THEMES_PATH constant
src/main/helpers/index.ts                                   # getThemePath(), theme helpers
src/types/theme.types.ts                                    # Theme type definitions
src/main/events/profile/                                    # Profile management
src/main/level/sublevels/themes.ts                          # Themes LevelDB sublevel
src/main/level/sublevels/userPreferences                    # User preferences LevelDB key
```

## Architecture & Overview

```
src/main/main.ts                                            # Boot sequence
src/main/index.ts                                           # Electron app lifecycle, deep links
src/main/events/index.ts                                    # IPC handler registry
src/preload/index.ts                                        # Context bridge (97 KB)
src/main/level/                                             # LevelDB database
src/main/level/sublevels/keys.ts                            # LevelDB key schema
src/main/services/                                          # ~50 service modules
native/hydra-native/src/lib.rs                              # Rust native addon entry
native/torrent-bridge/                                      # C++ libtorrent bridge
renderer/src/                                               # React frontend
```

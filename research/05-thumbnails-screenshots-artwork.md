# Hydra Launcher ÔÇö Thumbnails, Screenshots, and Artwork

## Screenshot Capture

### Core Files

| File                                    | Size   | Purpose                                                                                                                                                                                                                                                                                                       |
| --------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/services/screenshot.ts`       | ~18 KB | **Core screenshot capture.** Captures game window frames on Windows (Desktop Duplication API via native addon), Linux X11 (desktopCapturer), and macOS. Validates frames aren't blank, resizes to 1080p, manages rolling buffer of max 50 screenshots. Used for achievement souvenirs and in-game screenshots |
| `src/main/services/screenshot-input.ts` | ~16 KB | Handles screenshot hotkeys/gamepad triggers. Supports keyboard hotkeys, gamepad button combos, Windows Raw Input, XInput, X11 XInput2, evdev, Wayland global-shortcuts portal. 500ms cooldown between screenshots                                                                                             |
| `src/main/services/screenshots/`        | ÔÇö      | Directory with screenshot feature flags, frame workers, validation, upload logic, feed management                                                                                                                                                                                                             |
| `src/main/services/native-addon.ts`     | ÔÇö      | Wraps Rust native addon (`hydra-native`) for desktop duplication capture, process listing, window bounds, active window detection                                                                                                                                                                             |

### Capture Constants (screenshot.ts)

- `SCREENSHOT_QUALITY = 80`
- `CAPTURE_THUMBNAIL_SIZE = { width: 3840, height: 2160 }` ÔÇö captures at 4K, fits to 1080p
- `MAX_STORED_SCREENSHOTS = 50`
- `HELD_WORKER_JPEG_QUALITY = 1`

### Platform Capture Methods

- **Windows:** PowerShell script to get foreground window + `desktopCapturer` + Desktop Duplication API (native)
- **Linux X11:** `desktopCapturer.getSources()` with window ID matching
- **macOS:** `osascript` to get frontmost application process
- **Wayland:** `captureLinuxGameSessionFrame` via `linux-game-capture-session.ts`

### Screenshot Input Backends

- `windows-raw-input`
- `xinput`
- `x11-xinput2`
- `evdev`
- `global-shortcuts-portal`
- `unavailable`

### Trigger Sources

- `input` ÔÇö Hotkey or gamepad button
- `deeplink` ÔÇö `hydralauncher://screenshot` deep link

## Thumbnail / Artwork Resolution

### Core Files

| File                                                           | Size   | Purpose                                                                                                   |
| -------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| `src/main/services/game-artwork.ts`                            | ~14 KB | Resolves game artwork (icons, covers, heroes, logos) from SteamGridDB, local assets, or custom selections |
| `src/main/services/game-artwork-cloud.ts`                      | ÔÇö      | Cloud-based artwork synchronization                                                                       |
| `src/main/services/epic-library-artwork.ts`                    | ÔÇö      | Resolves Epic Games library artwork serially without blocking                                             |
| `src/main/services/epic-library-artwork-queue.ts`              | ÔÇö      | Epic artwork queue (deduplicates reads, notifies changes)                                                 |
| `src/main/services/steam-grid-db-cache.ts`                     | ÔÇö      | Caches SteamGridDB artwork lookups                                                                        |
| `src/shared/artwork-resolver.ts`                               | ÔÇö      | Shared artwork composition logic (merges assets with user selections)                                     |
| `src/main/services/achievement-image-service.ts`               | ÔÇö      | Handles achievement souvenir image authorization and presigned upload URLs                                |
| `src/main/services/achievements/download-achievement-icons.ts` | ÔÇö      | Downloads achievement icons from Steam/catalogue                                                          |
| `src/main/services/achievements/metadata-export/`              | ÔÇö      | Generates achievement metadata (entries + icons) for emulator games, downloads achievement icons          |

### Artwork Types (`src/types/artwork.types.ts`)

- `ArtworkKind` = `"grids" | "heroes" | "logos" | "icons"`
- `ArtworkAssetType` = `"grid" | "hero" | "logo" | "icon"`
- `ArtworkAuthor` ÔÇö Author info for community artwork
- `ArtworkItem` ÔÇö Individual artwork item with URL, dimensions, author
- `ArtworkPage` ÔÇö Paginated artwork results
- `SelectedArtwork` ÔÇö User's selected artwork per game
- `GameArtworkSelection` ÔÇö Artwork selection for a game
- `GameArtworkOptions` ÔÇö Options for fetching artwork
- `GameAssetsOptions` extends `GameArtworkOptions`

### LevelDB Sublevels for Artwork

- `src/main/level/sublevels/games-artwork-selection.ts` ÔÇö Stores user's artwork selections per game
- `src/main/level/sublevels/game-shop-assets.ts` ÔÇö Stores game shop assets (artwork metadata)

## How Artwork Is Resolved

1. Game has default artwork from catalogue/SteamGridDB
2. User can select custom artwork (cover, hero, logo, icon)
3. `composeAssetsWithArtwork()` merges defaults with user selection
4. Result stored in LevelDB `games-artwork-selection` sublevel
5. Renderer queries artwork via IPC to display on game cards, library, details page

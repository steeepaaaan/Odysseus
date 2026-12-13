# Hydra Launcher ÔÇö Architecture

## Directory Tree (src/)

```
src/
ÔöťÔöÇÔöÇ main/                  # Electron MAIN process (Node.js) ÔÇö backend logic + IPC handlers
Ôöé   ÔöťÔöÇÔöÇ main.ts            # Boot sequence: locks, migrations, preferences, service init, downloads
Ôöé   ÔöťÔöÇÔöÇ index.ts           # Electron app lifecycle: windows, tray, deep links, quit handling
Ôöé   ÔöťÔöÇÔöÇ events/            # ipcMain handlers grouped by domain
Ôöé   Ôöé   ÔöťÔöÇÔöÇ auth/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ library/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ download-sources/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ cloud-save/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ epic/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ emulators/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ retroarch/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ screenshots/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ themes/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ torrenting/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ user/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ user-preferences/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ achievements/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ notifications/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ catalogue/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ chat/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ friends/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ hardware/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ connectivity/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ big-picture/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ misc/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ leveldb/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ profile/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ recompilation/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ screenshot-input/
Ôöé   Ôöé   ÔööÔöÇÔöÇ autoupdater/
Ôöé   ÔöťÔöÇÔöÇ helpers/           # Game launching, executable finding, installers, launch commands
Ôöé   ÔöťÔöÇÔöÇ services/          # ~50 service modules (steam, epic, download, cloud-save, etc.)
Ôöé   ÔöťÔöÇÔöÇ level/             # LevelDB database + sublevels (games, downloads, themes, etc.)
Ôöé   ÔööÔöÇÔöÇ constants.ts
ÔöťÔöÇÔöÇ preload/
Ôöé   ÔööÔöÇÔöÇ index.ts           # Context bridge ÔÇö exposes typed APIs to renderer
ÔöťÔöÇÔöÇ renderer/
Ôöé   ÔööÔöÇÔöÇ src/               # React frontend
Ôöé       ÔöťÔöÇÔöÇ pages/         # Route pages (library, shop, downloads, settings, profile, etc.)
Ôöé       ÔöťÔöÇÔöÇ features/      # Redux Toolkit slices (library, download, catalogue, collections...)
Ôöé       ÔöťÔöÇÔöÇ components/    # UI components
Ôöé       ÔöťÔöÇÔöÇ services/      # API/service calls from renderer
Ôöé       ÔöťÔöÇÔöÇ hooks/         # Custom React hooks
Ôöé       ÔööÔöÇÔöÇ app.tsx        # App shell, routing, providers
ÔöťÔöÇÔöÇ shared/                # Code shared between main and renderer
ÔöťÔöÇÔöÇ types/                 # TypeScript type definitions (all domains)
ÔööÔöÇÔöÇ big-picture/           # Separate Vite app for controller/TV mode
```

## native/ (Rust + C++)

```
native/
ÔöťÔöÇÔöÇ hydra-native/          # Rust napi-rs Node addon
Ôöé   ÔöťÔöÇÔöÇ src/
Ôöé   Ôöé   ÔöťÔöÇÔöÇ lib.rs                 # Entry point, exports all napi functions
Ôöé   Ôöé   ÔöťÔöÇÔöÇ cloud_save/            # Save file hashing, snapshot pipeline
Ôöé   Ôöé   ÔöťÔöÇÔöÇ screenshot_input/      # Screenshot input native bindings
Ôöé   Ôöé   ÔöťÔöÇÔöÇ torrent/               # Torrent FFI (libtorrent bridge)
Ôöé   Ôöé   ÔöťÔöÇÔöÇ desktop_duplication.rs # Windows Desktop Duplication capture
Ôöé   Ôöé   ÔöťÔöÇÔöÇ in_place_extraction.rs # Archive extraction
Ôöé   Ôöé   ÔöťÔöÇÔöÇ linux_process.rs       # Linux process inspection
Ôöé   Ôöé   ÔöťÔöÇÔöÇ active_window.rs       # Active window detection
Ôöé   Ôöé   ÔöťÔöÇÔöÇ window_bounds.rs       # Window bounds (frame/client rects)
Ôöé   Ôöé   ÔöťÔöÇÔöÇ kde_focus.rs           # KDE focus tracking
Ôöé   Ôöé   ÔööÔöÇÔöÇ ps4_xts.rs             # PS4 PKG AES-128-XTS decryption
ÔöťÔöÇÔöÇ torrent-bridge/          # C++ bridge around libtorrent
ÔöťÔöÇÔöÇ epic-prerequisite-runner/
ÔööÔöÇÔöÇ windows-epic-process/
```

## LevelDB Sublevels (src/main/level/sublevels/)

Each domain gets its own sublevel:

- `games.ts`, `downloads.ts`, `themes.ts`, `screenshots.ts`, `emulators.ts`
- `cloud-save-*` (settings, custom-paths, sync-anchors, local-hash-cache, pending-deletions, etc.)
- `retroarch.ts`, `pending-achievement-souvenirs.ts`, `grouped-achievement-souvenirs.ts`
- `download-sources.ts`, `games-artwork-selection.ts`, `game-shop-assets.ts`
- See `keys.ts` for the full key schema.

## IPC Flow

1. Renderer calls a preload-exposed function (typed, context-bridge protected)
2. Preload forwards via `ipcRenderer.invoke()` to main process
3. Main process `ipcMain.handle()` registered in `src/main/events/index.ts` + submodules
4. Handler calls service/helper logic
5. Result returns to renderer through the bridge

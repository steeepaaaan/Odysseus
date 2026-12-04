# Hydra Launcher — Architecture

## Directory Tree (src/)

```
src/
├── main/                  # Electron MAIN process (Node.js) — backend logic + IPC handlers
│   ├── main.ts            # Boot sequence: locks, migrations, preferences, service init, downloads
│   ├── index.ts           # Electron app lifecycle: windows, tray, deep links, quit handling
│   ├── events/            # ipcMain handlers grouped by domain
│   │   ├── auth/
│   │   ├── library/
│   │   ├── download-sources/
│   │   ├── cloud-save/
│   │   ├── epic/
│   │   ├── emulators/
│   │   ├── retroarch/
│   │   ├── screenshots/
│   │   ├── themes/
│   │   ├── torrenting/
│   │   ├── user/
│   │   ├── user-preferences/
│   │   ├── achievements/
│   │   ├── notifications/
│   │   ├── catalogue/
│   │   ├── chat/
│   │   ├── friends/
│   │   ├── hardware/
│   │   ├── connectivity/
│   │   ├── big-picture/
│   │   ├── misc/
│   │   ├── leveldb/
│   │   ├── profile/
│   │   ├── recompilation/
│   │   ├── screenshot-input/
│   │   └── autoupdater/
│   ├── helpers/           # Game launching, executable finding, installers, launch commands
│   ├── services/          # ~50 service modules (steam, epic, download, cloud-save, etc.)
│   ├── level/             # LevelDB database + sublevels (games, downloads, themes, etc.)
│   └── constants.ts
├── preload/
│   └── index.ts           # Context bridge — exposes typed APIs to renderer
├── renderer/
│   └── src/               # React frontend
│       ├── pages/         # Route pages (library, shop, downloads, settings, profile, etc.)
│       ├── features/      # Redux Toolkit slices (library, download, catalogue, collections...)
│       ├── components/    # UI components
│       ├── services/      # API/service calls from renderer
│       ├── hooks/         # Custom React hooks
│       └── app.tsx        # App shell, routing, providers
├── shared/                # Code shared between main and renderer
├── types/                 # TypeScript type definitions (all domains)
└── big-picture/           # Separate Vite app for controller/TV mode
```

## native/ (Rust + C++)

```
native/
├── hydra-native/          # Rust napi-rs Node addon
│   ├── src/
│   │   ├── lib.rs                 # Entry point, exports all napi functions
│   │   ├── cloud_save/            # Save file hashing, snapshot pipeline
│   │   ├── screenshot_input/      # Screenshot input native bindings
│   │   ├── torrent/               # Torrent FFI (libtorrent bridge)
│   │   ├── desktop_duplication.rs # Windows Desktop Duplication capture
│   │   ├── in_place_extraction.rs # Archive extraction
│   │   ├── linux_process.rs       # Linux process inspection
│   │   ├── active_window.rs       # Active window detection
│   │   ├── window_bounds.rs       # Window bounds (frame/client rects)
│   │   ├── kde_focus.rs           # KDE focus tracking
│   │   └── ps4_xts.rs             # PS4 PKG AES-128-XTS decryption
├── torrent-bridge/          # C++ bridge around libtorrent
├── epic-prerequisite-runner/
└── windows-epic-process/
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

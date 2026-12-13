# Hydra Launcher ÔÇö Project Overview

## What Is Hydra?

Hydra Launcher is an open-source gaming platform designed to be a single tool for managing a gaming library ÔÇö from PC games to classics (emulators). It is written in:

- **Node.js (Electron, React, TypeScript)** for the application shell and UI
- **Rust** for the native addon (`hydra-native`) ÔÇö screenshots, process detection, image processing, PS4 PKG decryption
- **libtorrent** (via a C++ bridge called `torrent-bridge`) for torrent downloads

## High-Level Features

- **Library:** Add games, organize with collections/favorites/pins, import Steam & Epic libraries, scan drives for installed games, track playtime, custom artwork, desktop/Steam shortcuts
- **Catalogue:** Browse games with suggestions, reviews, ProtonDB ratings
- **Downloads:** Built-in download manager with queue, pause/resume, seeding, automatic extraction, Debrid service support (Real-Debrid, Premiumize, AllDebrid, TorBox)
- **Hydra Classics:** ROM folder scanning, matched library with covers/metadata, emulator support (DuckStation, PCSX2, RPCS3, shadPS4, PPSSPP, Dolphin, RetroArch), recompilations
- **Achievements:** In-game notifications, Steam + Epic + RetroAchievements merged, trophy tracking (RPCS3, shadPS4), achievement points
- **Hydra Cloud:** Cloud saves with sync and conflict resolution, cloud saves for emulators (memory cards included), souvenirs (screenshot at achievement unlock), animated profile pictures/banners
- **Social:** Profiles, friends, chat, screenshots, leaderboards
- **Big Picture Mode:** Controller-first UI for TV/handheld, Decky Loader plugin for Steam Deck
- **Linux:** Proton/UMU/Wine per-game, GameMode, MangoHud
- **Themes:** Built-in theme editor and theme store
- **i18n:** 30+ languages

## Build & Tech Stack

| Layer                 | Technology                                                                  |
| --------------------- | --------------------------------------------------------------------------- |
| Main process          | Electron (Node.js / TypeScript)                                             |
| Renderer              | React 18 + Redux Toolkit + React Router + Vite                              |
| Bridge                | Electron `contextBridge` + `ipcMain`/`ipcRenderer` (preload script, ~97 KB) |
| Native addon          | Rust (`napi-rs`) ÔÇö `hydra-native.node`                                      |
| Torrent engine        | libtorrent via C++ `torrent-bridge`                                         |
| Database              | `classic-level` (LevelDB) with sublevels per domain                         |
| Desktop app packaging | electron-builder                                                            |
| Auto-updater          | electron-updater (GitHub releases)                                          |

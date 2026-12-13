# Hydra Launcher ÔÇö Game Launch

## Overview

Game launching is handled by the main process. The renderer requests a launch via IPC, and the launch helper resolves the executable, handles platform-specific wrappers (Wine, UMU, Gamemode, MangoHud), spawns the process detached, and monitors it for playtime tracking.

## Core Files

| File                                          | Size   | Purpose                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/helpers/launch-game.ts`             | ~31 KB | **Main game launch entry point.** Exports `launchGame(options)`. Handles: Windows native launch, Linux native launch, Wine prefixes, UMU (Linux compatibility), Gamemode/MangoHud, Epic Games managed launches, Steam protocol launches, batch files (.bat/.cmd), detached spawning, cloud save launch guards, achievement metadata export on launch |
| `src/main/helpers/launch-classics-game.ts`    | ~9 KB  | Launches Hydra Classics (emulator) games. Handles emulator configuration, souvenir preparation, flatpak, RetroArch, DuckStation, PCSX2, RPCS3, shadPS4, PPSSPP, Dolphin                                                                                                                                                                              |
| `src/main/helpers/launch-retroarch-game.ts`   | ÔÇö      | Launches RetroArch emulator games with core selection                                                                                                                                                                                                                                                                                                |
| `src/main/helpers/open-classics-game.ts`      | ~11 KB | Opens classic/recompilation games (Launchbox integration)                                                                                                                                                                                                                                                                                            |
| `src/main/helpers/find-game-executable.ts`    | ÔÇö      | Finds a game's executable path on disk                                                                                                                                                                                                                                                                                                               |
| `src/main/helpers/find-game-installer.ts`     | ÔÇö      | Finds game installers for download completion                                                                                                                                                                                                                                                                                                        |
| `src/main/helpers/resolve-launch-command.ts`  | ÔÇö      | Resolves final launch command with wrappers (gamemoderun, mangohud, wine, etc.)                                                                                                                                                                                                                                                                      |
| `src/main/helpers/spawn-detached-emulator.ts` | ÔÇö      | Spawns emulator processes detached from launcher                                                                                                                                                                                                                                                                                                     |
| `src/main/helpers/windows-batch-command.ts`   | ÔÇö      | Builds Windows batch file launch commands                                                                                                                                                                                                                                                                                                            |
| `src/main/services/process-watcher.ts`        | ~25 KB | Monitors running game processes to track playtime and detect exit                                                                                                                                                                                                                                                                                    |
| `src/main/services/game-running-state.ts`     | ÔÇö      | Tracks which games are currently running                                                                                                                                                                                                                                                                                                             |
| `src/main/services/game-launcher-status.ts`   | ÔÇö      | Sends launcher status updates to renderer (preparing, launched, etc.)                                                                                                                                                                                                                                                                                |

## LaunchGameOptions Interface

```typescript
export interface LaunchGameOptions {
  shop: GameShop;              // steam, epic, launchbox, etc.
  objectId: string;            // Game ID
  executablePath: string;      // Path to game executable
  launchOptions?: string \| null;
  epicSavePolicy?: "local-once";
  epicOffline?: boolean;
  epicSkipUpdateCheck?: boolean;
}
```

## Launch Flow

1. User clicks "Play" in renderer Ôćĺ IPC Ôćĺ `launchGame({ shop, objectId, executablePath, launchOptions })`
2. `launch-game.ts` checks platform:
   - **Windows:** Uses `shell.openPath` for simple EXEs, or `spawn` with detached stdio for batch files/wine
   - **Linux:** Uses UMU (Proton compatibility layer), Wine prefixes, Gamemode, MangoHud
   - **Epic:** Uses `prepareManagedEpicLaunch` / `launchPreparedEpicLinuxGame`
3. Before launch: runs `launchGameWithCloudSaveChecks` ÔÇö automatic cloud save sync if enabled
4. After launch: `process-watcher.ts` monitors the running process for playtime tracking and game exit detection
5. `runAchievementMetadataExport` is called to generate/download achievement icons for emulator games

## IPC Handlers for Launch

- `src/main/events/library/open-game.ts` ÔÇö Calls `launchGame()` when user opens a game from library
- `src/main/events/library/open-classics-game.ts` ÔÇö Calls `openClassicsGame()`
- `src/main/index.ts` (`handleRunGame`) ÔÇö Handles `hydralauncher://run` deep links to launch games
- `src/main/events/cloud-save/confirm-cloud-save-custom-path-approval.ts` ÔÇö Can launch game after cloud save path approval

## Deep Links

The app registers the `hydralauncher://` protocol. Supported hosts:

- `run?shop=&objectId=` ÔÇö Launch a game
- `screenshot` ÔÇö Trigger screenshot capture
- `install-source` ÔÇö Redirect to settings download source
- `profile?userId=` ÔÇö Open user profile
- `install-theme?theme=&authorId=&authorName=` ÔÇö Install a theme
- `steam-connected` ÔÇö Complete Steam OAuth flow

# Hydra Launcher ÔÇö Profile Customization

## Overview

Hydra supports deep profile customization including custom themes, achievement sounds, user preferences, language, screenshot settings, download directories, and notification positions.

## Core Directories

| Directory                                     | Purpose                                                                                             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `src/main/events/themes/`                     | Theme management: add, update, toggle, delete, get custom themes                                    |
| `src/main/events/user-preferences/`           | User preferences: get, update (language, screenshots, download dirs, Wine prefix, achievement view) |
| `src/main/services/cloud-save/custom-path.ts` | Custom save path bindings for cloud save                                                            |
| `src/types/theme.types.ts`                    | Theme type definitions                                                                              |

## Themes

### Files in `src/main/events/themes/`

| File                                | Purpose                                                           |
| ----------------------------------- | ----------------------------------------------------------------- |
| `add-custom-theme.ts`               | Saves a new custom theme to `themesSublevel` (LevelDB)            |
| `update-custom-theme.ts`            | Updates an existing theme; if active, notifies renderer of change |
| `toggle-custom-theme.ts`            | Sets a theme as active/inactive                                   |
| `delete-custom-theme.ts`            | Deletes a custom theme                                            |
| `delete-all-custom-themes.ts`       | Deletes all custom themes                                         |
| `get-active-custom-theme.ts`        | Returns the currently active theme                                |
| `get-all-custom-themes.ts`          | Returns all custom themes                                         |
| `get-custom-theme-by-id.ts`         | Returns a specific theme by ID                                    |
| `open-editor-window.ts`             | Opens the theme editor window                                     |
| `close-editor-window.ts`            | Closes the theme editor window                                    |
| `copy-theme-achievement-sound.ts`   | Copies achievement sound file to theme directory                  |
| `remove-theme-achievement-sound.ts` | Removes achievement sound from theme                              |
| `get-theme-sound-data-url.ts`       | Gets theme achievement sound as data URL                          |
| `get-theme-sound-path.ts`           | Gets theme achievement sound file path                            |
| `import-theme-sound-from-store.ts`  | Imports theme sound from theme store                              |

### Theme Constants (`src/main/constants.ts`)

- `THEMES_PATH = path.join(SystemPath.getPath("userData"), "themes")`

### Theme Helpers (`src/main/helpers/index.ts`)

- `getThemePath(themeId, themeName?)` ÔÇö Returns filesystem path for a theme
- Theme directory validation and sound path checking

### Theme Types (`src/types/theme.types.ts`)

Defines the `Theme` interface with id, name, author, colors, sounds, etc.

## User Preferences

### Files in `src/main/events/user-preferences/`

| File                          | Purpose                                                                                                                                                                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get-user-preferences.ts`     | Returns user preferences from LevelDB `userPreferences` key                                                                                                                                                                       |
| `update-user-preferences.ts`  | **Main update handler.** Merges preferences, persists to LevelDB, syncs to profile via `patchUserProfile()`, handles language, Wine prefixes, screenshot preferences, emulator achievement tracking, download manager preferences |
| `authenticate-real-debrid.ts` | Authenticate Real-Debrid                                                                                                                                                                                                          |
| `authenticate-premiumize.ts`  | Authenticate Premiumize                                                                                                                                                                                                           |
| `authenticate-all-debrid.ts`  | Authenticate AllDebrid                                                                                                                                                                                                            |
| `authenticate-torbox.ts`      | Authenticate TorBox                                                                                                                                                                                                               |
| `auto-launch.ts`              | Auto-launch settings                                                                                                                                                                                                              |

### Update Flow (`update-user-preferences.ts`)

1. Read current preferences from LevelDB `levelKeys.userPreferences`
2. Merge with new preferences
3. Normalize download directory preferences
4. Persist merged preferences to LevelDB
5. Clear achievement cache if language/hidden-achievement preferences changed
6. Sync Wine user preferences
7. Sync screenshot input preferences
8. Update emulator achievement tracking (RetroAchievements, souvenirs)
9. Handle RetroAchievements account unlinking
10. Apply screenshot preference
11. Apply download manager preferences (speed limit, network interface)
12. Notify renderer windows of preference update
13. Sync to profile via `patchUserProfile()`

### Preference Keys Affecting Achievements

- `language`
- `showHiddenAchievementsDescription`
- `enableAchievementSouvenirs`
- `retroAchievementsWebApiKey`
- `retroAchievementsUsername`
- `screenshotsEnabled`
- `screenshotHotkey`
- `screenshotGamepadEnabled`
- `screenshotGamepadCombo`
- `achievementNotificationsEnabled`
- `achievementCustomNotificationsEnabled`
- `achievementCustomNotificationPosition`

## Custom Save Paths (Cloud Save)

Part of cloud save customization ÔÇö users can bind specific save directories to cloud save. See `06-hydra-cloud-saves.md` for details.

## Profile API

- `src/main/events/profile/` ÔÇö Profile management (update profile, patch user profile)
- User preferences stored in LevelDB `levelKeys.userPreferences` and synced to Hydra Cloud profile

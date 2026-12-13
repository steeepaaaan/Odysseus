# Hydra Launcher ÔÇö Achievement Points

## Overview

Achievement points are computed per game and aggregated for profile-level display. Points are used to determine rarity, track progress, and show completion stats.

## Core Files

| File                                                                 | Purpose                                                                                                                                                     |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/services/achievements/achievement-memory-store.ts`         | `resolveAchievementCount()` and `resolveUnlockedAchievementCount()` compute total achievements and unlocked count per game, merging local and remote counts |
| `src/main/services/achievements/achievement-unlock-notifications.ts` | `isRareAchievement(points)` ÔÇö determines rarity based on points using formula `(50 - sqrt(points)) * 2`. If raw percentage < 10%, the achievement is "rare" |
| `src/types/`                                                         | `SteamAchievement` type includes `points` field. `UserAchievement` type includes points.                                                                    |

## Point-Based Features

### Rarity Detection (`achievement-unlock-notifications.ts`)

```typescript
const RARE_ACHIEVEMENT_MAX_UNLOCK_PERCENTAGE = 10;

const isRareAchievement = (points: number) => {
  const rawPercentage = (50 - Math.sqrt(points)) * 2;
  return rawPercentage < RARE_ACHIEVEMENT_MAX_UNLOCK_PERCENTAGE;
};
```

- Higher point values Ôćĺ lower percentage Ôćĺ more likely to be rare
- Rare achievements get special visual treatment in notifications

### Platinum Detection

- `isPlatinum` flag is set when `completesGame && index === achievements.length - 1`
- The last achievement in a fully completed game is marked as platinum

## Achievement Count Resolution

### `resolveAchievementCount(shop, objectId, persistedCount?)`

Returns `Math.max(stored?.achievements.length ?? 0, persistedCount ?? 0)`

- Uses the catalogue length from memory store, or persisted count, whichever is higher

### `resolveUnlockedAchievementCount(shop, objectId, remoteCount?)`

- Filters unlocked achievements by catalogue validity (name must exist in catalogue)
- Returns `Math.max(localCount, remoteCount ?? 0)`

### `mergePersistedAchievementTotals(local, remote)`

- For **Epic**: uses remote counts only (remote takes precedence)
- For other shops: uses `resolveAchievementCount` / `resolveUnlockedAchievementCount` with max of local and remote

## Types

- `src/types/steam.types.ts` ÔÇö `SteamAchievement` interface with `points` field
- `src/types/steam-integration.types.ts` ÔÇö Steam achievement integration types
- `src/types/epic-integration.types.ts` ÔÇö Epic achievement integration types

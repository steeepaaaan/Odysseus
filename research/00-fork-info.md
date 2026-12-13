# Hydra Launcher Research ÔÇö Fork Info

## Fork Location

- **Original repo:** https://github.com/hydralauncher/hydra
- **Your fork:** https://github.com/steeepaaaan/Odysseus
- **Local clone:** C:\Users\admin\AI\Odysseus-hydra_fork

## Git Remotes

```
origin   -> https://github.com/steeepaaaan/Odysseus.git   (your fork, push here)
upstream -> https://github.com/hydralauncher/hydra.git     (original, pull updates from here)
```

## Syncing with Upstream

```powershell
git fetch upstream
git merge upstream/main
git push origin main
```

## Local Development Requirements

- Node.js + Yarn
- Rust toolchain (for `hydra-native`)
- C++ toolchain (Visual Studio C++ Build Tools on Windows)
- `yarn install` ÔÇö runs postinstall which builds the Rust native addon
- `yarn dev` ÔÇö starts the launcher in dev mode

# Copy-HydraDataToFork.ps1
#
# Copies user data (saves, achievements, settings, custom art, etc.) from the
# official Hydra build to this Odysseus-Hydra fork.
#
# The original (official) installation is ONLY read ÔÇö nothing is modified or
# deleted there. The fork's existing data is NOT overwritten; only missing
# files/folders are copied over.
#
# Run from PowerShell. Review the $officialPaths and $forkPaths below and adjust
# if your installations live elsewhere.

$ErrorActionPreference = "Stop"

# ---------------------------------------------------------------------------
# CONFIGURATION ÔÇö adjust these if your installs are in non-default locations
# ---------------------------------------------------------------------------

# Where the official Hydra launcher stores its user data.
# Electron apps typically use %APPDATA%\[AppName] or %LOCALAPPDATA%\[AppName].
$officialUserDataRoot = "$env:APPDATA\Hydra"

# Where this fork stores its user data (same Electron pattern).
$forkUserDataRoot = "$env:APPDATA\Odysseus"

# Folders/files to copy from official -> fork (relative to each userData root).
# Only add things you actually want to migrate.
$itemsToCopy = @(
    "Local Storage",
    "IndexedDB",
    "Session Storage",
    "Cache",
    "Code Cache",
    "GPUCache",
    "Media Cache",
    "File System",
    "Logs",
    "LevelDB",
    "Downloads",
    "Screenshots",
    "Assets",
    "backups",
    "logs",
    "user-preferences.json",
    "cloud-save-*.json",
    "*.log"
)

# ---------------------------------------------------------------------------
# HELPERS
# ---------------------------------------------------------------------------

function Write-HostLine {
    param([string]$Message, [string]$Color = "White")
    Write-Host $Message -ForegroundColor $Color
}

function Test-PathQuiet {
    param([string]$Path)
    try {
        return Test-Path $Path -ErrorAction SilentlyContinue
    } catch {
        return $false
    }
}

function Copy-ItemQuiet {
    param([string]$Source, [string]$Destination)
    try {
        if (!(Test-Path $Destination)) {
            New-Item -ItemType Directory -Path (Split-Path $Destination -Parent) -Force | Out-Null
        }
        Copy-Item -Path $Source -Destination $Destination -Recurse -Force -ErrorAction SilentlyContinue
        return $true
    } catch {
        Write-HostLine "  [SKIP] $($_.Exception.Message)" "Yellow"
        return $false
    }
}

# ---------------------------------------------------------------------------
# MAIN
# ---------------------------------------------------------------------------

Write-HostLine "============================================================" "Cyan"
Write-HostLine "  Hydra -> Odysseus-Hydra Fork Data Copier" "Cyan"
Write-HostLine "============================================================" "Cyan"
Write-HostLine ""
Write-HostLine "Official Hydra user data: $officialUserDataRoot" "Gray"
Write-HostLine "Fork user data:           $forkUserDataRoot" "Gray"
Write-HostLine ""

if (!(Test-PathQuiet $officialUserDataRoot)) {
    Write-HostLine "ERROR: Official Hydra user data not found at:" "Red"
    Write-HostLine "  $officialUserDataRoot" "Red"
    Write-HostLine "" "Red"
    Write-HostLine "Edit `$officialUserDataRoot in this script to point to the correct location." "Yellow"
    exit 1
}

if (!(Test-PathQuiet $forkUserDataRoot)) {
    Write-HostLine "NOTE: Fork user data folder does not exist yet ÔÇö it will be created." "Yellow"
    New-Item -ItemType Directory -Path $forkUserDataRoot -Force | Out-Null
}

$copiedCount = 0
$skippedCount = 0

foreach ($item in $itemsToCopy) {
    $source = Join-Path $officialUserDataRoot $item
    $dest   = Join-Path $forkUserDataRoot $item

    if (!(Test-PathQuiet $source)) {
        Write-HostLine "[MISSING] $item  (not present in official build)" "DarkGray"
        $skippedCount++
        continue
    }

    if (Test-PathQuiet $dest) {
        Write-HostLine "[EXISTS]  $item  (already in fork, leaving untouched)" "DarkGray"
        $skippedCount++
        continue
    }

    if (Copy-ItemQuiet -Source $source -Destination $dest) {
        Write-HostLine "[COPIED]  $item" "Green"
        $copiedCount++
    } else {
        Write-HostLine "[FAILED]  $item" "Red"
        $skippedCount++
    }
}

Write-HostLine ""
Write-HostLine "============================================================" "Cyan"
Write-HostLine "  Done." "Cyan"
Write-HostLine "  Copied: $copiedCount item(s)" "Green"
Write-HostLine "  Skipped: $skippedCount item(s) (missing or already existed)" "Yellow"
Write-HostLine "============================================================" "Cyan"
Write-HostLine ""
Write-HostLine "The official Hydra installation was NOT modified." "White"
Write-HostLine "Start the forked launcher to use the copied data." "White"

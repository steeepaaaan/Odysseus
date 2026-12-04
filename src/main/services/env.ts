import fs from "node:fs";
import path from "node:path";

/**
 * Loads the local `.env` file into `process.env` without overriding values that
 * are already present. This keeps secrets out of the repository while letting
 * a personal build pick up Google OAuth credentials from the project root.
 *
 * electron-vite only exposes `MAIN_VITE_*` variables to the main bundle, so
 * plain variables such as `GOOGLE_CLIENT_ID` have to be read at runtime.
 */
let loaded = false;

export const parseEnvFile = (contents: string): Record<string, string> => {
  const values: Record<string, string> = {};

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) continue;

    const key = line.slice(0, separatorIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(separatorIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    values[key] = value;
  }

  return values;
};

export const loadLocalEnv = (cwd = process.cwd()) => {
  if (loaded) return;
  loaded = true;

  const candidates: string[] = [
    path.join(cwd, ".env"),
    path.join(cwd, ".env.local"),
  ];

  // Packaged Electron apps: the `.env` may live next to the executable or
  // inside Electron's resources directory rather than `process.cwd()`.
  const exeDir = path.dirname(process.execPath);
  if (exeDir !== cwd) {
    candidates.push(path.join(exeDir, ".env"), path.join(exeDir, ".env.local"));
  }
  if (typeof process.resourcesPath === "string") {
    candidates.push(
      path.join(process.resourcesPath, ".env"),
      path.join(process.resourcesPath, ".env.local")
    );
  }

  for (const envPath of candidates) {
    let contents: string;
    try {
      contents = fs.readFileSync(envPath, "utf8");
    } catch {
      continue;
    }

    const values = parseEnvFile(contents);
    for (const [key, value] of Object.entries(values)) {
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
};

export const getEnvValue = (...keys: string[]) => {
  loadLocalEnv();

  for (const key of keys) {
    const value = process.env[key];
    if (value !== undefined && value.length > 0) return value;
  }

  return undefined;
};

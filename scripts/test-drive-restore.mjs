// End-to-end verification of the Google Drive restore path, independent of the app's module aliases.
// 1. Reads the stored OAuth record from a copy of the live LevelDB.
// 2. Refreshes the access token via the stored refresh token.
// 3. Walks odysseus/cloud-saves in appDataFolder, reads every snapshot.json.
// 4. Verifies every referenced blob exists and (with --download) that a blob downloads and hashes correctly.
import { ClassicLevel } from "classic-level";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const FILE_FIELDS = "id,name,mimeType,size,createdTime,modifiedTime,parents";

const parseEnvFile = (filePath) => {
  const values = {};
  if (!fs.existsSync(filePath)) return values;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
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

const resolveUserDataDir = () => {
  if (process.env.APPDATA) {
    return path.join(process.env.APPDATA, "odysseus-launcher");
  }
  if (process.platform === "darwin") {
    return path.join(
      os.homedir(),
      "Library",
      "Application Support",
      "odysseus-launcher"
    );
  }
  return path.join(os.homedir(), ".config", "odysseus-launcher");
};

const readAuthRecord = async () => {
  const source = path.join(resolveUserDataDir(), "hydra-db");
  const target = path.join(os.tmpdir(), `hydra-db-auth-${Date.now()}`);
  fs.mkdirSync(target, { recursive: true });
  for (const name of fs.readdirSync(source)) {
    if (name === "LOCK" || name === "LOG" || name === "LOG.old") continue;
    fs.copyFileSync(path.join(source, name), path.join(target, name));
  }
  const db = new ClassicLevel(target, { valueEncoding: "json" });
  await db.open();
  const record = await db.get("google-drive-auth").catch(() => null);
  await db.close();
  fs.rmSync(target, { recursive: true, force: true });
  return record;
};

const refreshAccessToken = async (env, refreshToken) => {
  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (env.GOOGLE_CLIENT_SECRET)
    body.set("client_secret", env.GOOGLE_CLIENT_SECRET);
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    throw new Error(
      `token refresh failed: HTTP ${response.status} ${data.error ?? ""} ${data.error_description ?? ""}`
    );
  }
  return data.access_token;
};

const authorized = async (accessToken, url, init = {}) => {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Drive request failed: HTTP ${response.status} ${text.slice(0, 300)}`
    );
  }
  return response;
};

const listChildren = async (accessToken, parentId) => {
  const files = [];
  let pageToken;
  do {
    const params = new URLSearchParams({
      q: `'${parentId}' in parents and trashed = false`,
      spaces: "appDataFolder",
      fields: `nextPageToken,files(${FILE_FIELDS})`,
      pageSize: "1000",
      ...(pageToken ? { pageToken } : {}),
    });
    const response = await authorized(
      accessToken,
      `${DRIVE_API}/files?${params.toString()}`
    );
    const page = await response.json();
    files.push(...(page.files ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files;
};

const findChild = async (accessToken, parentId, name, mimeType) => {
  const children = await listChildren(accessToken, parentId);
  return children.find(
    (file) => file.name === name && (!mimeType || file.mimeType === mimeType)
  );
};

const downloadBuffer = async (accessToken, fileId) => {
  const response = await authorized(
    accessToken,
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`
  );
  return Buffer.from(await response.arrayBuffer());
};

const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes)) return "?";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
};

const main = async () => {
  const env = parseEnvFile(path.join(process.cwd(), ".env"));
  if (!env.GOOGLE_CLIENT_ID)
    throw new Error("GOOGLE_CLIENT_ID missing from .env");

  console.log("=== Stored auth record ===");
  const auth = await readAuthRecord();
  if (!auth?.refreshToken) {
    console.log(
      "No Google Drive auth record found. Connect Drive in the app first."
    );
    process.exit(1);
  }
  console.log({
    email: auth.email,
    displayName: auth.displayName,
    connectedAt: auth.connectedAt,
    needsReconnect: auth.needsReconnect,
    lastError: auth.lastError,
    scopes: auth.scopes,
  });

  console.log("\n=== Token refresh ===");
  const accessToken = await refreshAccessToken(env, auth.refreshToken);
  console.log("OK, access token acquired:", `${accessToken.slice(0, 12)}...`);

  console.log("\n=== Drive folder walk ===");
  const root = await findChild(
    accessToken,
    "appDataFolder",
    "odysseus",
    "application/vnd.google-apps.folder"
  );
  if (!root) throw new Error("odysseus folder not found in appDataFolder");
  console.log("root:", root.id);

  const cloudSaves = await findChild(
    accessToken,
    root.id,
    "cloud-saves",
    "application/vnd.google-apps.folder"
  );
  if (!cloudSaves) throw new Error("cloud-saves folder not found");
  console.log("cloud-saves:", cloudSaves.id);

  const gameFolders = (await listChildren(accessToken, cloudSaves.id)).filter(
    (file) => file.mimeType === "application/vnd.google-apps.folder"
  );
  console.log(`game folders: ${gameFolders.length}`);

  const snapshots = [];
  for (const folder of gameFolders) {
    const snapshotFile = await findChild(
      accessToken,
      folder.id,
      "snapshot.json"
    );
    if (!snapshotFile) {
      console.log(`- ${folder.name}: no snapshot.json`);
      continue;
    }
    const buffer = await downloadBuffer(accessToken, snapshotFile.id);
    let record;
    try {
      record = JSON.parse(buffer.toString("utf8"));
    } catch {
      console.log(`- ${folder.name}: snapshot.json is not valid JSON`);
      continue;
    }
    const totalBytes = (record.files ?? []).reduce(
      (sum, file) => sum + (Number(file.sizeBytes) || 0),
      0
    );
    snapshots.push({ folder, snapshotFile, record, totalBytes });
    console.log(
      `- ${folder.name}: shop=${record.shop} objectId=${record.objectId} ` +
        `version=${record.version} files=${(record.files ?? []).length} ` +
        `variants=${(record.variants ?? []).length} size=${formatBytes(totalBytes)} ` +
        `updated=${record.updatedAt}`
    );
  }

  console.log("\n=== Blob verification ===");
  const blobs = await findChild(
    accessToken,
    root.id,
    "blobs",
    "application/vnd.google-apps.folder"
  );
  if (!blobs) throw new Error("blobs folder not found");
  const blobFiles = await listChildren(accessToken, blobs.id);
  const blobIdsByName = new Map(blobFiles.map((file) => [file.name, file.id]));
  console.log(
    `blob files: ${blobFiles.length} (${formatBytes(
      blobFiles.reduce((sum, file) => sum + Number(file.size || 0), 0)
    )})`
  );

  let missing = 0;
  for (const { folder, record } of snapshots) {
    for (const file of record.files ?? []) {
      if (!blobIdsByName.has(file.hash)) {
        missing += 1;
        console.log(
          `MISSING blob for ${folder.name}: ${file.hash} (${file.path})`
        );
      }
    }
  }
  console.log(
    missing === 0
      ? "All snapshot blobs are present."
      : `${missing} missing blob(s).`
  );

  if (process.argv.includes("--download") && snapshots.length > 0) {
    console.log("\n=== Download + hash check (first snapshot) ===");
    const first = snapshots[0];
    const files = first.record.files ?? [];
    const sample = [...files].sort(
      (a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0)
    )[0];
    if (!sample) {
      console.log("snapshot has no files");
    } else {
      const blobId = blobIdsByName.get(sample.hash);
      if (!blobId) {
        console.log(`sample blob missing: ${sample.hash}`);
      } else {
        const started = Date.now();
        const buffer = await downloadBuffer(accessToken, blobId);
        const digest = crypto.createHash("sha256").update(buffer).digest("hex");
        const ok = digest === sample.hash;
        console.log(
          `${ok ? "PASS" : "FAIL"} downloaded ${sample.relativePath} ` +
            `(${formatBytes(buffer.length)} in ${Date.now() - started} ms) ` +
            `hash=${digest.slice(0, 16)}... expected=${sample.hash.slice(0, 16)}...`
        );
        if (!ok) process.exitCode = 1;
      }
    }
  }

  if (process.argv.includes("--verify-local")) {
    console.log("\n=== Local file hash verification ===");
    const pathRoots = {
      "<home>": os.homedir(),
      "<winPublic>": "C:\\Users\\Public",
    };
    let checked = 0;
    let failed = 0;
    for (const { record } of snapshots) {
      for (const file of record.files ?? []) {
        let root = file.rawPath;
        for (const [token, value] of Object.entries(pathRoots)) {
          root = root.split(token).join(value);
        }
        root = root.replace(/\/\*\.xml$/, "");
        const localPath = path.join(root, ...file.relativePath.split("/"));
        if (!fs.existsSync(localPath)) {
          failed += 1;
          console.log(`MISSING ${localPath}`);
          continue;
        }
        const buffer = fs.readFileSync(localPath);
        const digest = crypto.createHash("sha256").update(buffer).digest("hex");
        checked += 1;
        if (digest !== file.hash || buffer.length !== file.sizeBytes) {
          failed += 1;
          console.log(
            `FAIL ${localPath} size=${buffer.length}/${file.sizeBytes} ` +
              `hash=${digest.slice(0, 16)}... expected=${file.hash.slice(0, 16)}...`
          );
        }
      }
    }
    console.log(
      failed === 0
        ? `PASS all ${checked} local file(s) match the Drive manifest.`
        : `${failed} local file(s) failed verification (${checked} checked).`
    );
    if (failed > 0) process.exitCode = 1;
  }

  if (missing > 0) process.exitCode = 1;
  console.log("\nDrive restore verification complete.");
};

main().catch((error) => {
  console.error("FATAL:", error.message);
  process.exit(1);
});

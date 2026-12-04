import crypto from "node:crypto";
import os from "node:os";

import type {
  CloudSaveUploadProgress,
  CommitSnapshotResponse,
  EmulationCloudSave,
  EmulationSaveMetadata,
  GameShop,
  LocalGameSnapshotSourceFile,
  PrepareSnapshotRequest,
  RemoteSnapshotSummary,
  RestoreDownloadUrlFile,
  RestoreManifestResponse,
  SnapshotFile,
  SnapshotVariant,
  UploadLocalGameSnapshotResult,
} from "@types";
import { toRecompilationCloudSaveObjectId } from "../../shared/recompilations.js";

import {
  cloudSaveFileKey,
  validateCustomPathRawPaths,
  validateRemoteSnapshotSummary,
  validateRestoreManifest,
  validateSnapshotFiles,
  validateSnapshotVariants,
} from "./cloud-save/cloud-save-contract";
import { mapWithConcurrency } from "./cloud-save/map-with-concurrency";
import { buildCloudSaveAggregateHash } from "./cloud-save/snapshot-aggregate-hash";
import {
  createJsonFile,
  deleteFile,
  downloadFileBuffer,
  findFolder,
  getChildFile,
  getDownloadUrl,
  getFile,
  getOrCreateFolder,
  listFilesInFolder,
  updateJsonFile,
  uploadBuffer,
  uploadFileFromPath,
  type DriveFile,
} from "./google-drive";
import { logger } from "./logger";
import { googleDriveAuth } from "./google-oauth";

const APP_DATA_FOLDER = "appDataFolder";
const ROOT_FOLDER = "odysseus";
const CLOUD_SAVES_FOLDER = "cloud-saves";
const BLOBS_FOLDER = "blobs";
const EMULATION_SAVES_FOLDER = "emulation-saves";
const SNAPSHOT_FILE_NAME = "snapshot.json";
const SNAPSHOT_SCHEMA_VERSION = 1;
const PENDING_SNAPSHOT_TTL_MS = 30 * 60 * 1000;
const MAX_CONCURRENT_BLOB_UPLOADS = 4;

interface DriveSnapshotRecord {
  schemaVersion: 1;
  shop: GameShop;
  objectId: string;
  version: number;
  snapshotHash: string;
  createdAt: string;
  updatedAt: string;
  platform: string;
  hostname?: string;
  retroArchFormatVersion?: 2;
  customPathRawPaths: string[];
  variants: SnapshotVariant[];
  files: SnapshotFile[];
}

interface DriveSnapshotRecordWithFile {
  file: DriveFile;
  record: DriveSnapshotRecord;
}

interface PendingDriveSnapshot {
  shop: GameShop;
  objectId: string;
  request: PrepareSnapshotRequest;
  createdAt: number;
}

interface DriveEmulationSaveRecord {
  schemaVersion: 1;
  platform: EmulationCloudSave["platform"];
  emulator: EmulationCloudSave["emulator"];
  saveKind: "game_save";
  saveIdentity: string;
  artifactLengthInBytes: number;
  fileName: string;
  hostname: string | null;
  localLastModifiedAt: string | null;
  label: string | null;
  metadata: EmulationSaveMetadata | Record<string, unknown> | null;
  shop: "launchbox" | "steam" | null;
  objectId: string | null;
  lastUploadedAt: string;
  createdAt: string;
  updatedAt: string;
}

const pendingSnapshots = new Map<string, PendingDriveSnapshot>();
const folderPromises = new Map<string, Promise<string>>();
const gameLocks = new Map<string, Promise<unknown>>();

const driveSafeSegment = (value: string) =>
  value.replace(/[\\/]/g, "_").slice(0, 200);

const gameFolderName = (shop: GameShop, objectId: string) =>
  driveSafeSegment(`game-${shop}-${objectId}`);

const gameKey = (shop: GameShop, objectId: string) =>
  JSON.stringify([shop, objectId]);

const memoizedFolder = (key: string, load: () => Promise<string>) => {
  const existing = folderPromises.get(key);
  if (existing) return existing;

  const promise = load().finally(() => {
    if (folderPromises.get(key) === promise) folderPromises.delete(key);
  });
  folderPromises.set(key, promise);
  return promise;
};

const getRootFolderId = () =>
  memoizedFolder("root", () => getOrCreateFolder(ROOT_FOLDER, APP_DATA_FOLDER));

const getCloudSavesFolderId = () =>
  memoizedFolder("cloud-saves", async () =>
    getOrCreateFolder(CLOUD_SAVES_FOLDER, await getRootFolderId())
  );

const getBlobsFolderId = () =>
  memoizedFolder("blobs", async () =>
    getOrCreateFolder(BLOBS_FOLDER, await getRootFolderId())
  );

const getEmulationSavesFolderId = () =>
  memoizedFolder("emulation-saves", async () =>
    getOrCreateFolder(EMULATION_SAVES_FOLDER, await getRootFolderId())
  );

const getGameFolderId = (shop: GameShop, objectId: string) =>
  memoizedFolder(gameKey(shop, objectId), async () =>
    getOrCreateFolder(
      gameFolderName(shop, objectId),
      await getCloudSavesFolderId()
    )
  );

const findRootFolderId = async () =>
  (await findFolder(ROOT_FOLDER))?.id ?? null;

const findSubfolderId = async (name: string, parentId: string | null) => {
  if (!parentId) return null;
  return (await findFolder(name, parentId))?.id ?? null;
};

const withGameLock = async <T>(key: string, task: () => Promise<T>) => {
  const previous = gameLocks.get(key) ?? Promise.resolve();
  const result = previous.catch(() => undefined).then(task);
  const tail = result.catch(() => undefined);
  gameLocks.set(key, tail);
  try {
    return await result;
  } finally {
    if (gameLocks.get(key) === tail) gameLocks.delete(key);
  }
};

const requestedGame = (request: PrepareSnapshotRequest) => ({
  shop: request.shop,
  objectId: request.recompilationSlug
    ? toRecompilationCloudSaveObjectId(
        request.objectId,
        request.recompilationSlug
      )
    : request.objectId,
});

const isSnapshotVariantArray = (value: unknown): value is SnapshotVariant[] =>
  Array.isArray(value);

const parseSnapshotRecord = (
  contents: Buffer,
  expected?: { shop: GameShop; objectId: string }
): DriveSnapshotRecord => {
  let value: unknown;
  try {
    value = JSON.parse(contents.toString("utf8"));
  } catch {
    throw new Error("cloud_save_snapshot_record_invalid");
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("cloud_save_snapshot_record_invalid");
  }
  const record = value as Record<string, unknown>;
  if (
    record.schemaVersion !== SNAPSHOT_SCHEMA_VERSION ||
    (record.shop !== "steam" &&
      record.shop !== "epic" &&
      record.shop !== "launchbox") ||
    typeof record.objectId !== "string" ||
    record.objectId.length === 0 ||
    typeof record.version !== "number" ||
    !Number.isSafeInteger(record.version) ||
    record.version < 1 ||
    typeof record.snapshotHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(record.snapshotHash) ||
    typeof record.createdAt !== "string" ||
    !Number.isFinite(Date.parse(record.createdAt)) ||
    typeof record.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(record.updatedAt)) ||
    typeof record.platform !== "string" ||
    !isSnapshotVariantArray(record.variants)
  ) {
    throw new Error("cloud_save_snapshot_record_invalid");
  }
  if (
    expected &&
    (record.shop !== expected.shop || record.objectId !== expected.objectId)
  ) {
    throw new Error("cloud_save_snapshot_record_mismatch");
  }

  const shop = record.shop as GameShop;
  const variants = validateSnapshotVariants(record.variants, shop);
  const files = validateSnapshotFiles(record.files, variants);
  const customPathRawPaths = validateCustomPathRawPaths(
    record.customPathRawPaths
  );
  const computedHash = buildCloudSaveAggregateHash({ variants, files });
  if (computedHash !== record.snapshotHash) {
    throw new Error("cloud_save_snapshot_record_hash_mismatch");
  }

  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    shop,
    objectId: record.objectId,
    version: record.version,
    snapshotHash: record.snapshotHash,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    platform: record.platform,
    ...(typeof record.hostname === "string"
      ? { hostname: record.hostname }
      : {}),
    ...(record.retroArchFormatVersion === 2
      ? { retroArchFormatVersion: 2 as const }
      : {}),
    customPathRawPaths,
    variants,
    files,
  };
};

const readSnapshotRecord = async (
  gameFolderId: string,
  expected?: { shop: GameShop; objectId: string }
): Promise<DriveSnapshotRecordWithFile | null> => {
  const file = await getChildFile(gameFolderId, SNAPSHOT_FILE_NAME);
  if (!file) return null;
  const contents = await downloadFileBuffer(file.id);
  return { file, record: parseSnapshotRecord(contents, expected) };
};

const readSnapshotRecordById = async (
  snapshotId: string
): Promise<DriveSnapshotRecordWithFile> => {
  const file = await getFile(snapshotId);
  const contents = await downloadFileBuffer(file.id);
  return { file, record: parseSnapshotRecord(contents) };
};

const totalSizeOf = (files: readonly SnapshotFile[]) =>
  files.reduce((total, file) => total + file.sizeBytes, 0);

const summaryFromRecord = (
  file: DriveFile,
  record: DriveSnapshotRecord
): RemoteSnapshotSummary =>
  validateRemoteSnapshotSummary({
    id: file.id,
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    fileCount: record.files.length,
    totalSizeBytes: totalSizeOf(record.files),
    aggregateHash: record.snapshotHash,
  });

const sweepExpiredPendingSnapshots = () => {
  const now = Date.now();
  for (const [id, pending] of pendingSnapshots) {
    if (now - pending.createdAt > PENDING_SNAPSHOT_TTL_MS) {
      pendingSnapshots.delete(id);
    }
  }
};

const blobKey = (file: Pick<SnapshotFile, "hash" | "sizeBytes">) =>
  JSON.stringify([file.hash, file.sizeBytes]);

const sourceMaps = (sources: readonly LocalGameSnapshotSourceFile[]) => ({
  byIdentity: new Map(
    sources.map((source) => [cloudSaveFileKey(source), source])
  ),
  byBlob: new Map(sources.map((source) => [blobKey(source), source])),
});

const resolveSource = (
  file: SnapshotFile,
  maps: ReturnType<typeof sourceMaps>
) => {
  const source =
    maps.byIdentity.get(cloudSaveFileKey(file)) ??
    maps.byBlob.get(blobKey(file));
  if (source?.hash !== file.hash || source?.sizeBytes !== file.sizeBytes) {
    throw new Error(`cloud_save_blob_source_missing: ${file.hash}`);
  }
  return source;
};

export const prepareDriveSnapshotUpload = async (input: {
  request: PrepareSnapshotRequest;
  sources: readonly LocalGameSnapshotSourceFile[];
  onProgress?: (progress: CloudSaveUploadProgress) => void;
}): Promise<UploadLocalGameSnapshotResult> => {
  const { request, sources, onProgress } = input;
  sweepExpiredPendingSnapshots();

  const { shop, objectId } = requestedGame(request);
  const expectedAggregateHash = buildCloudSaveAggregateHash({
    variants: request.variants,
    files: request.files,
  });
  if (expectedAggregateHash !== request.snapshotHash) {
    throw new Error("cloud_save_snapshot_hash_mismatch");
  }

  const gameFolderId = await getGameFolderId(shop, objectId);
  const existing = await readSnapshotRecord(gameFolderId, { shop, objectId });
  if (request.baseVersion === 0) {
    if (existing) throw new Error("cloud_save_conflict");
  } else if (!existing || existing.record.version !== request.baseVersion) {
    throw new Error("cloud_save_conflict");
  }

  const blobsFolderId = await getBlobsFolderId();
  const existingBlobs = new Map(
    (await listFilesInFolder(blobsFolderId)).map((file) => [file.name, file])
  );
  const maps = sourceMaps(sources);

  const filesByBlob = new Map<string, SnapshotFile[]>();
  for (const file of request.files) {
    const key = blobKey(file);
    filesByBlob.set(key, [...(filesByBlob.get(key) ?? []), file]);
  }

  const totalBytes = totalSizeOf(request.files);
  const totalFiles = request.files.length;
  let completedFiles = 0;
  let completedBytes = 0;
  const skippedFiles: SnapshotFile[] = [];
  const uploadJobs: Array<{ key: string; files: SnapshotFile[] }> = [];

  for (const [key, files] of filesByBlob) {
    const [first] = files;
    if (existingBlobs.has(first.hash)) {
      skippedFiles.push(...files);
      completedFiles += files.length;
      completedBytes += first.sizeBytes * files.length;
    } else {
      uploadJobs.push({ key, files });
    }
  }

  onProgress?.({
    completedFiles,
    totalFiles,
    completedBytes,
    totalBytes,
    currentFile: null,
  });

  let uploadedFiles = 0;
  await mapWithConcurrency(
    uploadJobs,
    MAX_CONCURRENT_BLOB_UPLOADS,
    async ({ key, files }) => {
      const [first] = files;
      const source = resolveSource(first, maps);
      onProgress?.({
        completedFiles,
        totalFiles,
        completedBytes,
        totalBytes,
        currentFile: source.relativePath,
      });
      await uploadFileFromPath(first.hash, blobsFolderId, source.absolutePath, {
        hash: first.hash,
        sizeBytes: String(first.sizeBytes),
      });
      uploadedFiles += files.length;
      completedFiles += files.length;
      completedBytes += first.sizeBytes * files.length;
      onProgress?.({
        completedFiles,
        totalFiles,
        completedBytes,
        totalBytes,
        currentFile: source.relativePath,
      });
      return key;
    }
  );

  onProgress?.({
    completedFiles: totalFiles,
    totalFiles,
    completedBytes: totalBytes,
    totalBytes,
    currentFile: null,
  });

  const pendingSnapshotId = crypto.randomUUID();
  pendingSnapshots.set(pendingSnapshotId, {
    shop,
    objectId,
    request,
    createdAt: Date.now(),
  });

  return {
    pendingSnapshotId,
    uploadedFiles,
    skippedFiles: skippedFiles.length,
  };
};

export const commitDriveSnapshot = async (
  pendingSnapshotId: string
): Promise<CommitSnapshotResponse> => {
  sweepExpiredPendingSnapshots();

  const pending = pendingSnapshots.get(pendingSnapshotId);
  if (!pending) {
    throw new Error("cloud_save_pending_snapshot_not_found");
  }
  if (Date.now() - pending.createdAt > PENDING_SNAPSHOT_TTL_MS) {
    pendingSnapshots.delete(pendingSnapshotId);
    throw new Error("cloud_save_pending_snapshot_expired");
  }

  const { shop, objectId, request } = pending;
  return withGameLock(gameKey(shop, objectId), async () => {
    const gameFolderId = await getGameFolderId(shop, objectId);
    const existing = await readSnapshotRecord(gameFolderId, { shop, objectId });
    const now = new Date().toISOString();
    let version: number;
    let snapshotId: string;

    if (existing) {
      if (existing.record.version !== request.baseVersion) {
        pendingSnapshots.delete(pendingSnapshotId);
        throw new Error("cloud_save_conflict");
      }
      version = existing.record.version + 1;
      snapshotId = existing.file.id;
    } else {
      if (request.baseVersion !== 0) {
        pendingSnapshots.delete(pendingSnapshotId);
        throw new Error("cloud_save_conflict");
      }
      version = 1;
      snapshotId = "";
    }

    const record: DriveSnapshotRecord = {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      shop,
      objectId,
      version,
      snapshotHash: request.snapshotHash,
      createdAt: existing?.record.createdAt ?? now,
      updatedAt: now,
      platform: request.platform,
      ...(request.hostname ? { hostname: request.hostname } : {}),
      ...(request.retroArchFormatVersion === 2
        ? { retroArchFormatVersion: 2 as const }
        : {}),
      customPathRawPaths: request.customPathRawPaths,
      variants: request.variants,
      files: request.files,
    };
    const appProperties = {
      schemaVersion: String(SNAPSHOT_SCHEMA_VERSION),
      version: String(version),
      snapshotHash: request.snapshotHash,
      shop,
      objectId,
    };

    const saved = existing
      ? await updateJsonFile(existing.file.id, record, appProperties)
      : await createJsonFile(
          SNAPSHOT_FILE_NAME,
          gameFolderId,
          record,
          appProperties
        );
    snapshotId = saved.id || snapshotId;
    if (!snapshotId) {
      throw new Error("cloud_save_snapshot_id_missing");
    }

    pendingSnapshots.delete(pendingSnapshotId);

    return {
      snapshotId,
      version,
      fileCount: request.files.length,
      totalSizeBytes: totalSizeOf(request.files),
      aggregateHash: request.snapshotHash,
    };
  });
};

export const listDriveSnapshots = async (
  objectId: string,
  shop: GameShop
): Promise<RemoteSnapshotSummary[]> => {
  const rootId = await findRootFolderId();
  const cloudSavesId = await findSubfolderId(CLOUD_SAVES_FOLDER, rootId);
  const gameFolderId = await findSubfolderId(
    gameFolderName(shop, objectId),
    cloudSavesId
  );
  if (!gameFolderId) return [];

  const snapshot = await readSnapshotRecord(gameFolderId, { shop, objectId });
  return snapshot ? [summaryFromRecord(snapshot.file, snapshot.record)] : [];
};

export const getDriveRestoreManifest = async (
  snapshotId: string
): Promise<RestoreManifestResponse> => {
  const { file, record } = await readSnapshotRecordById(snapshotId);
  return validateRestoreManifest({
    snapshot: {
      id: file.id,
      version: record.version,
      shop: record.shop,
      objectId: record.objectId,
    },
    customPathRawPaths: record.customPathRawPaths,
    variants: record.variants,
    files: record.files,
  });
};

export const getDriveRestoreDownloadUrls = async (
  snapshotId: string
): Promise<RestoreDownloadUrlFile[]> => {
  const { record } = await readSnapshotRecordById(snapshotId);
  const blobsFolderId = await getBlobsFolderId();
  const blobsByName = new Map(
    (await listFilesInFolder(blobsFolderId)).map((file) => [file.name, file.id])
  );
  const urlByHash = new Map<string, string>();

  const accessToken = await googleDriveAuth.getAccessToken();

  const files = await Promise.all(
    record.files.map(async (file) => {
      let downloadUrl = urlByHash.get(file.hash);
      if (!downloadUrl) {
        const blobId = blobsByName.get(file.hash);
        if (!blobId) {
          throw new Error(`cloud_save_blob_missing: ${file.hash}`);
        }
        downloadUrl = await getDownloadUrl(blobId);
        urlByHash.set(file.hash, downloadUrl);
      }
      return { ...file, downloadUrl, accessToken };
    })
  );

  return files;
};

export const deleteDriveSnapshots = async (objectId: string, shop: GameShop) =>
  withGameLock(gameKey(shop, objectId), async () => {
    const rootId = await findRootFolderId();
    const cloudSavesId = await findSubfolderId(CLOUD_SAVES_FOLDER, rootId);
    const gameFolderId = await findSubfolderId(
      gameFolderName(shop, objectId),
      cloudSavesId
    );
    if (!gameFolderId) return;

    const snapshot = await getChildFile(gameFolderId, SNAPSHOT_FILE_NAME);
    if (!snapshot) return;
    await deleteFile(snapshot.id);
  });

const toEmulationCloudSave = (
  id: string,
  record: DriveEmulationSaveRecord
): EmulationCloudSave => ({
  id,
  platform: record.platform,
  emulator: record.emulator,
  saveKind: record.saveKind,
  saveIdentity: record.saveIdentity,
  artifactLengthInBytes: record.artifactLengthInBytes,
  fileName: record.fileName,
  hostname: record.hostname,
  localLastModifiedAt: record.localLastModifiedAt,
  label: record.label,
  metadata: record.metadata,
  shop: record.shop,
  objectId: record.objectId,
  lastUploadedAt: record.lastUploadedAt,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const emulationMetadataName = (id: string) => `${id}.json`;
const emulationBinaryName = (id: string) => `${id}.bin`;

const parseEmulationSaveRecord = (
  contents: Buffer
): DriveEmulationSaveRecord => {
  let value: unknown;
  try {
    value = JSON.parse(contents.toString("utf8"));
  } catch {
    throw new Error("emulation_save_record_invalid");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("emulation_save_record_invalid");
  }
  const record = value as Record<string, unknown>;
  if (
    record.schemaVersion !== 1 ||
    typeof record.platform !== "string" ||
    typeof record.emulator !== "string" ||
    record.saveKind !== "game_save" ||
    typeof record.saveIdentity !== "string" ||
    typeof record.artifactLengthInBytes !== "number" ||
    !Number.isSafeInteger(record.artifactLengthInBytes) ||
    record.artifactLengthInBytes < 0 ||
    typeof record.fileName !== "string" ||
    typeof record.lastUploadedAt !== "string" ||
    !Number.isFinite(Date.parse(record.lastUploadedAt)) ||
    typeof record.createdAt !== "string" ||
    !Number.isFinite(Date.parse(record.createdAt)) ||
    typeof record.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(record.updatedAt))
  ) {
    throw new Error("emulation_save_record_invalid");
  }

  return {
    ...(value as DriveEmulationSaveRecord),
    hostname: typeof record.hostname === "string" ? record.hostname : null,
    localLastModifiedAt:
      typeof record.localLastModifiedAt === "string"
        ? record.localLastModifiedAt
        : null,
    label: typeof record.label === "string" ? record.label : null,
    metadata:
      record.metadata && typeof record.metadata === "object"
        ? (record.metadata as EmulationSaveMetadata | Record<string, unknown>)
        : null,
    shop:
      record.shop === "launchbox" || record.shop === "steam"
        ? record.shop
        : null,
    objectId: typeof record.objectId === "string" ? record.objectId : null,
  };
};

export interface DriveEmulationSaveUploadInput {
  platform: EmulationCloudSave["platform"];
  emulator: EmulationCloudSave["emulator"];
  shop: "launchbox" | null;
  objectId: string | null;
  saveIdentity: string;
  fileName: string;
  label: string;
  localLastModifiedAt: string;
  buffer: Buffer;
  metadata?: EmulationSaveMetadata;
}

export const uploadDriveEmulationSave = async (
  input: DriveEmulationSaveUploadInput
): Promise<EmulationCloudSave> => {
  const folderId = await getEmulationSavesFolderId();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const record: DriveEmulationSaveRecord = {
    schemaVersion: 1,
    platform: input.platform,
    emulator: input.emulator,
    saveKind: "game_save",
    saveIdentity: input.saveIdentity,
    artifactLengthInBytes: input.buffer.length,
    fileName: input.fileName,
    hostname: os.hostname() || null,
    localLastModifiedAt: input.localLastModifiedAt,
    label: input.label,
    metadata: input.metadata ?? null,
    shop: input.shop,
    objectId: input.objectId,
    lastUploadedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  const binary = await uploadBuffer(
    emulationBinaryName(id),
    folderId,
    input.buffer,
    { kind: "emulation-save-binary", saveId: id }
  );
  try {
    await createJsonFile(emulationMetadataName(id), folderId, record, {
      kind: "emulation-save",
      saveId: id,
      platform: input.platform,
      emulator: input.emulator,
      objectId: input.objectId ?? "",
      shop: input.shop ?? "",
    });
  } catch (error) {
    await deleteFile(binary.id).catch(() => {});
    throw error;
  }

  return toEmulationCloudSave(id, record);
};

export const listDriveEmulationSaves = async (
  platform: EmulationCloudSave["platform"],
  emulator: EmulationCloudSave["emulator"],
  objectId?: string | null
): Promise<EmulationCloudSave[]> => {
  const folderId = await getEmulationSavesFolderId();
  const files = (await listFilesInFolder(folderId)).filter((file) =>
    file.name.endsWith(".json")
  );
  const saves = await mapWithConcurrency(files, 8, async (file) => {
    try {
      const record = parseEmulationSaveRecord(
        await downloadFileBuffer(file.id)
      );
      if (record.platform !== platform || record.emulator !== emulator) {
        return null;
      }
      if (objectId && record.objectId !== objectId) return null;
      return toEmulationCloudSave(file.name.slice(0, -".json".length), record);
    } catch (error) {
      logger.warn("Skipping unreadable Google Drive emulation save", {
        fileId: file.id,
        error,
      });
      return null;
    }
  });

  return saves
    .filter((save): save is EmulationCloudSave => save !== null)
    .toSorted(
      (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
    );
};

export const downloadDriveEmulationSaveBytes = async (
  saveId: string
): Promise<Buffer> => {
  const folderId = await getEmulationSavesFolderId();
  const binary = await getChildFile(folderId, emulationBinaryName(saveId));
  if (!binary) throw new Error("emulation_save_binary_missing");
  return downloadFileBuffer(binary.id);
};

export const deleteDriveEmulationSave = async (saveId: string) => {
  const folderId = await getEmulationSavesFolderId();
  const [metadata, binary] = await Promise.all([
    getChildFile(folderId, emulationMetadataName(saveId)),
    getChildFile(folderId, emulationBinaryName(saveId)),
  ]);
  await Promise.all([
    metadata ? deleteFile(metadata.id) : Promise.resolve(),
    binary ? deleteFile(binary.id) : Promise.resolve(),
  ]);
};

export const updateDriveEmulationSave = async (
  saveId: string,
  body: {
    label?: string | null;
    metadata?: Record<string, unknown> | null;
  }
): Promise<EmulationCloudSave> => {
  const folderId = await getEmulationSavesFolderId();
  const metadataFile = await getChildFile(
    folderId,
    emulationMetadataName(saveId)
  );
  if (!metadataFile) throw new Error("emulation_save_not_found");

  const record = parseEmulationSaveRecord(
    await downloadFileBuffer(metadataFile.id)
  );
  const updated: DriveEmulationSaveRecord = {
    ...record,
    ...(body.label !== undefined ? { label: body.label } : {}),
    ...(body.metadata !== undefined
      ? {
          metadata: body.metadata as
            | EmulationSaveMetadata
            | Record<string, unknown>
            | null,
        }
      : {}),
    updatedAt: new Date().toISOString(),
  };
  await updateJsonFile(metadataFile.id, updated);
  return toEmulationCloudSave(saveId, updated);
};

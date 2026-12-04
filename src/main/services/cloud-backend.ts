import type {
  CloudSaveBackendKind,
  CloudSaveBackendStatus,
  CloudSaveUploadProgress,
  CommitSnapshotResponse,
  GameShop,
  LocalGameSnapshotContext,
  PrepareSnapshotRequest,
  RemoteSnapshotSummary,
  RestoreDownloadUrlFile,
  RestoreManifestResponse,
  UploadLocalGameSnapshotResult,
} from "@types";
import { SubscriptionRequiredError, UserNotLoggedInError } from "@shared";
import { toCloudSaveApiGame } from "../../shared/recompilations.js";

import {
  commitDriveSnapshot,
  deleteDriveSnapshots,
  getDriveRestoreDownloadUrls,
  getDriveRestoreManifest,
  listDriveSnapshots,
  prepareDriveSnapshotUpload,
} from "./cloud-save-backend-adapter";
import { cloudSaveFileKey } from "./cloud-save/cloud-save-contract";
import { buildDeleteGameCloudSaveSnapshotsUrl } from "./cloud-save/delete-game-cloud-save-data-policy";
import { isCloudSaveCommitTransportFailure } from "./cloud-save/snapshot-retry-policy";
import {
  groupUploadsByHash,
  validatePrepareResponse,
} from "./cloud-save/upload-local-game-snapshot-helpers";
import { validateRemoteSnapshotSummary } from "./cloud-save/cloud-save-contract";
import { getEnvValue } from "./env";
import {
  googleDriveAuth,
  GoogleDriveNotConfiguredError,
  GoogleDriveNotConnectedError,
  GoogleDriveReconnectRequiredError,
} from "./google-oauth";
import { HydraApi } from "./hydra-api";
import { NativeAddon } from "./native-addon";

const MAX_CONCURRENT_UPLOADS = 8;
const HYDRA_CLOUD_SAVE_OPTIONS = {
  needsAuth: true,
  needsSubscription: true,
} as const;

type ProgressCallback = (progress: CloudSaveUploadProgress) => void;

export interface PrepareCloudSaveSnapshotInput {
  request: PrepareSnapshotRequest;
  context: LocalGameSnapshotContext;
  onProgress?: ProgressCallback;
}

const blobKey = (file: { hash: string; sizeBytes: number }) =>
  JSON.stringify([file.hash, file.sizeBytes]);

export const getCloudSaveBackendKind = (): CloudSaveBackendKind => {
  const configured = getEnvValue("ODYSSEUS_CLOUD_BACKEND")?.toLowerCase();
  return configured === "hydra" ? "hydra" : "google-drive";
};

export const isGoogleDriveCloudBackend = () =>
  getCloudSaveBackendKind() === "google-drive";

export const getCloudSaveBackendStatus =
  async (): Promise<CloudSaveBackendStatus> => {
    if (!isGoogleDriveCloudBackend()) {
      const connected =
        HydraApi.isLoggedIn() && HydraApi.hasActiveSubscription();
      return {
        backend: "hydra",
        configured: true,
        connected,
        email: null,
        displayName: null,
        needsReconnect: false,
        error: null,
      };
    }

    return googleDriveAuth.getStatus();
  };

export const connectGoogleDrive = () => googleDriveAuth.authorize();
export const disconnectGoogleDrive = () => googleDriveAuth.disconnect();

export const assertCloudSaveBackendReady = async () => {
  if (!isGoogleDriveCloudBackend()) {
    if (!HydraApi.isLoggedIn()) throw new UserNotLoggedInError();
    if (!HydraApi.hasActiveSubscription()) {
      throw new SubscriptionRequiredError();
    }
    return;
  }

  const status = await googleDriveAuth.getStatus();
  if (!status.configured) throw new GoogleDriveNotConfiguredError();
  if (status.needsReconnect) throw new GoogleDriveReconnectRequiredError();
  if (!status.connected) throw new GoogleDriveNotConnectedError();
};

export const canUseCloudSaveBackend = async () =>
  (await getCloudSaveBackendStatus()).connected;

const prepareHydraSnapshotUpload = async ({
  request,
  context,
  onProgress,
}: PrepareCloudSaveSnapshotInput): Promise<UploadLocalGameSnapshotResult> => {
  const response = validatePrepareResponse(
    await HydraApi.post<unknown>(
      "/profile/cloud-saves/prepare-snapshot",
      request,
      HYDRA_CLOUD_SAVE_OPTIONS
    )
  );
  if (response.snapshotHash !== request.snapshotHash) {
    throw new Error("Prepare snapshot hash does not match the proposal");
  }

  const sourceByIdentity = new Map(
    context.sourceFiles.map((file) => [cloudSaveFileKey(file), file])
  );
  const sourceByBlob = new Map(
    context.sourceFiles.map((file) => [blobKey(file), file])
  );
  const proposalByIdentity = new Map(
    request.files.map((file) => [cloudSaveFileKey(file), file])
  );
  if (
    proposalByIdentity.size !== request.files.length ||
    response.files.length !== proposalByIdentity.size
  ) {
    throw new Error("Prepare snapshot response does not cover proposal files");
  }

  const responseItems = response.files.map((file) => {
    const key = cloudSaveFileKey(file);
    const proposal = proposalByIdentity.get(key);
    if (!proposal) {
      throw new Error(`Unknown prepare response file ${key}`);
    }
    let source = sourceByIdentity.get(key);
    if (file.status === "upload") {
      if (
        file.requiredHeaders["Content-Length"] !== String(proposal.sizeBytes) ||
        file.requiredHeaders["x-amz-checksum-sha256"] !==
          Buffer.from(proposal.hash, "hex").toString("base64")
      ) {
        throw new Error("Prepare upload headers do not match the proposal");
      }
      source ??= sourceByBlob.get(blobKey(proposal));
      if (
        source?.hash !== proposal.hash ||
        source?.sizeBytes !== proposal.sizeBytes
      ) {
        throw new Error(`Missing local upload source for ${key}`);
      }
    }
    return { file, proposal, source };
  });

  const totalBytes = responseItems.reduce(
    (total, item) => total + item.proposal.sizeBytes,
    0
  );
  const skipped = responseItems.filter((item) => item.file.status === "skip");
  let completedFiles = skipped.length;
  let completedBytes = skipped.reduce(
    (total, item) => total + item.proposal.sizeBytes,
    0
  );
  const emitProgress = (currentFile: string | null) =>
    onProgress?.({
      completedFiles,
      totalFiles: response.files.length,
      completedBytes,
      totalBytes,
      currentFile,
    });
  emitProgress(null);

  const uploadItems = responseItems.flatMap(({ file, source }) =>
    file.status === "upload" && source ? [{ file, source }] : []
  );
  const uploadJobs = [...groupUploadsByHash(uploadItems).values()];
  const activeFiles = new Map<number, string>();
  let nextUploadIndex = 0;
  let hasFailed = false;
  const emitCurrentProgress = () =>
    emitProgress(activeFiles.values().next().value ?? null);

  const runWorker = async () => {
    while (!hasFailed) {
      const uploadIndex = nextUploadIndex;
      if (uploadIndex >= uploadJobs.length) return;
      nextUploadIndex += 1;
      const uploads = uploadJobs[uploadIndex];
      const [{ file, source }] = uploads;
      activeFiles.set(uploadIndex, source.relativePath);
      emitCurrentProgress();

      try {
        await NativeAddon.uploadLocalSaveBlob(
          source.absolutePath,
          file.uploadUrl,
          file.requiredHeaders["Content-Length"],
          file.requiredHeaders["x-amz-checksum-sha256"]
        );
      } catch (error) {
        hasFailed = true;
        activeFiles.delete(uploadIndex);
        throw error;
      }

      activeFiles.delete(uploadIndex);
      if (hasFailed) return;
      completedFiles += uploads.length;
      completedBytes += uploads.reduce(
        (total, upload) => total + upload.source.sizeBytes,
        0
      );
      emitCurrentProgress();
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(MAX_CONCURRENT_UPLOADS, uploadJobs.length) },
      runWorker
    )
  );

  return {
    pendingSnapshotId: response.pendingSnapshotId,
    uploadedFiles: responseItems.length - skipped.length,
    skippedFiles: skipped.length,
  };
};

export const prepareCloudSaveSnapshot = (
  input: PrepareCloudSaveSnapshotInput
): Promise<UploadLocalGameSnapshotResult> =>
  isGoogleDriveCloudBackend()
    ? prepareDriveSnapshotUpload({
        request: input.request,
        sources: input.context.sourceFiles,
        onProgress: input.onProgress,
      })
    : prepareHydraSnapshotUpload(input);

const validateCommitResponse = (value: unknown): CommitSnapshotResponse => {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid commit snapshot response");
  }
  const response = value as Record<string, unknown>;
  if (
    Object.keys(response).some(
      (key) =>
        ![
          "snapshotId",
          "version",
          "fileCount",
          "totalSizeBytes",
          "aggregateHash",
        ].includes(key)
    ) ||
    typeof response.snapshotId !== "string" ||
    response.snapshotId.length === 0 ||
    typeof response.version !== "number" ||
    !Number.isSafeInteger(response.version) ||
    response.version < 1 ||
    typeof response.fileCount !== "number" ||
    !Number.isSafeInteger(response.fileCount) ||
    response.fileCount < 0 ||
    typeof response.totalSizeBytes !== "number" ||
    !Number.isSafeInteger(response.totalSizeBytes) ||
    response.totalSizeBytes < 0 ||
    typeof response.aggregateHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(response.aggregateHash)
  ) {
    throw new Error("Invalid commit snapshot response");
  }
  return value as CommitSnapshotResponse;
};

const commitHydraSnapshot = async (pendingSnapshotId: string) => {
  let response: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await HydraApi.post<unknown>(
        "/profile/cloud-saves/commit-snapshot",
        { pendingSnapshotId },
        HYDRA_CLOUD_SAVE_OPTIONS
      );
      break;
    } catch (error) {
      if (attempt === 0 && isCloudSaveCommitTransportFailure(error)) continue;
      throw error;
    }
  }
  return validateCommitResponse(response);
};

export const commitCloudSaveSnapshot = (
  pendingSnapshotId: string
): Promise<CommitSnapshotResponse> =>
  isGoogleDriveCloudBackend()
    ? commitDriveSnapshot(pendingSnapshotId)
    : commitHydraSnapshot(pendingSnapshotId);

const validateRemoteSnapshots = (value: unknown): RemoteSnapshotSummary[] => {
  if (!Array.isArray(value)) throw new Error("Invalid snapshots response");
  if (value.length > 1) {
    throw new Error("Cloud Save API returned more than one active snapshot");
  }
  return value.map(validateRemoteSnapshotSummary);
};

export const listCloudSaveSnapshots = async (
  objectId: string,
  shop: GameShop
): Promise<RemoteSnapshotSummary[]> => {
  if (isGoogleDriveCloudBackend()) {
    return listDriveSnapshots(objectId, shop);
  }
  return validateRemoteSnapshots(
    await HydraApi.get<unknown>(
      "/profile/cloud-saves/snapshots",
      toCloudSaveApiGame(shop, objectId),
      HYDRA_CLOUD_SAVE_OPTIONS
    )
  );
};

export const getCloudSaveRestoreManifest = async (
  snapshotId: string
): Promise<RestoreManifestResponse> => {
  if (isGoogleDriveCloudBackend()) {
    return getDriveRestoreManifest(snapshotId);
  }
  return HydraApi.get<RestoreManifestResponse>(
    "/profile/cloud-saves/snapshot-restore-manifest",
    { snapshotId },
    HYDRA_CLOUD_SAVE_OPTIONS
  );
};

export const getCloudSaveDownloadUrls = async (
  snapshotId: string
): Promise<RestoreDownloadUrlFile[]> => {
  if (isGoogleDriveCloudBackend()) {
    return getDriveRestoreDownloadUrls(snapshotId);
  }
  return HydraApi.get<RestoreDownloadUrlFile[]>(
    "/profile/cloud-saves/snapshot-download-urls",
    { snapshotId },
    HYDRA_CLOUD_SAVE_OPTIONS
  );
};

export const deleteCloudSaveSnapshots = async (
  objectId: string,
  shop: GameShop
) => {
  if (isGoogleDriveCloudBackend()) {
    return deleteDriveSnapshots(objectId, shop);
  }
  return HydraApi.delete<void>(
    buildDeleteGameCloudSaveSnapshotsUrl(objectId, shop),
    HYDRA_CLOUD_SAVE_OPTIONS
  );
};

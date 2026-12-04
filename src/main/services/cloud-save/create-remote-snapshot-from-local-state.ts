import type {
  CloudSaveUploadProgress,
  CommitSnapshotResponse,
  GameShop,
  LocalGameSnapshotContext,
  RemoteGameSnapshot,
  SnapshotFile,
} from "@types";

import { commitCloudSaveSnapshot } from "../cloud-backend";
import { buildCloudSaveAggregateHash } from "./snapshot-aggregate-hash";
import { assertCloudSaveV2Eligible } from "./assert-cloud-save-executable";
import { buildLocalGameSnapshotContext } from "./build-local-game-snapshot";
import { getCloudSaveCustomPathBindings } from "./custom-path-store";
import { cloudSaveCustomPathContextFromPathContext } from "./custom-path";
import { getEmulatorSaveProvider } from "./emulator-save-provider";
import { assertEmulatorDiscIdentity } from "./emulator-disc-identity.js";
import { cloudSaveFileKey } from "./cloud-save-contract";
import { saveCloudSaveSyncAnchor } from "./sync-anchor";
import { shouldReprepareCloudSaveSnapshot } from "./snapshot-retry-policy";
import {
  uploadLocalGameSnapshot,
  type PrepareLocalSnapshotOptions,
} from "./upload-local-game-snapshot";

type ProgressCallback = (progress: CloudSaveUploadProgress) => void;

export interface CreateRemoteSnapshotOptions
  extends PrepareLocalSnapshotOptions {
  expectedSnapshotId?: string | null;
  unresolvedRemoteEntryIds?: string[];
  updateAnchor?: boolean;
  assertEnvironmentCurrent?: () => Promise<void>;
}

const resolveCreateRemoteSnapshotOptions = (
  options?: CreateRemoteSnapshotOptions
) => {
  if (options !== undefined) return options;
  return { baseVersion: 0 };
};

export const createRemoteSnapshotFromLocalState = async (
  objectId: string,
  shop: GameShop,
  onProgress?: ProgressCallback,
  localSnapshotContext?: LocalGameSnapshotContext,
  options?: CreateRemoteSnapshotOptions
): Promise<RemoteGameSnapshot | null> => {
  const game = await assertCloudSaveV2Eligible(objectId, shop);
  const resolvedOptions = resolveCreateRemoteSnapshotOptions(options);
  const context =
    localSnapshotContext ??
    (await buildLocalGameSnapshotContext(objectId, shop));
  const variants = resolvedOptions.variants ?? context.variants;
  const files: SnapshotFile[] = resolvedOptions.files ?? context.files;
  const saveIdentity = await assertEmulatorDiscIdentity(game);
  if (saveIdentity) {
    const bindings = await getCloudSaveCustomPathBindings(
      shop,
      objectId,
      cloudSaveCustomPathContextFromPathContext(context.pathContext)
    );
    saveIdentity.assertSnapshotFiles(files, bindings.ready);
  }
  const customPathRawPaths =
    resolvedOptions.customPathRawPaths ?? context.customPathRawPaths;
  const expectedAggregateHash =
    resolvedOptions.aggregateHash ??
    buildCloudSaveAggregateHash({ variants, files });

  let committed: CommitSnapshotResponse | null = null;
  for (let prepareAttempt = 0; prepareAttempt < 2; prepareAttempt += 1) {
    try {
      await resolvedOptions.assertEnvironmentCurrent?.();
      const upload = await uploadLocalGameSnapshot(
        objectId,
        shop,
        onProgress,
        context,
        {
          ...resolvedOptions,
          ...(getEmulatorSaveProvider(game) === "retroarch"
            ? { retroArchFormatVersion: 2 as const }
            : {}),
          variants,
          files,
          customPathRawPaths,
          aggregateHash: expectedAggregateHash,
        }
      );
      if (!upload.pendingSnapshotId) return null;
      await resolvedOptions.assertEnvironmentCurrent?.();
      committed = await commitCloudSaveSnapshot(upload.pendingSnapshotId);
      break;
    } catch (error) {
      if (prepareAttempt === 0 && shouldReprepareCloudSaveSnapshot(error))
        continue;
      throw error;
    }
  }
  if (!committed) throw new Error("Cloud Save commit did not complete");

  const expectedTotalSize = files.reduce(
    (total, file) => total + file.sizeBytes,
    0
  );
  if (
    committed.version !== resolvedOptions.baseVersion + 1 ||
    (resolvedOptions.expectedSnapshotId &&
      committed.snapshotId !== resolvedOptions.expectedSnapshotId) ||
    committed.fileCount !== files.length ||
    committed.totalSizeBytes !== expectedTotalSize ||
    committed.aggregateHash !== expectedAggregateHash
  ) {
    throw new Error("Committed Cloud Save snapshot is inconsistent");
  }

  if (resolvedOptions.updateAnchor !== false) {
    await resolvedOptions.assertEnvironmentCurrent?.();
    await saveCloudSaveSyncAnchor(shop, objectId, context.environmentId, {
      schemaVersion: 4,
      environmentId: context.environmentId,
      baseSnapshotId: committed.snapshotId,
      baseVersion: committed.version,
      baseAggregateHash: committed.aggregateHash,
      entries: files.map((file) => ({
        variantId: file.variantId,
        rawPath: file.rawPath,
        relativePath: file.relativePath,
        hash: file.hash,
        sizeBytes: file.sizeBytes,
        ...(file.stateMetadata ? { stateMetadata: file.stateMetadata } : {}),
      })),
      unresolvedRemoteEntryIds: (
        resolvedOptions.unresolvedRemoteEntryIds ?? []
      ).filter((entryId) =>
        files.some((file) => cloudSaveFileKey(file) === entryId)
      ),
      updatedAt: new Date().toISOString(),
    });
  }

  return {
    id: committed.snapshotId,
    version: committed.version,
    fileCount: committed.fileCount,
    totalSizeBytes: committed.totalSizeBytes,
    aggregateHash: committed.aggregateHash,
  };
};

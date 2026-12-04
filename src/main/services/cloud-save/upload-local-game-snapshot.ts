import os from "node:os";

import type {
  CloudSaveUploadProgress,
  GameShop,
  LocalGameSnapshotContext,
  SnapshotFile,
  SnapshotVariant,
  UploadLocalGameSnapshotResult,
} from "@types";

import { prepareCloudSaveSnapshot } from "../cloud-backend";
import { buildLocalGameSnapshotContext } from "./build-local-game-snapshot";
import { buildPrepareSnapshotPayload } from "./prepare-snapshot-payload";
import { assertCloudSaveUploadWithinLimits } from "./upload-limits";

type ProgressCallback = (progress: CloudSaveUploadProgress) => void;

export interface PrepareLocalSnapshotOptions {
  baseVersion: number;
  retroArchFormatVersion?: 2;
  customPathRawPaths?: string[];
  variants?: SnapshotVariant[];
  files?: SnapshotFile[];
  aggregateHash?: string;
}

const resolvePrepareLocalSnapshotOptions = (
  options?: PrepareLocalSnapshotOptions
) => {
  if (options !== undefined) return options;
  return { baseVersion: 0 };
};

export const uploadLocalGameSnapshot = async (
  objectId: string,
  shop: GameShop,
  onProgress?: ProgressCallback,
  localSnapshotContext?: LocalGameSnapshotContext,
  options?: PrepareLocalSnapshotOptions
): Promise<UploadLocalGameSnapshotResult> => {
  const resolvedOptions = resolvePrepareLocalSnapshotOptions(options);
  const context =
    localSnapshotContext ??
    (await buildLocalGameSnapshotContext(objectId, shop));
  const proposalVariants = resolvedOptions.variants ?? context.variants;
  const proposalFiles = resolvedOptions.files ?? context.files;
  const proposalCustomPathRawPaths =
    resolvedOptions.customPathRawPaths ?? context.customPathRawPaths;
  const aggregateHash = resolvedOptions.aggregateHash ?? context.aggregateHash;

  assertCloudSaveUploadWithinLimits(proposalFiles);

  const request = buildPrepareSnapshotPayload({
    shop,
    objectId,
    platform: context.pathContext.platform,
    hostname: os.hostname() || undefined,
    snapshotHash: aggregateHash,
    baseVersion: resolvedOptions.baseVersion,
    retroArchFormatVersion: resolvedOptions.retroArchFormatVersion,
    customPathRawPaths: proposalCustomPathRawPaths,
    variants: proposalVariants,
    files: proposalFiles,
  });

  return prepareCloudSaveSnapshot({ request, context, onProgress });
};

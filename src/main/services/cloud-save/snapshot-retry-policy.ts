import { isAxiosError } from "axios";

const TRANSPORT_ERROR_PATTERN =
  /Request failed with|ECONN|ETIMEDOUT|timeout|socket hang up|fetch failed|EAI_AGAIN|ENOTFOUND|EPIPE/i;

export const isCloudSaveCommitTransportFailure = (error: unknown) =>
  (isAxiosError(error) && !error.response) ||
  (!isAxiosError(error) &&
    error instanceof Error &&
    TRANSPORT_ERROR_PATTERN.test(error.message));

const REPREPARE_ERROR_TOKENS = [
  "cloud_save_upload_url_expired",
  "cloud_save_pending_snapshot_expired",
  "cloud_save_pending_snapshot_incomplete",
  "cloud_save_pending_snapshot_not_found",
];

export const shouldReprepareCloudSaveSnapshot = (error: unknown) => {
  if (
    error instanceof Error &&
    REPREPARE_ERROR_TOKENS.some((token) => error.message.includes(token))
  ) {
    return true;
  }
  if (!isAxiosError(error)) return false;
  const payload = JSON.stringify(error.response?.data ?? "");
  return (
    payload.includes("game/cloud-save-pending-snapshot-expired") ||
    payload.includes("game/cloud-save-pending-snapshot-incomplete") ||
    payload.includes("game/cloud-save-pending-snapshot-not-found")
  );
};

export const shouldRetryCloudSaveConflict = (error: unknown, attempt: number) =>
  attempt === 0 &&
  ((isAxiosError(error) && error.response?.status === 409) ||
    (error instanceof Error && error.message.includes("cloud_save_conflict")));

export const shouldRetryCloudSaveStateChange = (attempt: number) =>
  attempt === 0;

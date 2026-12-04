export type CloudSaveBackendKind = "google-drive" | "hydra";

export interface CloudSaveBackendStatus {
  backend: CloudSaveBackendKind;
  configured: boolean;
  connected: boolean;
  email: string | null;
  displayName: string | null;
  needsReconnect: boolean;
  error: string | null;
}

import {
  assertCloudSaveBackendReady,
  canUseCloudSaveBackend,
} from "../cloud-backend";

export const canAccessCloudSaves = () => canUseCloudSaveBackend();

export const assertCloudSaveSubscription = () => assertCloudSaveBackendReady();

import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getCloudSaveBackendStatus,
} from "@main/services/cloud-backend";

import { registerEvent } from "../register-event";

registerEvent("getCloudSaveBackendStatus", () => getCloudSaveBackendStatus());

registerEvent("connectGoogleDrive", () => connectGoogleDrive());

registerEvent("disconnectGoogleDrive", () => disconnectGoogleDrive());

import {
  assertCloudSaveSubscription,
  dismissPendingCloudSaveCustomPathApproval,
} from "@main/services/cloud-save";

import { registerEvent } from "../register-event";

registerEvent(
  "dismissCloudSaveCustomPathApproval",
  async (_event: Electron.IpcMainInvokeEvent, approvalId: string) => {
    await assertCloudSaveSubscription();
    dismissPendingCloudSaveCustomPathApproval(approvalId);
  }
);

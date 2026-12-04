import { db, levelKeys } from "@main/level";
import type { User } from "@types";

import { getEnvValue } from "../env";

interface GoogleDriveAuthIdentity {
  email?: string | null;
}

const isHydraCloudBackend = () =>
  getEnvValue("ODYSSEUS_CLOUD_BACKEND")?.toLowerCase() === "hydra";

/**
 * Returns the account scope used for cloud-save bookkeeping stored on this
 * machine (sync anchors, custom paths, pending deletions, emulator bindings).
 *
 * Hydra Cloud scopes by the signed-in Hydra account. The Google Drive backend
 * has no Hydra account, so it scopes by the connected Google account instead.
 * This keeps every cloud-save flow usable without a Hydra login.
 */
export const getCloudSaveAccountId = async (): Promise<string> => {
  if (isHydraCloudBackend()) {
    const user = await db.get<string, User>(levelKeys.user, {
      valueEncoding: "json",
    });
    if (!user?.id) {
      throw new Error("Cloud save sync requires a signed-in user");
    }
    return user.id;
  }

  const auth = await db
    .get<string, GoogleDriveAuthIdentity>(levelKeys.googleDriveAuth, {
      valueEncoding: "json",
    })
    .catch(() => null);

  return `google-drive:${auth?.email ?? "local"}`;
};

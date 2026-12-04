import type { GameShop } from "@types";

import { listCloudSaveSnapshots } from "../cloud-backend";

export const listRemoteGameSnapshots = (objectId: string, shop: GameShop) =>
  listCloudSaveSnapshots(objectId, shop);

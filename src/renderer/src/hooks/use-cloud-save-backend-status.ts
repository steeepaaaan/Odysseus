import { useCallback, useEffect, useMemo, useState } from "react";
import type { CloudSaveBackendStatus } from "@types";
import { getCloudSaveAccessAction } from "@shared";

export function useCloudSaveBackendStatus(
  isAuthenticated: boolean,
  hasActiveSubscription: boolean
) {
  const [status, setStatus] = useState<CloudSaveBackendStatus | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const backendStatus = await window.electron.getCloudSaveBackendStatus();
      setStatus(backendStatus);
    } catch (err) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const connectGoogleDrive = useCallback(async () => {
    setError(null);
    try {
      const backendStatus = await window.electron.connectGoogleDrive();
      setStatus(backendStatus);
    } catch (err) {
      setError(err);
      throw err;
    }
  }, []);

  const disconnectGoogleDrive = useCallback(async () => {
    setError(null);
    try {
      await window.electron.disconnectGoogleDrive();
      await refresh();
    } catch (err) {
      setError(err);
    }
  }, [refresh]);

  const cloudSaveAccessAction = useMemo<
    "sign-in" | "connect-drive" | "paywall" | "open"
  >(() => {
    if (!status) return "sign-in";
    if (status.backend === "google-drive") {
      if (status.needsReconnect || !status.connected) return "connect-drive";
      return "open";
    }
    return getCloudSaveAccessAction(isAuthenticated, hasActiveSubscription);
  }, [status, isAuthenticated, hasActiveSubscription]);

  const canUseCloudSaves = cloudSaveAccessAction === "open";

  return {
    status,
    isLoading,
    error,
    cloudSaveAccessAction,
    canUseCloudSaves,
    connectGoogleDrive,
    disconnectGoogleDrive,
    refresh,
  };
}

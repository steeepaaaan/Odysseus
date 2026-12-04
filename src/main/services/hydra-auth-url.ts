export const DEFAULT_HYDRA_AUTH_URL = "https://auth.hydralauncher.gg";

const LEGACY_HYDRA_AUTH_URLS = new Set([
  "https://hydra.la",
  "https://www.hydra.la",
  "http://hydra.la",
  "http://www.hydra.la",
  "https://auth.hydra.losbroxas.org",
]);

export const resolveHydraAuthBaseUrl = (
  configuredUrl?: string | null
): string => {
  const trimmed = configuredUrl?.trim().replace(/\/+$/, "") ?? "";
  if (!trimmed || LEGACY_HYDRA_AUTH_URLS.has(trimmed.toLowerCase())) {
    return DEFAULT_HYDRA_AUTH_URL;
  }

  return trimmed;
};

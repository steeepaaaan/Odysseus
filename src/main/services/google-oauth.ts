import crypto from "node:crypto";
import http from "node:http";

import { shell } from "electron";

import { db, levelKeys } from "@main/level";
import type { CloudSaveBackendStatus } from "@types";

import { getEnvValue, loadLocalEnv } from "./env";
import { logger } from "./logger";

loadLocalEnv();

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";
const DEFAULT_REDIRECT_URI = "http://127.0.0.1:42813/oauth2callback";
const DRIVE_APPDATA_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const OPENID_SCOPES = ["openid", "email", "profile"];
const AUTH_TIMEOUT_MS = 5 * 60 * 1000;

export interface GoogleDriveAuthRecord {
  refreshToken: string;
  accessToken: string | null;
  expiresAt: number;
  scopes: string[];
  email: string | null;
  displayName: string | null;
  connectedAt: string;
  needsReconnect: boolean;
  lastError: string | null;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface UserInfoResponse {
  email?: string;
  name?: string;
}

export class GoogleDriveNotConfiguredError extends Error {
  constructor() {
    super("google_drive_not_configured");
    this.name = "GoogleDriveNotConfiguredError";
  }
}

export class GoogleDriveNotConnectedError extends Error {
  constructor() {
    super("google_drive_not_connected");
    this.name = "GoogleDriveNotConnectedError";
  }
}

export class GoogleDriveReconnectRequiredError extends Error {
  constructor() {
    super("google_drive_reconnect_required");
    this.name = "GoogleDriveReconnectRequiredError";
  }
}

export const getGoogleClientId = () =>
  getEnvValue("GOOGLE_CLIENT_ID", "MAIN_VITE_GOOGLE_CLIENT_ID");

export const getGoogleClientSecret = () =>
  getEnvValue("GOOGLE_CLIENT_SECRET", "MAIN_VITE_GOOGLE_CLIENT_SECRET");

export const getGoogleRedirectUri = () =>
  getEnvValue("GOOGLE_REDIRECT_URI", "MAIN_VITE_GOOGLE_REDIRECT_URI") ??
  DEFAULT_REDIRECT_URI;

export const isGoogleDriveConfigured = () => Boolean(getGoogleClientId());

const readAuthRecord = async (): Promise<GoogleDriveAuthRecord | null> => {
  try {
    const record = await db.get<string, GoogleDriveAuthRecord>(
      levelKeys.googleDriveAuth,
      { valueEncoding: "json" }
    );
    return record ?? null;
  } catch {
    return null;
  }
};

const writeAuthRecord = (record: GoogleDriveAuthRecord) =>
  db.put<string, GoogleDriveAuthRecord>(levelKeys.googleDriveAuth, record, {
    valueEncoding: "json",
  });

const exchangeToken = async (
  params: Record<string, string>
): Promise<TokenResponse> => {
  const clientId = getGoogleClientId();
  if (!clientId) throw new GoogleDriveNotConfiguredError();

  const body = new URLSearchParams({
    client_id: clientId,
    ...params,
  });
  const clientSecret = getGoogleClientSecret();
  if (clientSecret) body.set("client_secret", clientSecret);

  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = (await response.json().catch(() => ({}))) as TokenResponse;

  if (!response.ok || data.error) {
    const reason =
      data.error_description ?? data.error ?? String(response.status);
    throw new Error(`google_oauth_token_error: ${reason}`);
  }

  return data;
};

const fetchUserInfo = async (accessToken: string) => {
  try {
    const response = await fetch(USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return { email: null, name: null };
    const data = (await response.json()) as UserInfoResponse;
    return {
      email: data.email ?? null,
      name: data.name ?? null,
    };
  } catch {
    return { email: null, name: null };
  }
};

const waitForAuthorizationCode = (
  redirectUri: string,
  expectedState: string
): Promise<string> => {
  const url = new URL(redirectUri);
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    throw new Error("google_oauth_redirect_must_be_loopback");
  }

  const port = url.port ? Number(url.port) : 80;

  return new Promise((resolve, reject) => {
    let settled = false;
    const server = http.createServer((request, response) => {
      const requestUrl = new URL(
        request.url ?? "/",
        `${url.protocol}//${url.hostname}:${port}`
      );
      if (requestUrl.pathname !== url.pathname) {
        response.writeHead(404).end("Not found");
        return;
      }

      const error = requestUrl.searchParams.get("error");
      const code = requestUrl.searchParams.get("code");
      const state = requestUrl.searchParams.get("state");

      const finish = (status: number, message: string) => {
        response.writeHead(status, {
          "Content-Type": "text/plain; charset=utf-8",
        });
        response.end(message);
      };

      if (error) {
        finish(
          400,
          "Google Drive authorization was cancelled. You can close this tab."
        );
        reject(new Error(`google_oauth_denied: ${error}`));
        return;
      }

      if (state !== expectedState) {
        finish(400, "Invalid OAuth state. You can close this tab.");
        reject(new Error("google_oauth_state_mismatch"));
        return;
      }

      if (!code) {
        finish(400, "Missing authorization code. You can close this tab.");
        reject(new Error("google_oauth_missing_code"));
        return;
      }

      finish(
        200,
        "Odysseus is connected to Google Drive. You can close this tab."
      );
      resolve(code);
    });

    const close = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      server.close();
    };

    const timeout = setTimeout(() => {
      close();
      reject(new Error("google_oauth_timeout"));
    }, AUTH_TIMEOUT_MS);
    timeout.unref?.();

    server.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(error);
    });

    server.listen(port, url.hostname, () => {
      const originalResolve = resolve;
      const originalReject = reject;
      resolve = (code) => {
        close();
        originalResolve(code);
      };
      reject = (error) => {
        close();
        originalReject(error);
      };
    });
  });
};

class GoogleDriveAuthService {
  private static refreshInFlight: Promise<GoogleDriveAuthRecord> | null = null;

  public static async getStatus(): Promise<CloudSaveBackendStatus> {
    const configured = isGoogleDriveConfigured();
    const record = await readAuthRecord();

    return {
      backend: "google-drive",
      configured,
      connected: Boolean(
        configured && record && !record.needsReconnect && record.refreshToken
      ),
      email: record?.email ?? null,
      displayName: record?.displayName ?? null,
      needsReconnect: Boolean(record?.needsReconnect),
      error: record?.lastError ?? null,
    };
  }

  public static async authorize(): Promise<CloudSaveBackendStatus> {
    const clientId = getGoogleClientId();
    if (!clientId) throw new GoogleDriveNotConfiguredError();

    const redirectUri = getGoogleRedirectUri();
    const codeVerifier = crypto.randomBytes(32).toString("base64url");
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");
    const state = crypto.randomBytes(24).toString("base64url");
    const authorizationCode = waitForAuthorizationCode(redirectUri, state);

    const authUrl = new URL(AUTH_ENDPOINT);
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set(
      "scope",
      [DRIVE_APPDATA_SCOPE, ...OPENID_SCOPES].join(" ")
    );
    authUrl.searchParams.set("access_type", "offline");
    authUrl.searchParams.set("prompt", "consent");
    authUrl.searchParams.set("include_granted_scopes", "true");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");

    await shell.openExternal(authUrl.toString());
    const code = await authorizationCode;
    const token = await exchangeToken({
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });

    if (!token.access_token) {
      throw new Error("google_oauth_missing_access_token");
    }

    const previous = await readAuthRecord();
    const userInfo = await fetchUserInfo(token.access_token);
    const record: GoogleDriveAuthRecord = {
      refreshToken: token.refresh_token ?? previous?.refreshToken ?? "",
      accessToken: token.access_token,
      expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
      scopes: token.scope?.split(" ") ?? [DRIVE_APPDATA_SCOPE],
      email: userInfo.email ?? previous?.email ?? null,
      displayName: userInfo.name ?? previous?.displayName ?? null,
      connectedAt: new Date().toISOString(),
      needsReconnect: false,
      lastError: null,
    };

    if (!record.refreshToken) {
      throw new Error("google_oauth_missing_refresh_token");
    }

    await writeAuthRecord(record);
    logger.info("Google Drive account connected", { email: record.email });
    return this.getStatus();
  }

  public static async disconnect() {
    await db.del(levelKeys.googleDriveAuth).catch(() => {});
    logger.info("Google Drive account disconnected");
  }

  public static async getAccessToken(options?: {
    forceRefresh?: boolean;
  }): Promise<string> {
    if (!isGoogleDriveConfigured()) throw new GoogleDriveNotConfiguredError();

    const record = await readAuthRecord();
    if (!record?.refreshToken) throw new GoogleDriveNotConnectedError();
    if (record.needsReconnect) throw new GoogleDriveReconnectRequiredError();

    if (
      !options?.forceRefresh &&
      record.accessToken &&
      record.expiresAt > Date.now() + 60_000
    ) {
      return record.accessToken;
    }

    if (this.refreshInFlight) {
      const refreshed = await this.refreshInFlight;
      if (refreshed.accessToken) return refreshed.accessToken;
    }

    this.refreshInFlight = this.refresh(record).finally(() => {
      this.refreshInFlight = null;
    });
    const refreshed = await this.refreshInFlight;
    if (!refreshed.accessToken) throw new GoogleDriveReconnectRequiredError();
    return refreshed.accessToken;
  }

  private static async refresh(
    record: GoogleDriveAuthRecord
  ): Promise<GoogleDriveAuthRecord> {
    // Another call may have refreshed while this one waited.
    const current = (await readAuthRecord()) ?? record;
    if (
      current.accessToken &&
      current.expiresAt > Date.now() + 60_000 &&
      !current.needsReconnect
    ) {
      return current;
    }

    try {
      const token = await exchangeToken({
        refresh_token: current.refreshToken,
        grant_type: "refresh_token",
      });
      if (!token.access_token) {
        throw new Error("google_oauth_missing_access_token");
      }

      const refreshed: GoogleDriveAuthRecord = {
        ...current,
        accessToken: token.access_token,
        expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
        scopes: token.scope?.split(" ") ?? current.scopes,
        needsReconnect: false,
        lastError: null,
      };
      await writeAuthRecord(refreshed);
      return refreshed;
    } catch (error) {
      const failed: GoogleDriveAuthRecord = {
        ...current,
        accessToken: null,
        expiresAt: 0,
        needsReconnect: true,
        lastError: error instanceof Error ? error.message : String(error),
      };
      await writeAuthRecord(failed);
      logger.warn("Google Drive token refresh failed", failed.lastError);
      throw new GoogleDriveReconnectRequiredError();
    }
  }
}

export const googleDriveAuth = GoogleDriveAuthService;

import fs from "node:fs";
import type { ClientRequest } from "node:http";
import https from "node:https";

import { googleDriveAuth } from "./google-oauth";
import { logger } from "./logger";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";
const APP_DATA_FOLDER = "appDataFolder";
const FILE_FIELDS =
  "id,name,mimeType,size,createdTime,modifiedTime,parents,appProperties";
const LIST_FIELDS = `nextPageToken,files(${FILE_FIELDS})`;

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
  modifiedTime?: string;
  parents?: string[];
  appProperties?: Record<string, string>;
}

interface DriveFileList {
  nextPageToken?: string;
  files?: DriveFile[];
}

const escapeQueryValue = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

const parseErrorMessage = async (response: Response) => {
  const text = await response.text().catch(() => "");
  if (!text) return `HTTP ${response.status}`;
  try {
    const data = JSON.parse(text) as {
      error?: { message?: string };
    };
    return data.error?.message ?? text;
  } catch {
    return text;
  }
};

const authorizedFetch = async (
  url: string,
  init: RequestInit = {},
  retried = false
): Promise<Response> => {
  const accessToken = await googleDriveAuth.getAccessToken({
    forceRefresh: retried,
  });
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401 && !retried) {
    await response.body?.cancel().catch(() => {});
    return authorizedFetch(url, init, true);
  }
  return response;
};

const requestJson = async <T>(
  pathOrUrl: string,
  init: RequestInit = {}
): Promise<T> => {
  const url = pathOrUrl.startsWith("http")
    ? pathOrUrl
    : `${DRIVE_API}${pathOrUrl}`;
  const response = await authorizedFetch(url, init);
  if (!response.ok) {
    const message = await parseErrorMessage(response);
    logger.error("Google Drive request failed", {
      url,
      status: response.status,
      message,
    });
    throw new Error(`google_drive_request_failed: ${message}`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
};

const requestNoContent = async (pathOrUrl: string, init: RequestInit = {}) => {
  const url = pathOrUrl.startsWith("http")
    ? pathOrUrl
    : `${DRIVE_API}${pathOrUrl}`;
  const response = await authorizedFetch(url, init);
  if (!response.ok && response.status !== 404) {
    const message = await parseErrorMessage(response);
    throw new Error(`google_drive_request_failed: ${message}`);
  }
};

const folderCache = new Map<string, string>();
const folderPromises = new Map<string, Promise<string>>();

const findChildByName = async (parentId: string, name: string) => {
  const query = [
    `'${escapeQueryValue(parentId)}' in parents`,
    `name = '${escapeQueryValue(name)}'`,
    "trashed = false",
  ].join(" and ");
  const params = new URLSearchParams({
    q: query,
    spaces: "appDataFolder",
    fields: LIST_FIELDS,
    pageSize: "10",
  });
  const result = await requestJson<DriveFileList>(
    `/files?${params.toString()}`
  );
  return result.files?.[0] ?? null;
};

export const findFolder = async (
  name: string,
  parentId: string = APP_DATA_FOLDER
) => {
  const folder = await findChildByName(parentId, name);
  return folder;
};

export const getOrCreateFolder = async (
  name: string,
  parentId: string = APP_DATA_FOLDER
) => {
  const cacheKey = `${parentId}/${name}`;
  const cached = folderCache.get(cacheKey);
  if (cached) return cached;

  const inFlight = folderPromises.get(cacheKey);
  if (inFlight) return inFlight;

  const promise = (async () => {
    const existing = await findChildByName(parentId, name);
    if (existing) {
      folderCache.set(cacheKey, existing.id);
      return existing.id;
    }

    const created = await requestJson<DriveFile>("/files?fields=id,name", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Upload-Content-Type": "application/json",
      },
      body: JSON.stringify({
        name,
        mimeType: "application/vnd.google-apps.folder",
        parents: [parentId],
      }),
    });
    folderCache.set(cacheKey, created.id);
    return created.id;
  })().finally(() => {
    folderPromises.delete(cacheKey);
  });

  folderPromises.set(cacheKey, promise);
  return promise;
};

export const listFilesInFolder = async (folderId: string) => {
  const files: DriveFile[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q: `'${escapeQueryValue(folderId)}' in parents and trashed = false`,
      spaces: "appDataFolder",
      fields: LIST_FIELDS,
      pageSize: "1000",
      ...(pageToken ? { pageToken } : {}),
    });
    const page = await requestJson<DriveFileList>(
      `/files?${params.toString()}`
    );
    files.push(...(page.files ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);

  return files;
};

export const getFile = (fileId: string) =>
  requestJson<DriveFile>(
    `/files/${encodeURIComponent(fileId)}?fields=${FILE_FIELDS}`
  );

export const findFileById = getFile;

export const getChildFile = async (parentId: string, name: string) => {
  const file = await findChildByName(parentId, name);
  return file;
};

const buildMultipartBody = (metadata: unknown, content: Buffer) => {
  const boundary = `odysseus-${Math.random().toString(36).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    "utf8"
  );
  const tail = Buffer.from(`\r\n--${boundary}--`, "utf8");
  return {
    boundary,
    body: Buffer.concat([head, content, tail]),
  };
};

export const createJsonFile = async (
  name: string,
  parentId: string,
  data: unknown,
  appProperties?: Record<string, string>
) => {
  const { boundary, body } = buildMultipartBody(
    {
      name,
      parents: [parentId],
      appProperties,
    },
    Buffer.from(JSON.stringify(data), "utf8")
  );

  return requestJson<DriveFile>(
    `${UPLOAD_API}?uploadType=multipart&fields=${FILE_FIELDS}`,
    {
      method: "POST",
      headers: {
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
};

export const updateJsonFile = async (
  fileId: string,
  data: unknown,
  appProperties?: Record<string, string>
) => {
  const response = await authorizedFetch(
    `${UPLOAD_API}/${encodeURIComponent(fileId)}?uploadType=media&fields=${FILE_FIELDS}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify(data),
    }
  );
  if (!response.ok) {
    throw new Error(
      `google_drive_request_failed: ${await parseErrorMessage(response)}`
    );
  }
  if (appProperties) {
    await requestJson<DriveFile>(`/files/${encodeURIComponent(fileId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appProperties }),
    });
  }
  return (await response.json()) as DriveFile;
};

export const updateFileAppProperties = (
  fileId: string,
  appProperties: Record<string, string>
) =>
  requestJson<DriveFile>(`/files/${encodeURIComponent(fileId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appProperties }),
  });

export const deleteFile = async (fileId: string) => {
  await requestNoContent(`/files/${encodeURIComponent(fileId)}`, {
    method: "DELETE",
  });
};

const startResumableUpload = async (
  metadata: Record<string, unknown>,
  contentLength: number,
  contentType: string
) => {
  const accessToken = await googleDriveAuth.getAccessToken();
  const response = await fetch(
    `${UPLOAD_API}?uploadType=resumable&fields=${FILE_FIELDS}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Upload-Content-Type": contentType,
        "X-Upload-Content-Length": String(contentLength),
      },
      body: JSON.stringify(metadata),
    }
  );

  if (!response.ok) {
    throw new Error(
      `google_drive_upload_start_failed: ${await parseErrorMessage(response)}`
    );
  }

  const location = response.headers.get("location");
  if (!location) throw new Error("google_drive_upload_location_missing");
  return location;
};

const putUploadBody = (
  location: string,
  contentLength: number,
  contentType: string,
  write: (request: ClientRequest) => void
) =>
  new Promise<DriveFile>((resolve, reject) => {
    const request = https.request(
      location,
      {
        method: "PUT",
        headers: {
          "Content-Length": contentLength,
          "Content-Type": contentType,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          if (
            !response.statusCode ||
            response.statusCode < 200 ||
            response.statusCode >= 300
          ) {
            reject(
              new Error(
                `google_drive_upload_failed: ${response.statusCode} ${body}`
              )
            );
            return;
          }
          try {
            resolve(JSON.parse(body) as DriveFile);
          } catch {
            reject(new Error("google_drive_upload_response_invalid"));
          }
        });
      }
    );
    request.on("error", reject);
    write(request);
  });

export const uploadFileFromPath = async (
  name: string,
  parentId: string,
  filePath: string,
  appProperties?: Record<string, string>
) => {
  const stat = await fs.promises.stat(filePath);
  const location = await startResumableUpload(
    {
      name,
      parents: [parentId],
      appProperties,
    },
    stat.size,
    "application/octet-stream"
  );

  return putUploadBody(
    location,
    stat.size,
    "application/octet-stream",
    (request) => {
      const stream = fs.createReadStream(filePath);
      stream.on("error", (error) => request.destroy(error));
      stream.pipe(request);
    }
  );
};

export const uploadBuffer = async (
  name: string,
  parentId: string,
  buffer: Buffer,
  appProperties?: Record<string, string>
) => {
  const location = await startResumableUpload(
    {
      name,
      parents: [parentId],
      appProperties,
    },
    buffer.length,
    "application/octet-stream"
  );

  return putUploadBody(
    location,
    buffer.length,
    "application/octet-stream",
    (request) => {
      request.end(buffer);
    }
  );
};

export const downloadFileBuffer = async (fileId: string) => {
  const response = await authorizedFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`
  );
  if (!response.ok) {
    throw new Error(
      `google_drive_download_failed: ${await parseErrorMessage(response)}`
    );
  }
  return Buffer.from(await response.arrayBuffer());
};

/**
 * Google Drive download URLs are fetched without an embedded access token.
 * The caller passes the OAuth access token separately so the native restore
 * downloader can send it as an `Authorization: Bearer` header (query-param
 * auth is rejected with 403 by the Drive `alt=media` endpoint).
 */
export const getDownloadUrl = async (fileId: string) => {
  return `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`;
};

export const getAppDataFolder = () => APP_DATA_FOLDER;

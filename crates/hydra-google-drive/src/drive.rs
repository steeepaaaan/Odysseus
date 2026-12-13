//! Google Drive API v3 client, scoped to the app's hidden application-data
//! folder (`drive.appdata`). All file operations target `spaces=appData`, so
//! the app can only see files it created.

use serde::{Deserialize, Serialize};
use std::time::Duration;

/// Google Drive API v3 base URL.
const DRIVE_API: &str = "https://www.googleapis.com/drive/v3";

/// A file in the app's Drive appData folder.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub mime_type: String,
    #[serde(default)]
    pub size: Option<i64>,
    #[serde(default)]
    pub created_time: Option<String>,
    #[serde(default)]
    pub modified_time: Option<String>,
    #[serde(default)]
    pub md5_checksum: Option<String>,
    #[serde(default)]
    pub sha256_checksum: Option<String>,
}

/// Errors from the Drive API client.
#[derive(Debug, thiserror::Error)]
pub enum DriveError {
    #[error("network: {0}")]
    Network(String),
    #[error("drive: {0}")]
    Drive(String),
    #[error("not found")]
    NotFound,
    #[error("invalid response: {0}")]
    InvalidResponse(String),
}

/// A Google Drive API v3 client authenticated with a bearer access token.
pub struct DriveClient {
    http: reqwest::Client,
    access_token: String,
    base_url: String,
}

impl DriveClient {
    /// Create a client with the given access token.
    pub fn new(access_token: impl Into<String>) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(30))
                .build()
                .expect("drive client"),
            access_token: access_token.into(),
            base_url: DRIVE_API.to_string(),
        }
    }

    /// List files in the appData folder, newest first.
    pub async fn list_files(&self) -> Result<Vec<DriveFile>, DriveError> {
        let url = format!("{}/files", self.base_url);
        let resp = self
            .http
            .get(&url)
            .bearer_auth(&self.access_token)
            .query(&[
                ("spaces", "appData"),
                ("fields", "files(id,name,mimeType,size,createdTime,modifiedTime,md5Checksum,sha256Checksum)"),
                ("orderBy", "createdTime desc"),
            ])
            .send()
            .await
            .map_err(|e| DriveError::Network(e.to_string()))?;

        if resp.status().is_client_error() && resp.status() == 401 {
            return Err(DriveError::Drive("unauthorized".into()));
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(DriveError::Drive(format!("{status}: {body}")));
        }

        let body: DriveFileList = resp
            .json()
            .await
            .map_err(|e| DriveError::InvalidResponse(e.to_string()))?;
        Ok(body.files.unwrap_or_default())
    }

    /// Get file metadata by ID.
    pub async fn get_file(&self, file_id: &str) -> Result<DriveFile, DriveError> {
        let url = format!("{}/files/{}", self.base_url, file_id);
        let resp = self
            .http
            .get(&url)
            .bearer_auth(&self.access_token)
            .query(&[("fields", "id,name,mimeType,size,createdTime,modifiedTime,md5Checksum,sha256Checksum")])
            .send()
            .await
            .map_err(|e| DriveError::Network(e.to_string()))?;

        if resp.status() == 404 {
            return Err(DriveError::NotFound);
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(DriveError::Drive(format!("{status}: {body}")));
        }

        resp.json()
            .await
            .map_err(|e| DriveError::InvalidResponse(e.to_string()))
    }

    /// Download a file's content by ID.
    pub async fn download_file(&self, file_id: &str) -> Result<Vec<u8>, DriveError> {
        let url = format!("{}/files/{}", self.base_url, file_id);
        let resp = self
            .http
            .get(&url)
            .bearer_auth(&self.access_token)
            .query(&[("alt", "media")])
            .send()
            .await
            .map_err(|e| DriveError::Network(e.to_string()))?;

        if resp.status() == 404 {
            return Err(DriveError::NotFound);
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(DriveError::Drive(format!("{status}: {body}")));
        }

        resp.bytes()
            .await
            .map(|b| b.to_vec())
            .map_err(|e| DriveError::Network(e.to_string()))
    }

    /// Upload (create) a file in the appData folder.
    pub async fn upload_file(
        &self,
        name: &str,
        content: &[u8],
        mime_type: &str,
    ) -> Result<DriveFile, DriveError> {
        let url = format!("{}/files/upload", self.base_url);
        let form = reqwest::multipart::Form::new()
            .text(
                "metadata",
                serde_json::to_string(&serde_json::json!({
                    "name": name,
                    "mimeType": mime_type,
                    "parents": ["appDataFolder"]
                }))
                .map_err(|e| DriveError::InvalidResponse(e.to_string()))?,
            )
            .part(
                "file",
                reqwest::multipart::Part::bytes(content.to_vec()).mime_str(mime_type)
                    .map_err(|e| DriveError::InvalidResponse(e.to_string()))?,
            );

        let resp = self
            .http
            .post(&url)
            .bearer_auth(&self.access_token)
            .multipart(form)
            .send()
            .await
            .map_err(|e| DriveError::Network(e.to_string()))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(DriveError::Drive(format!("{status}: {body}")));
        }

        resp.json()
            .await
            .map_err(|e| DriveError::InvalidResponse(e.to_string()))
    }

    /// Update an existing file's content.
    pub async fn update_file(
        &self,
        file_id: &str,
        content: &[u8],
        mime_type: &str,
    ) -> Result<DriveFile, DriveError> {
        let url = format!("{}/files/{}", self.base_url, file_id);
        let form = reqwest::multipart::Form::new()
            .text(
                "metadata",
                serde_json::to_string(&serde_json::json!({
                    "mimeType": mime_type,
                }))
                .map_err(|e| DriveError::InvalidResponse(e.to_string()))?,
            )
            .part(
                "file",
                reqwest::multipart::Part::bytes(content.to_vec()).mime_str(mime_type)
                    .map_err(|e| DriveError::InvalidResponse(e.to_string()))?,
            );

        let resp = self
            .http
            .patch(&url)
            .bearer_auth(&self.access_token)
            .query(&[("fields", "id,name,mimeType,size,modifiedTime")])
            .multipart(form)
            .send()
            .await
            .map_err(|e| DriveError::Network(e.to_string()))?;

        if resp.status() == 404 {
            return Err(DriveError::NotFound);
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(DriveError::Drive(format!("{status}: {body}")));
        }

        resp.json()
            .await
            .map_err(|e| DriveError::InvalidResponse(e.to_string()))
    }

    /// Delete a file by ID.
    pub async fn delete_file(&self, file_id: &str) -> Result<(), DriveError> {
        let url = format!("{}/files/{}", self.base_url, file_id);
        let resp = self
            .http
            .delete(&url)
            .bearer_auth(&self.access_token)
            .send()
            .await
            .map_err(|e| DriveError::Network(e.to_string()))?;

        if resp.status() == 404 {
            return Err(DriveError::NotFound);
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(DriveError::Drive(format!("{status}: {body}")));
        }

        Ok(())
    }

    /// Check whether the access token can reach Drive (lightweight call).
    pub async fn test_connection(&self) -> Result<(), DriveError> {
        let _ = self.list_files().await?;
        Ok(())
    }
}

#[derive(Deserialize)]
struct DriveFileList {
    #[serde(default)]
    files: Option<Vec<DriveFile>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drive_file_serializes() {
        let file = DriveFile {
            id: "file123".into(),
            name: "save.json".into(),
            mime_type: "application/json".into(),
            size: Some(1024),
            created_time: Some("2026-01-01T00:00:00Z".into()),
            modified_time: Some("2026-01-02T00:00:00Z".into()),
            md5_checksum: Some("abc".into()),
            sha256_checksum: None,
        };
        let json = serde_json::to_string(&file).unwrap();
        let back: DriveFile = serde_json::from_str(&json).unwrap();
        assert_eq!(back.id, file.id);
        assert_eq!(back.name, file.name);
        assert_eq!(back.size, Some(1024));
    }
}

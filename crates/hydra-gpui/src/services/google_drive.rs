//! Google Drive cloud backend for the Odysseus fork.
//!
//! Wires `hydra-google-drive` into the app: OAuth device flow, token storage,
//! and Drive API v3 calls scoped to the app's hidden appData folder. The user
//! selects Google Drive as the cloud backend instead of Hydra Cloud.

use std::sync::Arc;
use std::time::Duration;

use hydra_google_drive::drive::{DriveClient, DriveFile};
use hydra_google_drive::oauth::{DeviceFlow, OAuthError};
use hydra_google_drive::token::{Auth, DriveTokens, RefreshError, TokenStore};
use hydra_db::Db;
use tokio::runtime::Runtime;

use crate::components::toast;
use crate::ui_thread;

/// Database keys for the Google Drive backend state.
const GOOGLE_DRIVE_CONNECTED: &str = "googleDriveConnected";
const GOOGLE_DRIVE_ACCESS_TOKEN: &str = "googleDriveAccessToken";
const GOOGLE_DRIVE_REFRESH_TOKEN: &str = "googleDriveRefreshToken";
const GOOGLE_DRIVE_TOKEN_EXPIRY: &str = "googleDriveTokenExpiry";
const GOOGLE_DRIVE_BACKEND: &str = "googleDriveBackend";
const GOOGLE_DRIVE_CLIENT_ID: &str = "googleDriveClientId";
const GOOGLE_DRIVE_CLIENT_SECRET: &str = "googleDriveClientSecret";

/// Singleton service state.
struct Service {
    db: Arc<Db>,
    client_id: String,
    client_secret: String,
    runtime: Runtime,
}

static SERVICE: std::sync::OnceLock<Service> = std::sync::OnceLock::new();

fn service() -> &'static Service {
    SERVICE.get().expect("google_drive::init")
}

/// Initialize the Google Drive service (call once at app startup).
pub fn init(db: Arc<Db>, client_id: String, client_secret: String) {
    let _ = SERVICE.set(Service {
        db,
        client_id,
        client_secret,
        runtime: tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("google-drive")
            .enable_all()
            .build()
            .expect("google drive runtime"),
    });
}

/// Whether Google Drive is the selected cloud backend (`"drive"`), else Hydra Cloud.
pub fn backend() -> String {
    service()
        .db
        .get::<String>(GOOGLE_DRIVE_BACKEND)
        .unwrap_or_else(|| "hydra".to_string())
}

/// Select the cloud backend: `"drive"` or `"hydra"`.
pub fn set_backend(backend: &str) {
    let value = backend.to_string();
    let _ = service().db.put(GOOGLE_DRIVE_BACKEND, &value);
}

/// Whether a Drive connection exists (tokens stored).
pub fn is_connected() -> bool {
    service().db.get::<String>(GOOGLE_DRIVE_ACCESS_TOKEN).is_some()
}

/// Returns the access token, refreshing it if needed.
pub fn access_token() -> Option<String> {
    let auth = Auth::new(
        TokenStore::new(service().db.clone()),
        service().client_id.clone(),
        service().client_secret.clone(),
    );
    service()
        .runtime
        .block_on(auth.valid_access_token())
}

/// Auth object (tokens + client credentials) for callers that need it directly.
pub fn auth() -> Auth {
    Auth::new(
        TokenStore::new(service().db.clone()),
        service().client_id.clone(),
        service().client_secret.clone(),
    )
}

/// Start the OAuth device flow. Returns the user code and verification URL.
pub fn start_device_flow() -> Result<(String, String), OAuthError> {
    let auth = auth();
    let client_id = auth.client_id().to_string();
    service()
        .runtime
        .block_on(async move {
            let mut flow = DeviceFlow::start(&client_id).await?;
            // Poll until the user approves (up to the device code lifetime).
            let interval = flow.interval();
            let deadline = std::time::Instant::now()
                + std::time::Duration::from_secs(flow.expires_in());
            loop {
                match flow.poll().await {
                    Ok(Some(tokens)) => {
                        // Save tokens and mark connected.
                        TokenStore::new(service().db.clone()).save(&DriveTokens {
                            access_token: tokens.access_token.clone(),
                            refresh_token: tokens.refresh_token.clone(),
                            expires_at: (chrono::Utc::now()
                                + chrono::Duration::seconds(tokens.expires_in as i64))
                            .to_rfc3339(),
                        });
                        let _ = service().db.put(GOOGLE_DRIVE_CONNECTED, &true);
                        return Ok((flow.user_code().to_string(), flow.verification_url().to_string()));
                    }
                    Ok(None) => {
                        if std::time::Instant::now() > deadline {
                            return Err(OAuthError::Expired);
                        }
                        tokio::time::sleep(Duration::from_secs(interval)).await;
                    }
                    Err(e) => return Err(e),
                }
            }
        })
}

/// Sign out of Drive: clear tokens and the connected flag.
pub fn disconnect() {
    TokenStore::new(service().db.clone()).clear();
    let _ = service().db.delete(GOOGLE_DRIVE_CONNECTED);
}

/// List files in the Drive appData folder.
pub fn list_files() -> Result<Vec<DriveFile>, DriveError> {
    let token = access_token().ok_or(DriveError::NotConnected)?;
    let client = DriveClient::new(token);
    service()
        .runtime
        .block_on(client.list_files())
        .map_err(Into::into)
}

/// Download a file's content by ID.
pub fn download_file(file_id: &str) -> Result<Vec<u8>, DriveError> {
    let token = access_token().ok_or(DriveError::NotConnected)?;
    let client = DriveClient::new(token);
    service().runtime.block_on(client.download_file(file_id)).map_err(Into::into)
}

/// Upload (create) a file in the Drive appData folder.
pub fn upload_file(
    name: &str,
    content: &[u8],
    mime_type: &str,
) -> Result<DriveFile, DriveError> {
    let token = access_token().ok_or(DriveError::NotConnected)?;
    let client = DriveClient::new(token);
    service()
        .runtime
        .block_on(client.upload_file(name, content, mime_type))
        .map_err(Into::into)
}

/// Update an existing file's content.
pub fn update_file(
    file_id: &str,
    content: &[u8],
    mime_type: &str,
) -> Result<DriveFile, DriveError> {
    let token = access_token().ok_or(DriveError::NotConnected)?;
    let client = DriveClient::new(token);
    service()
        .runtime
        .block_on(client.update_file(file_id, content, mime_type))
        .map_err(Into::into)
}

/// Delete a file by ID.
pub fn delete_file(file_id: &str) -> Result<(), DriveError> {
    let token = access_token().ok_or(DriveError::NotConnected)?;
    let client = DriveClient::new(token);
    service().runtime.block_on(client.delete_file(file_id)).map_err(Into::into)
}

/// Test the Drive connection (lists files).
pub fn test_connection() -> Result<(), DriveError> {
    let token = access_token().ok_or(DriveError::NotConnected)?;
    let client = DriveClient::new(token);
    service().runtime.block_on(client.test_connection()).map_err(Into::into)
}

/// Bridge to the UI: show a toast on Drive connect/disconnect events.
pub fn on_connect(cx: &mut gpui::App) {
    ui_thread::invoke(|cx| {
        toast::success("Connected to Google Drive", cx);
    });
}

pub fn on_disconnect(cx: &mut gpui::App) {
    ui_thread::invoke(|cx| {
        toast::error("Disconnected from Google Drive", cx);
    });
}

/// Errors from Drive operations.
#[derive(Debug, thiserror::Error)]
pub enum DriveError {
    #[error("not connected to Google Drive")]
    NotConnected,
    #[error("network: {0}")]
    Network(String),
    #[error("drive: {0}")]
    Drive(String),
    #[error("not found")]
    NotFound,
    #[error("invalid response: {0}")]
    InvalidResponse(String),
}

impl From<OAuthError> for DriveError {
    fn from(e: OAuthError) -> Self {
        match e {
            OAuthError::Network(s) => DriveError::Network(s),
            OAuthError::Google(s) => DriveError::Drive(s),
            OAuthError::UserDeclined => DriveError::Drive("user declined".into()),
            OAuthError::Expired => DriveError::Drive("device code expired".into()),
            OAuthError::InvalidResponse(s) => DriveError::InvalidResponse(s),
        }
    }
}

impl From<RefreshError> for DriveError {
    fn from(e: RefreshError) -> Self {
        match e {
            RefreshError::NoTokens => DriveError::NotConnected,
            RefreshError::Network(s) => DriveError::Network(s),
            RefreshError::Google(s) => DriveError::Drive(s),
            RefreshError::InvalidResponse(s) => DriveError::InvalidResponse(s),
        }
    }
}

impl From<reqwest::Error> for DriveError {
    fn from(e: reqwest::Error) -> Self {
        DriveError::Network(e.to_string())
    }
}

//! Persistence for Google Drive OAuth tokens in Hydra's LevelDB.
//!
//! Access token, refresh token and expiry are stored under the
//! `googleDrive*` keys and refreshed automatically when they expire.

use hydra_db::Db;
use std::sync::Arc;

/// Database keys for the Google Drive backend.
pub const GOOGLE_DRIVE_BACKEND: &str = "googleDriveBackend";
pub const GOOGLE_DRIVE_ACCESS_TOKEN: &str = "googleDriveAccessToken";
pub const GOOGLE_DRIVE_REFRESH_TOKEN: &str = "googleDriveRefreshToken";
pub const GOOGLE_DRIVE_TOKEN_EXPIRY: &str = "googleDriveTokenExpiry";

/// Stored OAuth tokens plus expiry (RFC 3339 string).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DriveTokens {
    pub access_token: String,
    pub refresh_token: String,
    /// When the access token expires, as an RFC 3339 string.
    pub expires_at: String,
}

/// Errors refreshing an access token.
#[derive(Debug, thiserror::Error)]
pub enum RefreshError {
    #[error("no Drive tokens stored")]
    NoTokens,
    #[error("network: {0}")]
    Network(String),
    #[error("google: {0}")]
    Google(String),
    #[error("invalid response: {0}")]
    InvalidResponse(String),
}

/// Reads/writes Drive tokens in Hydra's database.
pub struct TokenStore {
    db: Arc<Db>,
}

impl TokenStore {
    pub fn new(db: Arc<Db>) -> Self {
        Self { db }
    }

    /// Returns the stored tokens, or `None` if none have been saved.
    pub fn load(&self) -> Option<DriveTokens> {
        let access: Option<String> = self.db.get(GOOGLE_DRIVE_ACCESS_TOKEN);
        let refresh: Option<String> = self.db.get(GOOGLE_DRIVE_REFRESH_TOKEN);
        let expiry: Option<String> = self.db.get(GOOGLE_DRIVE_TOKEN_EXPIRY);

        match (access, refresh, expiry) {
            (Some(a), Some(r), Some(_e)) => Some(DriveTokens {
                access_token: a,
                refresh_token: r,
                expires_at: _e,
            }),
            _ => None,
        }
    }

    /// Persist tokens (for example after a successful OAuth grant or refresh).
    pub fn save(&self, tokens: &DriveTokens) {
        let _ = self.db.put(GOOGLE_DRIVE_ACCESS_TOKEN, &tokens.access_token);
        let _ = self.db.put(GOOGLE_DRIVE_REFRESH_TOKEN, &tokens.refresh_token);
        let _ = self.db.put(GOOGLE_DRIVE_TOKEN_EXPIRY, &tokens.expires_at);
    }

    /// Clear stored tokens (sign out of Drive).
    pub fn clear(&self) {
        let _ = self.db.delete(GOOGLE_DRIVE_ACCESS_TOKEN);
        let _ = self.db.delete(GOOGLE_DRIVE_REFRESH_TOKEN);
        let _ = self.db.delete(GOOGLE_DRIVE_TOKEN_EXPIRY);
    }

    /// Whether Drive is the selected cloud backend (`"drive"`), else Hydra Cloud.
    pub fn backend(&self) -> String {
        self.db
            .get::<String>(GOOGLE_DRIVE_BACKEND)
            .unwrap_or_else(|| "hydra".to_string())
    }

    /// Select the cloud backend: `"drive"` or `"hydra"`.
    pub fn set_backend(&self, backend: &str) {
        let value = backend.to_string();
        let _ = self.db.put(GOOGLE_DRIVE_BACKEND, &value);
    }
}

/// Convenience wrapper: `TokenStore` plus an automatic access-token refresh.
pub struct Auth {
    store: TokenStore,
    client_id: String,
    client_secret: String,
}

impl Auth {
    pub fn new(store: TokenStore, client_id: String, client_secret: String) -> Self {
        Self {
            store,
            client_id,
            client_secret,
        }
    }

    /// Returns a valid access token if it hasn't expired. Returns `None` when
    /// no tokens are stored or the access token has expired; callers should
    /// then call [`Auth::refresh_access_token`].
    pub fn access_token(&self) -> Option<String> {
        let tokens = self.store.load()?;
        let expires_at = chrono::DateTime::parse_from_rfc3339(&tokens.expires_at)
            .ok()?
            .with_timezone::<chrono::Utc>(&chrono::Utc);
        if expires_at > chrono::Utc::now() {
            return Some(tokens.access_token.clone());
        }
        None
    }

    /// Refresh the access token using the stored refresh token. Saves the new
    /// tokens and returns the new access token.
    pub async fn refresh_access_token(&self) -> Result<String, RefreshError> {
        let tokens = self.store.load().ok_or(RefreshError::NoTokens)?;
        let client = reqwest::Client::new();
        let params = [
            ("client_id", self.client_id.as_str()),
            ("client_secret", self.client_secret.as_str()),
            ("refresh_token", tokens.refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ];
        let resp: serde_json::Value = client
            .post("https://oauth2.googleapis.com/token")
            .form(&params)
            .send()
            .await
            .map_err(|e| RefreshError::Network(e.to_string()))?
            .error_for_status()
            .map_err(|e| RefreshError::Google(e.to_string()))?
            .json()
            .await
            .map_err(|e| RefreshError::InvalidResponse(e.to_string()))?;

        let access_token = resp["access_token"]
            .as_str()
            .ok_or(RefreshError::InvalidResponse("missing access_token".into()))?
            .to_string();
        let expires_in = resp["expires_in"].as_u64().unwrap_or(3600);
        let expires_at = (chrono::Utc::now()
            + chrono::Duration::seconds(expires_in as i64))
        .to_rfc3339();

        // Refresh token rotation: Google may issue a new refresh token.
        let refresh_token = resp["refresh_token"]
            .as_str()
            .unwrap_or(&tokens.refresh_token)
            .to_string();

        let new_tokens = DriveTokens {
            access_token,
            refresh_token,
            expires_at,
        };
        self.store.save(&new_tokens);
        Ok(new_tokens.access_token)
    }

    /// Returns a valid access token, refreshing automatically if expired.
    pub async fn valid_access_token(&self) -> Option<String> {
        if let Some(token) = self.access_token() {
            return Some(token);
        }
        self.refresh_access_token().await.ok()
    }

    pub fn store(&self) -> &TokenStore {
        &self.store
    }

    pub fn client_id(&self) -> &str {
        &self.client_id
    }
}

impl Clone for Auth {
    fn clone(&self) -> Self {
        Self {
            store: TokenStore::new(self.store.db.clone()),
            client_id: self.client_id.clone(),
            client_secret: self.client_secret.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_round_trip_json() {
        let tokens = DriveTokens {
            access_token: "ya29.access".into(),
            refresh_token: "1//refresh".into(),
            expires_at: "2026-12-31T23:59:59+00:00".into(),
        };
        let json = serde_json::to_string(&tokens).unwrap();
        let back: DriveTokens = serde_json::from_str(&json).unwrap();
        assert_eq!(back.access_token, tokens.access_token);
        assert_eq!(back.refresh_token, tokens.refresh_token);
    }
}

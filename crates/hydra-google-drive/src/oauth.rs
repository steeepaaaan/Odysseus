//! Google OAuth 2.0 device authorization grant (RFC 8628).
//!
//! The user is shown a code and a URL; they approve on another device, and
//! this module polls the token endpoint until the grant completes. No webview
//! or loopback server is needed, so it works identically on Windows, macOS
//! and Linux.

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use url::Url;

/// Google's OAuth 2.0 endpoints.
const DEVICE_CODE_URL: &str = "https://oauth2.googleapis.com/device/code";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";

/// The non-sensitive Drive scope: the app only sees files it created in its
/// own hidden application-data folder.
const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";

/// Errors from the OAuth device flow.
#[derive(Debug, thiserror::Error)]
pub enum OAuthError {
    #[error("network: {0}")]
    Network(String),
    #[error("google: {0}")]
    Google(String),
    #[error("user declined or never approved the device code")]
    UserDeclined,
    #[error("device code expired")]
    Expired,
    #[error("invalid response: {0}")]
    InvalidResponse(String),
}

/// The response to the device-code request.
#[derive(Deserialize)]
struct DeviceCodeResponse {
    device_code: String,
    user_code: String,
    verification_url: String,
    #[allow(dead_code)]
    verification_url_complete: Option<String>,
    expires_in: u64,
    interval: u64,
}

/// The token response from Google.
#[derive(Deserialize, Serialize, Debug, Clone)]
pub struct TokenResponse {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: u64,
    #[serde(default)]
    pub token_type: String,
}

/// The in-progress device authorization grant.
pub struct DeviceFlow {
    client_id: String,
    device_code: String,
    user_code: String,
    verification_url: String,
    interval: u64,
    started_at: Instant,
    expires_in: u64,
}

impl DeviceFlow {
    /// Start a device authorization grant for the Drive appdata scope.
    pub async fn start(client_id: &str) -> Result<Self, OAuthError> {
        let client = reqwest::Client::new();
        let params = [
            ("client_id", client_id),
            ("scope", DRIVE_SCOPE),
        ];
        let resp: DeviceCodeResponse = client
            .post(DEVICE_CODE_URL)
            .form(&params)
            .send()
            .await
            .map_err(|e| OAuthError::Network(e.to_string()))?
            .error_for_status()
            .map_err(|e| OAuthError::Google(e.to_string()))?
            .json()
            .await
            .map_err(|e| OAuthError::InvalidResponse(e.to_string()))?;

        Ok(Self {
            client_id: client_id.to_string(),
            device_code: resp.device_code,
            user_code: resp.user_code,
            verification_url: resp.verification_url,
            interval: resp.interval.max(5),
            started_at: Instant::now(),
            expires_in: resp.expires_in,
        })
    }

    /// The code the user enters at the verification URL.
    pub fn user_code(&self) -> &str {
        &self.user_code
    }

    /// The URL the user visits to approve the grant.
    pub fn verification_url(&self) -> &str {
        &self.verification_url
    }

    /// The URL with the user code pre-filled (if Google provided one).
    pub fn verification_url_complete(&self) -> Option<String> {
        Url::parse(&self.verification_url)
            .ok()
            .and_then(|mut url| {
                url.query_pairs_mut()
                    .append_pair("user", &self.user_code);
                Some(url.to_string())
            })
    }

    /// How long the device code is valid.
    pub fn expires_in(&self) -> u64 {
        self.expires_in
    }

    /// Poll the token endpoint. Returns `Ok(Some(tokens))` when the user has
    /// approved, `Ok(None)` while waiting, or an error on failure/expiry.
    pub async fn poll(&mut self) -> Result<Option<TokenResponse>, OAuthError> {
        if self.started_at.elapsed() > Duration::from_secs(self.expires_in) {
            return Err(OAuthError::Expired);
        }

        let client = reqwest::Client::new();
        let params = [
            ("client_id", self.client_id.as_str()),
            ("device_code", self.device_code.as_str()),
            (
                "grant_type",
                "urn:ietf:params:oauth:grant-type:device_code",
            ),
        ];

        let result = client
            .post(TOKEN_URL)
            .form(&params)
            .send()
            .await;

        let resp = match result {
            Ok(r) => r,
            Err(e) => return Err(OAuthError::Network(e.to_string())),
        };

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            // `authorization_pending` means the user hasn't approved yet: keep polling.
            if body.contains("authorization_pending") {
                return Ok(None);
            }
            if body.contains("slow_down") {
                // Google asks us to poll more slowly: lengthen the interval.
                self.interval += 5;
                return Ok(None);
            }
            if body.contains("access_denied") || body.contains("expired_token") {
                return Err(OAuthError::UserDeclined);
            }
            return Err(OAuthError::Google(format!("{status}: {body}")));
        }

        let tokens: TokenResponse = resp
            .json()
            .await
            .map_err(|e| OAuthError::InvalidResponse(e.to_string()))?;
        Ok(Some(tokens))
    }

    /// The recommended delay (in seconds) between polls.
    pub fn interval(&self) -> u64 {
        self.interval
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verification_url_complete_injects_user_code() {
        let flow = DeviceFlow {
            client_id: "x".into(),
            device_code: "d".into(),
            user_code: "ABCD1234".into(),
            verification_url: "https://example.com/device".into(),
            interval: 5,
            started_at: Instant::now(),
            expires_in: 900,
        };
        let complete = flow.verification_url_complete().unwrap();
        assert!(complete.contains("user=ABCD1234"));
    }
}

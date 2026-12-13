//! Google Drive backend for the Odysseus Hydra fork.
//!
//! Provides OAuth 2.0 (device authorization grant) and Google Drive API v3
//! access to the app's hidden application-data folder (`drive.appdata` scope,
//! non-sensitive: the app can only see files it created).
//!
//! Tokens are persisted in Hydra's LevelDB under the `googleDrive*` keys and
//! refreshed automatically when they expire.

pub mod drive;
pub mod oauth;
pub mod token;

pub use drive::{DriveClient, DriveFile};
pub use oauth::{DeviceFlow, OAuthError};
pub use token::{Auth, DriveTokens, RefreshError, TokenStore};

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SecureAuthVault {
    pub api_base_url: String,
    pub access_token: String,
    pub refresh_token: String,
    pub device_id: Option<String>,
    pub device_credential: Option<String>,
    pub device_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppUsageEntry {
    pub app_name: String,
    #[serde(default)]
    pub window_title: Option<String>,
    pub seconds: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QueuedActivityBatch {
    pub batch_id: String,
    pub session_id: String,
    pub recorded_at: String,
    pub bucket_seconds: u32,
    pub keyboard_count: u32,
    pub mouse_click_count: u32,
    pub mouse_movement_count: u32,
    #[serde(default)]
    pub mouse_scroll_count: u32,
    pub active_seconds: u32,
    pub idle_seconds: u32,
    pub unclassified_seconds: u32,
    pub is_device_locked: bool,
    pub permission_lost: bool,
    #[serde(default)]
    pub battery_percent: Option<u8>,
    #[serde(default)]
    pub is_charging: Option<bool>,
    #[serde(default = "default_monitors")]
    pub monitor_count: u32,
    #[serde(default)]
    pub system_uptime_seconds: Option<u64>,
    #[serde(default)]
    pub is_display_sleeping: bool,
    #[serde(default)]
    pub is_system_suspended: bool,
    #[serde(default)]
    pub clock_drift_ms: i64,
    #[serde(default)]
    pub app_usages: Vec<AppUsageEntry>,
}

fn default_monitors() -> u32 {
    1
}

fn load_or_create_key(dir: &Path) -> Result<[u8; 32], String> {
    fs::create_dir_all(dir).map_err(|e| format!("Failed to create app data dir: {e}"))?;
    let key_path = dir.join(".vault.key");
    if key_path.exists() {
        let raw = fs::read(&key_path).map_err(|e| format!("Failed to read vault key: {e}"))?;
        if raw.len() == 32 {
            let mut key = [0u8; 32];
            key.copy_from_slice(&raw);
            return Ok(key);
        }
    }

    let mut seed = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut seed);
    let digest = Sha256::digest(seed);
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest);
    fs::write(&key_path, key).map_err(|e| format!("Failed to persist vault key: {e}"))?;
    Ok(key)
}

pub fn encrypt_json<T: Serialize>(dir: &Path, filename: &str, value: &T) -> Result<(), String> {
    let key = load_or_create_key(dir)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("Cipher error: {e}"))?;
    let plaintext = serde_json::to_vec(value).map_err(|e| format!("Serialize error: {e}"))?;

    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_ref())
        .map_err(|e| format!("Encryption error: {e}"))?;

    let mut blob = Vec::with_capacity(12 + ciphertext.len());
    blob.extend_from_slice(&nonce_bytes);
    blob.extend_from_slice(&ciphertext);

    let target: PathBuf = dir.join(filename);
    let tmp: PathBuf = dir.join(format!("{filename}.tmp"));
    fs::write(&tmp, &blob).map_err(|e| format!("Failed to write encrypted file: {e}"))?;
    fs::rename(&tmp, &target).map_err(|e| format!("Failed to commit encrypted file: {e}"))?;
    Ok(())
}

pub fn decrypt_json<T: for<'de> Deserialize<'de>>(
    dir: &Path,
    filename: &str,
) -> Result<Option<T>, String> {
    let target = dir.join(filename);
    if !target.exists() {
        return Ok(None);
    }
    let blob = fs::read(&target).map_err(|e| format!("Failed to read encrypted file: {e}"))?;
    if blob.len() < 13 {
        return Err("Corrupted encrypted storage file".to_string());
    }
    let key = load_or_create_key(dir)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("Cipher error: {e}"))?;
    let nonce = Nonce::from_slice(&blob[..12]);
    let plaintext = cipher
        .decrypt(nonce, &blob[12..])
        .map_err(|_| "Decryption failed — key mismatch or tampered data".to_string())?;
    let parsed = serde_json::from_slice::<T>(&plaintext)
        .map_err(|e| format!("Deserialize error: {e}"))?;
    Ok(Some(parsed))
}

pub fn enqueue_batch(dir: &Path, batch: QueuedActivityBatch) -> Result<usize, String> {
    let mut queue: Vec<QueuedActivityBatch> =
        decrypt_json(dir, "offline_queue.enc")?.unwrap_or_default();
    if !queue.iter().any(|b| b.batch_id == batch.batch_id) {
        queue.push(batch);
        encrypt_json(dir, "offline_queue.enc", &queue)?;
    }
    Ok(queue.len())
}

pub fn list_batches(dir: &Path) -> Result<Vec<QueuedActivityBatch>, String> {
    Ok(decrypt_json(dir, "offline_queue.enc")?.unwrap_or_default())
}

pub fn acknowledge_batches(dir: &Path, batch_ids: &[String]) -> Result<usize, String> {
    let mut queue: Vec<QueuedActivityBatch> =
        decrypt_json(dir, "offline_queue.enc")?.unwrap_or_default();
    queue.retain(|b| !batch_ids.contains(&b.batch_id));
    encrypt_json(dir, "offline_queue.enc", &queue)?;
    Ok(queue.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypts_and_deduplicates_offline_batches() {
        let dir = std::env::temp_dir().join(format!(
            "tekzow_crypto_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));

        let batch = QueuedActivityBatch {
            batch_id: "11111111-1111-4111-8111-111111111111".into(),
            session_id: "22222222-2222-4222-8222-222222222222".into(),
            recorded_at: "2026-12-16T10:00:00.000Z".into(),
            bucket_seconds: 60,
            keyboard_count: 120,
            mouse_click_count: 30,
            mouse_movement_count: 450,
            active_seconds: 60,
            idle_seconds: 0,
            unclassified_seconds: 0,
            is_device_locked: false,
            permission_lost: false,
        };

        assert_eq!(enqueue_batch(&dir, batch.clone()).unwrap(), 1);
        // Duplicate batch_id must not duplicate offline queue entry
        assert_eq!(enqueue_batch(&dir, batch.clone()).unwrap(), 1);

        let raw_bytes = fs::read(dir.join("offline_queue.enc")).unwrap();
        let raw_text = String::from_utf8_lossy(&raw_bytes);
        assert!(!raw_text.contains("11111111-1111-4111-8111-111111111111"));

        let loaded = list_batches(&dir).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0], batch);

        let remaining =
            acknowledge_batches(&dir, &["11111111-1111-4111-8111-111111111111".into()]).unwrap();
        assert_eq!(remaining, 0);

        let _ = fs::remove_dir_all(&dir);
    }
}

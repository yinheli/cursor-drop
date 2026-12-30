use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use rcgen::{CertificateParams, DnType, ExtendedKeyUsagePurpose, IsCa, KeyPair, KeyUsagePurpose};
use rustls::ServerConfig;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use time::{Duration as TimeDuration, OffsetDateTime};

use super::NetInterface;
use super::config::{self, write_bytes_atomic_private};

const TLS_DIR: &str = "tls";
const CERT_FILE: &str = "cert.pem";
const KEY_FILE: &str = "key.pem";
const META_FILE: &str = "identity.json";
const META_VERSION: u32 = 1;
const CERT_VALID_DAYS: i64 = 825;
const CERT_RENEW_BEFORE_DAYS: i64 = 30;
const CERT_CLOCK_SKEW_DAYS: i64 = 1;

pub(crate) struct TlsIdentity {
    pub(crate) config: Arc<ServerConfig>,
    pub(crate) fingerprint: String,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct TlsMetadata {
    version: u32,
    sans: Vec<String>,
    not_before_ms: u64,
    not_after_ms: u64,
    fingerprint: String,
}

fn invalid_data(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| u64::try_from(duration.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn epoch_ms(time: OffsetDateTime) -> u64 {
    let secs = u64::try_from(time.unix_timestamp()).unwrap_or(0);
    secs.saturating_mul(1000)
}

fn format_fingerprint(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|byte| format!("{byte:02X}"))
        .collect::<Vec<_>>()
        .join(":")
}

fn cert_fingerprint(der: &[u8]) -> String {
    let digest = Sha256::digest(der);
    format_fingerprint(&digest)
}

pub(crate) fn required_sans(interfaces: &[NetInterface]) -> Vec<String> {
    let mut sans = BTreeSet::new();
    sans.insert("localhost".to_string());
    sans.insert("127.0.0.1".to_string());
    for interface in interfaces {
        sans.insert(interface.ip.to_string());
    }
    sans.into_iter().collect()
}

pub(crate) fn ring_provider() -> Arc<rustls::crypto::CryptoProvider> {
    // Keep ring for the local self-signed LAN TLS server. ring has no
    // post-quantum key exchange, which this threat model does not need; revisit
    // if rustls removes ring or the TLS endpoint becomes public-facing.
    #[allow(deprecated)]
    {
        Arc::new(rustls::crypto::ring::default_provider())
    }
}

fn build_config(
    cert_der: CertificateDer<'static>,
    key_der: PrivateKeyDer<'static>,
) -> Result<Arc<ServerConfig>, String> {
    let provider = ring_provider();
    let mut config = ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|error| format!("TLS protocol configuration failed: {error}"))?
        .with_no_client_auth()
        .with_single_cert(vec![cert_der], key_der)
        .map_err(|error| format!("TLS certificate/key rejected: {error}"))?;
    config.alpn_protocols = vec![b"http/1.1".to_vec()];
    Ok(Arc::new(config))
}

fn config_from_pem(cert_pem: &str, key_pem: &str) -> Result<(Arc<ServerConfig>, String), String> {
    let cert_der = CertificateDer::from_pem_slice(cert_pem.as_bytes())
        .map_err(|error| format!("invalid TLS certificate PEM: {error}"))?;
    let key_der = PrivateKeyDer::from_pem_slice(key_pem.as_bytes())
        .map_err(|error| format!("invalid TLS key PEM: {error}"))?;
    let fingerprint = cert_fingerprint(cert_der.as_ref());
    let config = build_config(cert_der, key_der)?;
    Ok((config, fingerprint))
}

fn load_existing(tls_dir: &Path, required: &[String], now_ms: u64) -> Option<TlsIdentity> {
    let meta_bytes = fs::read(tls_dir.join(META_FILE)).ok()?;
    let meta: TlsMetadata = serde_json::from_slice(&meta_bytes).ok()?;
    if meta.version != META_VERSION {
        return None;
    }
    let cert_pem = fs::read_to_string(tls_dir.join(CERT_FILE)).ok()?;
    let key_pem = fs::read_to_string(tls_dir.join(KEY_FILE)).ok()?;
    let (config, fingerprint) = config_from_pem(&cert_pem, &key_pem).ok()?;
    if meta.fingerprint != fingerprint {
        return None;
    }
    let stored_sans: BTreeSet<&str> = meta.sans.iter().map(String::as_str).collect();
    if required
        .iter()
        .any(|san| !stored_sans.contains(san.as_str()))
    {
        return None;
    }
    let renew_at_ms = meta
        .not_after_ms
        .saturating_sub((CERT_RENEW_BEFORE_DAYS as u64).saturating_mul(24 * 60 * 60 * 1000));
    if now_ms < meta.not_before_ms || now_ms >= renew_at_ms {
        return None;
    }
    Some(TlsIdentity {
        config,
        fingerprint,
    })
}

fn write_identity_files(
    tls_dir: &Path,
    cert_pem: &str,
    key_pem: &str,
    meta: &TlsMetadata,
) -> io::Result<()> {
    fs::create_dir_all(tls_dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(tls_dir, fs::Permissions::from_mode(0o700));
    }
    write_bytes_atomic_private(&tls_dir.join(CERT_FILE), cert_pem.as_bytes())?;
    write_bytes_atomic_private(&tls_dir.join(KEY_FILE), key_pem.as_bytes())?;
    config::write_json_atomic(&tls_dir.join(META_FILE), meta)
}

fn generate(required: &[String]) -> io::Result<(String, String, TlsMetadata, Arc<ServerConfig>)> {
    let key = KeyPair::generate_for(&rcgen::PKCS_ECDSA_P256_SHA256)
        .map_err(|error| invalid_data(format!("TLS key generation failed: {error}")))?;
    let now = OffsetDateTime::now_utc();
    let not_before = now - TimeDuration::days(CERT_CLOCK_SKEW_DAYS);
    let not_after = now + TimeDuration::days(CERT_VALID_DAYS);
    let mut params = CertificateParams::new(required.to_vec())
        .map_err(|error| invalid_data(format!("TLS SAN configuration failed: {error}")))?;
    params
        .distinguished_name
        .push(DnType::CommonName, "Cursor Drop Local");
    params.not_before = not_before;
    params.not_after = not_after;
    params.is_ca = IsCa::ExplicitNoCa;
    params.key_usages = vec![KeyUsagePurpose::DigitalSignature];
    params.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
    let cert = params
        .self_signed(&key)
        .map_err(|error| invalid_data(format!("TLS certificate generation failed: {error}")))?;
    let cert_pem = cert.pem();
    let key_pem = key.serialize_pem();
    let (config, fingerprint) = config_from_pem(&cert_pem, &key_pem).map_err(invalid_data)?;
    let meta = TlsMetadata {
        version: META_VERSION,
        sans: required.to_vec(),
        not_before_ms: epoch_ms(not_before),
        not_after_ms: epoch_ms(not_after),
        fingerprint,
    };
    Ok((cert_pem, key_pem, meta, config))
}

pub(crate) fn load_or_generate(
    data_dir: &Path,
    interfaces: &[NetInterface],
) -> io::Result<TlsIdentity> {
    let required = required_sans(interfaces);
    let tls_dir = data_dir.join(TLS_DIR);
    let now_ms = now_epoch_ms();
    if let Some(identity) = load_existing(&tls_dir, &required, now_ms) {
        return Ok(identity);
    }

    let (cert_pem, key_pem, meta, config) = generate(&required)?;
    write_identity_files(&tls_dir, &cert_pem, &key_pem, &meta)?;
    tracing::info!("generated local self-signed TLS identity");
    Ok(TlsIdentity {
        config,
        fingerprint: meta.fingerprint,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::test_support::temp_dir;
    use std::net::Ipv4Addr;

    fn interface(ip: Ipv4Addr) -> NetInterface {
        NetInterface {
            id: format!("en0@{ip}"),
            name: "en0".into(),
            kind: super::super::InterfaceKind::Wifi,
            ip,
        }
    }

    #[test]
    fn generates_stable_identity_with_private_files() {
        let temp = temp_dir();
        let interfaces = vec![interface(Ipv4Addr::new(192, 168, 1, 20))];
        let first = load_or_generate(&temp.0, &interfaces).expect("generate TLS identity");
        assert_eq!(first.fingerprint.len(), 95);
        assert!(first.fingerprint.contains(':'));
        assert!(temp.0.join("tls/cert.pem").exists());
        assert!(temp.0.join("tls/key.pem").exists());
        assert!(temp.0.join("tls/identity.json").exists());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(temp.0.join("tls/key.pem"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        let second = load_or_generate(&temp.0, &interfaces).expect("reuse TLS identity");
        assert_eq!(first.fingerprint, second.fingerprint);

        let meta: TlsMetadata =
            serde_json::from_slice(&fs::read(temp.0.join("tls/identity.json")).unwrap()).unwrap();
        assert_eq!(meta.version, META_VERSION);
        assert_eq!(meta.fingerprint, first.fingerprint);
        assert!(meta.sans.contains(&"192.168.1.20".to_string()));
        assert!(meta.sans.contains(&"127.0.0.1".to_string()));
        assert!(meta.sans.contains(&"localhost".to_string()));
    }

    #[test]
    fn regenerates_when_certificate_needs_renewal_or_clock_rolled_back() {
        let temp = temp_dir();
        let interfaces = vec![interface(Ipv4Addr::new(192, 168, 1, 20))];
        let first = load_or_generate(&temp.0, &interfaces).expect("generate TLS identity");

        let meta_path = temp.0.join("tls/identity.json");
        let mut meta: TlsMetadata = serde_json::from_slice(&fs::read(&meta_path).unwrap()).unwrap();
        meta.not_after_ms = now_epoch_ms() + 10 * 24 * 60 * 60 * 1000;
        fs::write(&meta_path, serde_json::to_vec_pretty(&meta).unwrap()).unwrap();
        let renewed = load_or_generate(&temp.0, &interfaces).expect("renew TLS identity");
        assert_ne!(first.fingerprint, renewed.fingerprint);

        let mut meta: TlsMetadata = serde_json::from_slice(&fs::read(&meta_path).unwrap()).unwrap();
        meta.not_before_ms = now_epoch_ms() + 60 * 60 * 1000;
        fs::write(&meta_path, serde_json::to_vec_pretty(&meta).unwrap()).unwrap();
        let rolled_back =
            load_or_generate(&temp.0, &interfaces).expect("replace future-dated cert");
        assert_ne!(renewed.fingerprint, rolled_back.fingerprint);
    }

    #[test]
    fn regenerates_when_a_required_san_is_missing() {
        let temp = temp_dir();
        let first = load_or_generate(&temp.0, &[interface(Ipv4Addr::new(192, 168, 1, 20))])
            .expect("generate TLS identity");
        let second = load_or_generate(
            &temp.0,
            &[
                interface(Ipv4Addr::new(192, 168, 1, 20)),
                interface(Ipv4Addr::new(10, 0, 0, 15)),
            ],
        )
        .expect("regenerate TLS identity");
        assert_ne!(first.fingerprint, second.fingerprint);
    }

    #[test]
    fn regenerates_corrupt_identity() {
        let temp = temp_dir();
        let interfaces = vec![interface(Ipv4Addr::new(192, 168, 1, 20))];
        let first = load_or_generate(&temp.0, &interfaces).expect("generate TLS identity");
        fs::write(temp.0.join("tls/key.pem"), b"not a key").unwrap();
        let second = load_or_generate(&temp.0, &interfaces).expect("recover TLS identity");
        assert_ne!(first.fingerprint, second.fingerprint);
    }

    #[test]
    fn sans_always_cover_loopback_and_lan_interfaces() {
        let sans = required_sans(&[interface(Ipv4Addr::new(10, 0, 0, 15))]);
        assert_eq!(
            sans,
            vec![
                "10.0.0.15".to_string(),
                "127.0.0.1".to_string(),
                "localhost".to_string()
            ]
        );
    }
}

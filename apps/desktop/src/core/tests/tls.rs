use super::*;

use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::sync::Arc;

use crate::core::tls::ring_provider;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, ServerName};
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use sha2::{Digest, Sha256};

fn verified_client_config(cert_pem: &[u8]) -> Arc<ClientConfig> {
    let cert = CertificateDer::from_pem_slice(cert_pem).expect("parse server certificate");
    let mut roots = RootCertStore::empty();
    roots.add(cert).expect("trust test certificate");
    let provider = ring_provider();
    Arc::new(
        ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .expect("TLS versions")
            .with_root_certificates(roots)
            .with_no_client_auth(),
    )
}

fn verified_https_request(port: u16, cert_pem: &[u8], path: &str) -> String {
    let stream = TcpStream::connect(("127.0.0.1", port)).expect("connect HTTPS");
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    stream
        .set_write_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let name = ServerName::from(Ipv4Addr::LOCALHOST);
    let connection =
        ClientConnection::new(verified_client_config(cert_pem), name).expect("create TLS client");
    let mut tls = StreamOwned::new(connection, stream);
    let raw = format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    tls.write_all(raw.as_bytes()).unwrap();
    tls.flush().unwrap();
    let mut response = Vec::new();
    let _ = tls.read_to_end(&mut response);
    String::from_utf8_lossy(&response).to_string()
}

fn fingerprint(cert_pem: &[u8]) -> String {
    let cert = CertificateDer::from_pem_slice(cert_pem).expect("parse server certificate");
    let digest = Sha256::digest(cert.as_ref());
    digest
        .iter()
        .map(|byte| format!("{byte:02X}"))
        .collect::<Vec<_>>()
        .join(":")
}

#[test]
fn https_serves_verified_certificate_and_rejects_plaintext() {
    let temp = temp_dir();
    let port = free_port();
    let env = TestEnv::new(&temp.0, port);
    let cert_pem = fs::read(temp.0.join("tls/cert.pem")).expect("read generated cert");
    let snapshot = env.backend.snapshot();
    assert_eq!(snapshot.cert_fingerprint, fingerprint(&cert_pem));

    let mut plaintext = TcpStream::connect(("127.0.0.1", port)).unwrap();
    plaintext
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    plaintext
        .write_all(b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
        .unwrap();
    let mut plaintext_response = Vec::new();
    let _ = plaintext.read_to_end(&mut plaintext_response);
    assert!(
        !plaintext_response.starts_with(b"HTTP/"),
        "plaintext HTTP must not be served: {:?}",
        String::from_utf8_lossy(&plaintext_response)
    );

    let idle = TcpStream::connect(("127.0.0.1", port)).unwrap();
    let response = verified_https_request(port, &cert_pem, "/");
    drop(idle);
    assert!(
        response.starts_with("HTTP/1.1 200"),
        "expected HTTPS response, got: {}",
        &response[..response.len().min(200)]
    );
    assert!(response.contains(&format!("wss://127.0.0.1:{port}")));
    assert!(!response.contains("ws://127.0.0.1"));
}

#[test]
fn tls_identity_is_reused_across_restart() {
    let temp = temp_dir();
    let port = free_port();
    let env = TestEnv::new(&temp.0, port);
    let first = env.backend.snapshot().cert_fingerprint;
    let cert_before = fs::read(temp.0.join("tls/cert.pem")).unwrap();
    let key_before = fs::read(temp.0.join("tls/key.pem")).unwrap();
    drop(env);

    let new_port = free_port();
    set_config_port(&temp.0, new_port);
    let env2 = TestEnv::existing(&temp.0);
    assert_eq!(env2.backend.snapshot().cert_fingerprint, first);
    assert_eq!(fs::read(temp.0.join("tls/cert.pem")).unwrap(), cert_before);
    assert_eq!(fs::read(temp.0.join("tls/key.pem")).unwrap(), key_before);

    let response = verified_https_request(new_port, &cert_before, "/api/pair/status?requestId=x");
    assert!(response.starts_with("HTTP/1.1 200"));
}

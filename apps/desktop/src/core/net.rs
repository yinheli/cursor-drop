//! LAN interface discovery for QR/address display.
//!
//! Selecting an interface only affects what the UI derives (QR/address); the
//! HTTP server always listens on `0.0.0.0`.

use std::net::Ipv4Addr;

use if_addrs::{IfAddr, Interface};

use super::{InterfaceKind, NetInterface};

pub(crate) fn infer_kind(name: &str) -> InterfaceKind {
    let lower = name.to_ascii_lowercase();

    if lower.contains("wi-fi")
        || lower.contains("wifi")
        || lower.contains("wireless")
        || lower.contains("wlan")
        || lower.starts_with("wl")
        || name.contains("无线")
    {
        return InterfaceKind::Wifi;
    }

    if lower.contains("hotspot")
        || lower.contains("bridge")
        || lower.starts_with("awdl")
        || lower.starts_with("ap")
        || lower.contains("local area connection*")
    {
        return InterfaceKind::Hotspot;
    }

    if lower.starts_with("en")
        || lower.contains("eth")
        || lower.contains("ethernet")
        || name.contains("以太网")
        || name.contains("本地连接")
    {
        #[cfg(target_os = "macos")]
        {
            if lower == "en0" {
                return InterfaceKind::Wifi;
            }
        }
        return InterfaceKind::Wired;
    }

    InterfaceKind::Other
}

fn interface_id(name: &str, ip: Ipv4Addr) -> String {
    format!("{name}@{ip}")
}

fn collect_from(raw: &[Interface], loopback_only: bool) -> Vec<NetInterface> {
    let mut result = Vec::new();
    for iface in raw {
        let IfAddr::V4(v4) = &iface.addr else {
            continue;
        };
        if v4.ip.is_loopback() != loopback_only {
            continue;
        }
        if !loopback_only
            && (v4.ip.is_unspecified() || v4.ip.is_link_local() || v4.ip.is_multicast())
        {
            continue;
        }
        let lower = iface.name.to_ascii_lowercase();
        if !loopback_only
            && (lower.starts_with("awdl")
                || lower.starts_with("llw")
                || lower.starts_with("utun")
                || lower.starts_with("tun")
                || lower.starts_with("tap"))
        {
            continue;
        }
        result.push(NetInterface {
            id: interface_id(&iface.name, v4.ip),
            name: iface.name.clone(),
            kind: infer_kind(&iface.name),
            ip: v4.ip,
        });
    }
    result.sort_by(|a, b| {
        a.name
            .cmp(&b.name)
            .then_with(|| a.ip.octets().cmp(&b.ip.octets()))
    });
    result.dedup_by(|a, b| a.id == b.id);
    result
}

pub(crate) fn scan_interfaces() -> Vec<NetInterface> {
    let raw = match if_addrs::get_if_addrs() {
        Ok(raw) => raw,
        Err(error) => {
            tracing::warn!("failed to enumerate network interfaces: {error}");
            return Vec::new();
        }
    };

    let lan = collect_from(&raw, false);
    if !lan.is_empty() {
        return lan;
    }

    collect_from(&raw, true)
}

/// Names used by virtual adapters (Hyper-V/WSL `vEthernet`, VPN tunnels, VM host-only adapters,
/// container bridges). They are still listed so a user can pick one deliberately, but the
/// default QR address should prefer a real Wi-Fi or Ethernet adapter when one exists.
pub(crate) fn is_likely_virtual(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [
        "vethernet",
        "hyper-v",
        "vmware",
        "virtualbox",
        "vbox",
        "tailscale",
        "zerotier",
        "wireguard",
        "wintun",
        "openvpn",
        "tap-windows",
        "loopback",
        "bluetooth",
        "npcap",
        "docker",
        "podman",
        "wsl",
        "utun",
        "awdl",
        "llw",
    ]
    .iter()
    .any(|token| lower.contains(token))
}

pub(crate) fn preferred_interface(interfaces: &[NetInterface]) -> Option<&NetInterface> {
    // Prefer physical Wi-Fi/Wired adapters over virtual ones and hotspots/others, then use
    // stable name/IP ordering.
    interfaces.iter().min_by_key(|iface| {
        let virtual_rank = u8::from(is_likely_virtual(&iface.name));
        let rank = match iface.kind {
            InterfaceKind::Wifi => 0u8,
            InterfaceKind::Wired => 1,
            InterfaceKind::Hotspot => 2,
            InterfaceKind::Other => 3,
        };
        (
            virtual_rank,
            rank,
            iface.name.to_ascii_lowercase(),
            iface.name.clone(),
            iface.ip.octets(),
        )
    })
}

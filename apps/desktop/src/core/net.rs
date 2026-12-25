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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::{InterfaceKind, NetInterface};

    #[test]
    fn interface_kinds_are_inferred_from_names() {
        let en0_kind = if cfg!(target_os = "macos") {
            InterfaceKind::Wifi
        } else {
            InterfaceKind::Wired
        };
        assert_eq!(infer_kind("en0"), en0_kind);
        assert_eq!(infer_kind("Wi-Fi"), InterfaceKind::Wifi);
        assert_eq!(infer_kind("Ethernet 2"), InterfaceKind::Wired);
        assert_eq!(infer_kind("bridge100"), InterfaceKind::Hotspot);
        assert_eq!(infer_kind("wlan0"), InterfaceKind::Wifi);
    }

    #[test]
    fn preferred_interface_deprioritizes_virtual_adapters() {
        let iface = |name: &str, ip: &str, kind: InterfaceKind| NetInterface {
            id: format!("{name}@{ip}"),
            name: name.to_string(),
            kind,
            ip: ip.parse().unwrap(),
        };
        let all = vec![
            iface("vEthernet (WSL)", "172.20.0.1", InterfaceKind::Wired),
            iface("Tailscale", "100.64.0.2", InterfaceKind::Other),
            iface(
                "Local Area Connection* 10",
                "192.168.137.1",
                InterfaceKind::Hotspot,
            ),
            iface("Wi-Fi", "192.168.31.24", InterfaceKind::Wifi),
        ];
        assert_eq!(preferred_interface(&all).unwrap().name, "Wi-Fi");
        let wired = vec![
            iface(
                "vEthernet (Default Switch)",
                "172.24.0.1",
                InterfaceKind::Wired,
            ),
            iface("Ethernet", "10.0.0.5", InterfaceKind::Wired),
        ];
        assert_eq!(preferred_interface(&wired).unwrap().name, "Ethernet");
        assert_eq!(
            preferred_interface(&wired[..1]).unwrap().name,
            "vEthernet (Default Switch)"
        );
        assert!(is_likely_virtual("vEthernet (Default Switch)"));
        assert!(is_likely_virtual("WireGuard Tunnel"));
        assert!(!is_likely_virtual("Ethernet 2"));
        assert!(!is_likely_virtual("Wi-Fi"));
    }
}

pub(crate) fn parse_version(raw: &str) -> Option<(u64, u64, u64)> {
    let raw = raw.trim();
    let raw = raw
        .strip_prefix('v')
        .or_else(|| raw.strip_prefix('V'))
        .unwrap_or(raw);
    let mut parts = raw.split('.');
    let mut nums = [0u64; 3];
    for slot in &mut nums {
        let part = parts.next()?;
        if part.is_empty()
            || !part.bytes().all(|byte| byte.is_ascii_digit())
            || (part.len() > 1 && part.starts_with('0'))
        {
            return None;
        }
        *slot = part.parse().ok()?;
    }
    if parts.next().is_some() {
        return None;
    }
    Some((nums[0], nums[1], nums[2]))
}

pub(crate) fn normalize_version(raw: &str) -> Option<String> {
    parse_version(raw).map(|(major, minor, patch)| format!("{major}.{minor}.{patch}"))
}

pub(crate) fn newer_version(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(latest), Some(current)) => latest > current,
        _ => false,
    }
}

pub(crate) fn same_version(first: &str, second: &str) -> bool {
    match (parse_version(first), parse_version(second)) {
        (Some(first), Some(second)) => first == second,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_compared_strictly() {
        assert!(newer_version("v0.1.1", "0.1.0"));
        assert!(newer_version("0.2.0", "0.1.9"));
        assert!(newer_version("v1.0.0", "0.99.99"));
        assert!(!newer_version("v0.1.0", "0.1.0"));
        assert!(!newer_version("0.0.9", "0.1.0"));
        assert!(!newer_version("v0.1.1-beta.1", "0.1.0"));
        assert!(!newer_version("v01.2.3", "0.1.0"));
        assert!(!newer_version("v0.1", "0.1.0"));
        assert!(!newer_version("garbage", "0.1.0"));
        assert_eq!(parse_version(" v12.34.56 "), Some((12, 34, 56)));
        assert_eq!(normalize_version("v0.2.0").as_deref(), Some("0.2.0"));
        assert!(same_version("v0.2.0", "0.2.0"));
        assert!(!same_version("v0.2.1", "0.2.0"));
    }
}

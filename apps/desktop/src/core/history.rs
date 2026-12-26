//! SQLite-backed message history.
//!
//! Messages live in `<data_dir>/history.db` and are kept until the user explicitly cleans
//! them (all, older than 6 months, or older than 1 year). `config.json` keeps only small
//! settings and credentials; legacy inline `messages` are migrated once on startup.

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use rusqlite::{Connection, OptionalExtension, Row, Transaction, params};
use serde::{Deserialize, Serialize};

use super::config;
use super::history_migrations::{
    CURRENT_SCHEMA_VERSION, HistoryOpenError, Migration, apply_pending, database_error, migrations,
    validate_before_pragmas,
};

const DB_FILE: &str = "history.db";
const ERROR_LOG_FILE: &str = "history-error.log";

const COLUMNS: &str = "id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms";

/// 15-minute UTC buckets keep local-day/hour aggregation in the browser without sending
/// text or per-message rows.
const STATS_BUCKET_MS: i64 = 15 * 60 * 1000;
const STATS_HOUR_MS: i64 = 60 * 60 * 1000;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct MessageRecord {
    pub(crate) id: String,
    pub(crate) client_id: String,
    pub(crate) text: String,
    pub(crate) source: String,
    pub(crate) created_at: u64,
    pub(crate) status: String,
    pub(crate) error: Option<String>,
    pub(crate) error_detail: Option<String>,
    pub(crate) latency_ms: u64,
    pub(crate) device_id: String,
    pub(crate) device_name: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StatsTotal {
    pub(crate) messages: u64,
    pub(crate) chars: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StatsRange {
    pub(crate) messages: u64,
    pub(crate) chars: u64,
    pub(crate) longest_chars: u64,
    pub(crate) top_device: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HistoryStats {
    pub(crate) first_at: Option<u64>,
    pub(crate) total: StatsTotal,
    pub(crate) ranges: Vec<StatsRange>,
    /// `[windowStartMs, count, chars]`, aligned to local hours using `tzMod`.
    pub(crate) hours: Vec<[i64; 3]>,
}

pub(crate) struct History {
    conn: Mutex<Connection>,
}

fn db_err(error: rusqlite::Error) -> String {
    format!("history database error: {error}")
}

fn row_to_record(row: &Row<'_>) -> rusqlite::Result<MessageRecord> {
    let created_at: i64 = row.get(6)?;
    let latency_ms: i64 = row.get(10)?;
    Ok(MessageRecord {
        id: row.get(0)?,
        client_id: row.get(1)?,
        device_id: row.get(2)?,
        device_name: row.get(3)?,
        text: row.get(4)?,
        source: row.get(5)?,
        created_at: u64::try_from(created_at).unwrap_or(0),
        status: row.get(7)?,
        error: row.get(8)?,
        error_detail: row.get(9)?,
        latency_ms: u64::try_from(latency_ms).unwrap_or(0),
    })
}

#[cfg(unix)]
fn restrict_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if path.is_file() {
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
}

#[cfg(not(unix))]
fn restrict_permissions(_path: &Path) {}

fn restrict_db_files(path: &Path) {
    restrict_permissions(path);
    for suffix in ["-wal", "-shm"] {
        let sidecar = PathBuf::from(format!("{}{}", path.display(), suffix));
        restrict_permissions(&sidecar);
    }
}

fn protect_data_dir(data_dir: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(data_dir, fs::Permissions::from_mode(0o700));
    }
    #[cfg(not(unix))]
    let _ = data_dir;
}

fn write_history_error_log(data_dir: &Path, error: &HistoryOpenError) -> Option<PathBuf> {
    let path = data_dir.join(ERROR_LOG_FILE);
    let mut options = fs::OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&path).ok()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    let detail = error.to_string().replace(['\r', '\n'], " ");
    let line = format!(
        "timestamp_ms={} category={} detail={}\n",
        config::now_epoch_ms(),
        error.category(),
        detail
    );
    file.write_all(line.as_bytes()).ok()?;
    Some(path)
}

impl History {
    pub(crate) fn open(data_dir: &Path) -> Result<Self, String> {
        let plan = migrations();
        match Self::open_with(data_dir, plan, CURRENT_SCHEMA_VERSION) {
            Ok(history) => Ok(history),
            Err(HistoryOpenError::Corrupt { detail }) => {
                tracing::warn!(
                    "history database is corrupt; backing it up and starting fresh: {detail}"
                );
                let path = data_dir.join(DB_FILE);
                match backup_database(&path) {
                    Ok(()) => match Self::open_with(data_dir, plan, CURRENT_SCHEMA_VERSION) {
                        Ok(history) => Ok(history),
                        Err(retry_error) => Self::fail_open(
                            data_dir,
                            HistoryOpenError::RecoveryFailed {
                                original: detail,
                                recovery: retry_error.to_string(),
                            },
                        ),
                    },
                    Err(backup_error) => Self::fail_open(
                        data_dir,
                        HistoryOpenError::RecoveryFailed {
                            original: detail,
                            recovery: backup_error,
                        },
                    ),
                }
            }
            Err(error) => Self::fail_open(data_dir, error),
        }
    }

    fn fail_open(data_dir: &Path, error: HistoryOpenError) -> Result<Self, String> {
        let log = write_history_error_log(data_dir, &error);
        tracing::warn!("cannot open history database: {error}");
        match log {
            Some(path) => Err(format!("{error} (error log: {})", path.display())),
            None => Err(error.to_string()),
        }
    }

    pub(super) fn open_with(
        data_dir: &Path,
        plan: &[Migration],
        target: i32,
    ) -> Result<Self, HistoryOpenError> {
        protect_data_dir(data_dir);
        let path = data_dir.join(DB_FILE);
        let result = Self::open_at(&path, plan, target);
        restrict_db_files(&path);
        result
    }

    fn open_at(path: &Path, plan: &[Migration], target: i32) -> Result<Self, HistoryOpenError> {
        let mut conn =
            Connection::open(path).map_err(|error| database_error("opening database", error))?;
        restrict_db_files(path);
        conn.busy_timeout(Duration::from_secs(3))
            .map_err(|error| database_error("configuring busy timeout", error))?;
        validate_before_pragmas(&conn, plan, target)?;
        // `auto_vacuum` must be set before the first table is created to take effect.
        conn.execute_batch(
            "PRAGMA auto_vacuum = INCREMENTAL;
             PRAGMA synchronous = NORMAL;",
        )
        .map_err(|error| database_error("configuring SQLite pragmas", error))?;
        conn.execute_batch("PRAGMA journal_mode = WAL;")
            .map_err(|error| database_error("enabling WAL mode", error))?;
        apply_pending(&mut conn, plan, target)?;
        restrict_db_files(path);
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn migrate_legacy(&self, messages: &[MessageRecord]) -> Result<usize, String> {
        if messages.is_empty() {
            return Ok(0);
        }
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let mut inserted = 0usize;
        {
            let mut stmt = tx
                .prepare(
                    "INSERT OR IGNORE INTO messages
                     (id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                )
                .map_err(db_err)?;
            for message in messages {
                let count = stmt
                    .execute(params![
                        message.id,
                        message.client_id,
                        message.device_id,
                        message.device_name,
                        message.text,
                        message.source,
                        message.created_at as i64,
                        message.status,
                        message.error,
                        message.error_detail,
                        message.latency_ms as i64,
                    ])
                    .map_err(db_err)?;
                if count > 0 {
                    inserted += count;
                    add_stats_bucket(&tx, message)?;
                }
            }
        }
        tx.commit().map_err(db_err)?;
        Ok(inserted)
    }

    pub(crate) fn insert(&self, record: &MessageRecord) -> Result<(), String> {
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(db_err)?;
        tx.execute(
            "INSERT INTO messages
             (id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                record.id,
                record.client_id,
                record.device_id,
                record.device_name,
                record.text,
                record.source,
                record.created_at as i64,
                record.status,
                record.error,
                record.error_detail,
                record.latency_ms as i64,
            ],
        )
        .map_err(db_err)?;
        add_stats_bucket(&tx, record)?;
        tx.commit().map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn delete(&self, id: &str) -> Result<bool, String> {
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let record: Option<(String, i64, String, i64)> = tx
            .query_row(
                "SELECT status, created_at, device_name, LENGTH(text) FROM messages WHERE id = ?1",
                params![id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()
            .map_err(db_err)?;
        let Some((status, created_at, device_name, chars)) = record else {
            return Ok(false);
        };
        tx.execute("DELETE FROM messages WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if status == "delivered" && created_at >= 0 {
            subtract_stats_totals(&tx, 1, chars)?;
            let bucket = (created_at / STATS_BUCKET_MS) * STATS_BUCKET_MS;
            rebuild_stats_bucket(&tx, bucket, &device_name)?;
        }
        tx.commit().map_err(db_err)?;
        Ok(true)
    }

    pub(crate) fn find_by_client(
        &self,
        device_id: &str,
        client_id: &str,
    ) -> Result<Option<MessageRecord>, String> {
        let conn = self.lock();
        conn.query_row(
            &format!(
                "SELECT {COLUMNS} FROM messages WHERE device_id = ?1 AND client_id = ?2 LIMIT 1"
            ),
            params![device_id, client_id],
            row_to_record,
        )
        .optional()
        .map_err(db_err)
    }

    pub(crate) fn list(
        &self,
        before: Option<&str>,
        limit: usize,
    ) -> Result<(Vec<MessageRecord>, bool), String> {
        let conn = self.lock();
        let fetch = limit.saturating_add(1) as i64;
        let mut messages = Vec::new();
        if let Some(before_id) = before {
            let seq: Option<i64> = conn
                .query_row(
                    "SELECT seq FROM messages WHERE id = ?1",
                    params![before_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(db_err)?;
            let Some(seq) = seq else {
                return Ok((messages, false));
            };
            let mut stmt = conn
                .prepare(&format!(
                    "SELECT {COLUMNS} FROM messages WHERE seq < ?1 ORDER BY seq DESC LIMIT ?2"
                ))
                .map_err(db_err)?;
            let rows = stmt
                .query_map(params![seq, fetch], row_to_record)
                .map_err(db_err)?;
            for row in rows {
                messages.push(row.map_err(db_err)?);
            }
        } else {
            let mut stmt = conn
                .prepare(&format!(
                    "SELECT {COLUMNS} FROM messages ORDER BY seq DESC LIMIT ?1"
                ))
                .map_err(db_err)?;
            let rows = stmt
                .query_map(params![fetch], row_to_record)
                .map_err(db_err)?;
            for row in rows {
                messages.push(row.map_err(db_err)?);
            }
        }
        let has_more = messages.len() > limit;
        messages.truncate(limit);
        Ok((messages, has_more))
    }

    pub(crate) fn stats(
        &self,
        range_froms: &[u64],
        tz_mod_ms: u64,
    ) -> Result<HistoryStats, String> {
        let conn = self.lock();
        let tx = conn.unchecked_transaction().map_err(db_err)?;

        let first_at: Option<u64> = tx
            .query_row(
                "SELECT MIN(min_created_at) FROM stats_buckets
                 WHERE bucket_ms = (SELECT MIN(bucket_ms) FROM stats_buckets)",
                [],
                |row| row.get::<_, Option<i64>>(0),
            )
            .map_err(db_err)?
            .and_then(|value| u64::try_from(value).ok());

        let total: StatsTotal = tx
            .query_row(
                "SELECT messages, chars FROM stats_totals WHERE id = 1",
                [],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
            )
            .optional()
            .map_err(db_err)?
            .map(|(messages, chars)| StatsTotal {
                messages: u64::try_from(messages).unwrap_or(0),
                chars: u64::try_from(chars).unwrap_or(0),
            })
            .unwrap_or_default();

        let hours_from = range_froms
            .iter()
            .copied()
            .min()
            .unwrap_or(0)
            .min(i64::MAX as u64) as i64;
        let tz = tz_mod_ms.min(STATS_HOUR_MS as u64 - 1) as i64;
        let starts: Vec<i64> = range_froms
            .iter()
            .map(|value| (*value).min(i64::MAX as u64) as i64)
            .collect();

        let mut range_messages = vec![0u64; range_froms.len()];
        let mut range_chars = vec![0u64; range_froms.len()];
        let mut range_longest = vec![0u64; range_froms.len()];
        let mut range_devices: Vec<HashMap<String, u64>> = vec![HashMap::new(); range_froms.len()];
        let mut hours: Vec<[i64; 3]> = Vec::new();
        let mut current_window: Option<i64> = None;
        let mut window_count = 0u64;
        let mut window_chars = 0u64;

        {
            let mut stmt = tx
                .prepare(
                    "SELECT bucket_ms, device_name, count, chars, max_chars
                     FROM stats_buckets
                     WHERE bucket_ms >= ?1
                     ORDER BY bucket_ms ASC, device_name ASC",
                )
                .map_err(db_err)?;
            let rows = stmt
                .query_map(params![hours_from], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)?,
                    ))
                })
                .map_err(db_err)?;
            for row in rows {
                let (bucket, device_name, count, chars, max_chars) = row.map_err(db_err)?;
                if count <= 0 {
                    continue;
                }
                let count_u = u64::try_from(count).unwrap_or(0);
                let chars_u = u64::try_from(chars).unwrap_or(0);
                let max_u = u64::try_from(max_chars).unwrap_or(0);

                for index in 0..starts.len() {
                    if bucket >= starts[index] {
                        range_messages[index] = range_messages[index].saturating_add(count_u);
                        range_chars[index] = range_chars[index].saturating_add(chars_u);
                        range_longest[index] = range_longest[index].max(max_u);
                        let entry = range_devices[index].entry(device_name.clone()).or_insert(0);
                        *entry = entry.saturating_add(count_u);
                    }
                }

                let shifted = bucket - tz;
                let window = shifted.div_euclid(STATS_HOUR_MS) * STATS_HOUR_MS + tz;
                if current_window != Some(window) {
                    if let Some(previous) = current_window {
                        hours.push([
                            previous,
                            i64::try_from(window_count).unwrap_or(i64::MAX),
                            i64::try_from(window_chars).unwrap_or(i64::MAX),
                        ]);
                    }
                    current_window = Some(window);
                    window_count = 0;
                    window_chars = 0;
                }
                window_count = window_count.saturating_add(count_u);
                window_chars = window_chars.saturating_add(chars_u);
            }
        }
        if let Some(previous) = current_window {
            hours.push([
                previous,
                i64::try_from(window_count).unwrap_or(i64::MAX),
                i64::try_from(window_chars).unwrap_or(i64::MAX),
            ]);
        }
        tx.commit().map_err(db_err)?;

        let ranges = (0..range_froms.len())
            .map(|index| {
                let mut top_device: Option<String> = None;
                let mut top_count = 0u64;
                for (name, count) in &range_devices[index] {
                    if name.is_empty() || *count == 0 {
                        continue;
                    }
                    let better = *count > top_count
                        || (*count == top_count
                            && top_device
                                .as_deref()
                                .map(|current| name.as_str() < current)
                                .unwrap_or(true));
                    if better {
                        top_count = *count;
                        top_device = Some(name.clone());
                    }
                }
                StatsRange {
                    messages: range_messages[index],
                    chars: range_chars[index],
                    longest_chars: range_longest[index],
                    top_device,
                }
            })
            .collect();

        Ok(HistoryStats {
            first_at,
            total,
            ranges,
            hours,
        })
    }

    pub(crate) fn delete_all(&self) -> Result<usize, String> {
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let deleted = tx.execute("DELETE FROM messages", []).map_err(db_err)?;
        tx.execute("DELETE FROM stats_buckets", [])
            .map_err(db_err)?;
        tx.execute(
            "UPDATE stats_totals SET messages = 0, chars = 0 WHERE id = 1",
            [],
        )
        .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        reclaim_space(&conn);
        Ok(deleted)
    }

    pub(crate) fn delete_older_than(&self, cutoff_ms: u64) -> Result<usize, String> {
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let cutoff = cutoff_ms.min(i64::MAX as u64) as i64;
        let (deleted_messages, deleted_chars): (i64, i64) = tx
            .query_row(
                "SELECT COUNT(*), COALESCE(SUM(LENGTH(text)), 0)
                 FROM messages
                 WHERE created_at < ?1 AND status = 'delivered' AND created_at >= 0",
                params![cutoff],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(db_err)?;
        let deleted = tx
            .execute(
                "DELETE FROM messages WHERE created_at < ?1",
                params![cutoff],
            )
            .map_err(db_err)?;
        if deleted_messages > 0 {
            subtract_stats_totals(&tx, deleted_messages, deleted_chars)?;
        }
        let start_bucket = cutoff.div_euclid(STATS_BUCKET_MS) * STATS_BUCKET_MS;
        tx.execute(
            "DELETE FROM stats_buckets WHERE bucket_ms <= ?1",
            params![start_bucket],
        )
        .map_err(db_err)?;
        tx.execute(
            "INSERT INTO stats_buckets (bucket_ms, device_name, count, chars, max_chars, min_created_at)
             SELECT (created_at / ?1) * ?1,
                    device_name,
                    COUNT(*),
                    COALESCE(SUM(LENGTH(text)), 0),
                    MAX(LENGTH(text)),
                    MIN(created_at)
             FROM messages
             WHERE status = 'delivered'
               AND created_at >= ?2
               AND created_at < ?3
               AND created_at >= 0
             GROUP BY 1, 2",
            params![
                STATS_BUCKET_MS,
                cutoff.max(0),
                start_bucket.saturating_add(STATS_BUCKET_MS)
            ],
        )
        .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        reclaim_space(&conn);
        Ok(deleted)
    }
}

fn stats_bucket_of(created_at: u64) -> Option<(i64, i64)> {
    let ts = i64::try_from(created_at).ok()?;
    if ts < 0 {
        return None;
    }
    Some(((ts / STATS_BUCKET_MS) * STATS_BUCKET_MS, ts))
}

fn add_stats_bucket(tx: &Transaction<'_>, record: &MessageRecord) -> Result<(), String> {
    if record.status != "delivered" {
        return Ok(());
    }
    let Some((bucket, created_at)) = stats_bucket_of(record.created_at) else {
        return Ok(());
    };
    tx.execute(
        "INSERT INTO stats_buckets (bucket_ms, device_name, count, chars, max_chars, min_created_at)
         VALUES (?1, ?2, 1, LENGTH(?3), LENGTH(?3), ?4)
         ON CONFLICT(bucket_ms, device_name) DO UPDATE SET
             count = stats_buckets.count + 1,
             chars = stats_buckets.chars + excluded.chars,
             max_chars = MAX(stats_buckets.max_chars, excluded.max_chars),
             min_created_at = MIN(stats_buckets.min_created_at, excluded.min_created_at)",
        params![bucket, record.device_name, record.text, created_at],
    )
    .map_err(db_err)?;
    tx.execute(
        "INSERT INTO stats_totals (id, messages, chars)
         VALUES (1, 1, LENGTH(?1))
         ON CONFLICT(id) DO UPDATE SET
             messages = stats_totals.messages + 1,
             chars = stats_totals.chars + excluded.chars",
        params![record.text],
    )
    .map_err(db_err)?;
    Ok(())
}

fn subtract_stats_totals(tx: &Transaction<'_>, messages: i64, chars: i64) -> Result<(), String> {
    tx.execute(
        "UPDATE stats_totals
         SET messages = MAX(messages - ?1, 0),
             chars = MAX(chars - ?2, 0)
         WHERE id = 1",
        params![messages.max(0), chars.max(0)],
    )
    .map_err(db_err)?;
    Ok(())
}

fn rebuild_stats_bucket(
    tx: &Transaction<'_>,
    bucket_ms: i64,
    device_name: &str,
) -> Result<(), String> {
    let (count, chars, max_chars, min_created): (i64, i64, Option<i64>, Option<i64>) = tx
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM(LENGTH(text)), 0), MAX(LENGTH(text)), MIN(created_at)
             FROM messages
             WHERE created_at >= ?1
               AND created_at < ?2
               AND status = 'delivered'
               AND created_at >= 0
               AND device_name = ?3",
            params![
                bucket_ms,
                bucket_ms.saturating_add(STATS_BUCKET_MS),
                device_name
            ],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .map_err(db_err)?;
    if count <= 0 {
        tx.execute(
            "DELETE FROM stats_buckets WHERE bucket_ms = ?1 AND device_name = ?2",
            params![bucket_ms, device_name],
        )
        .map_err(db_err)?;
    } else {
        tx.execute(
            "INSERT INTO stats_buckets (bucket_ms, device_name, count, chars, max_chars, min_created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(bucket_ms, device_name) DO UPDATE SET
                 count = excluded.count,
                 chars = excluded.chars,
                 max_chars = excluded.max_chars,
                 min_created_at = excluded.min_created_at",
            params![
                bucket_ms,
                device_name,
                count,
                chars,
                max_chars.unwrap_or(0),
                min_created.unwrap_or(0)
            ],
        )
        .map_err(db_err)?;
    }
    Ok(())
}

fn reclaim_space(conn: &Connection) {
    // In incremental auto-vacuum mode this releases free pages back to the filesystem; the
    // checkpoint keeps the WAL from staying large after clearing years of history.
    if let Err(error) = conn.execute_batch(
        "PRAGMA incremental_vacuum;
         PRAGMA wal_checkpoint(TRUNCATE);",
    ) {
        tracing::debug!("failed to reclaim history database space: {error}");
    }
}

pub(super) fn backup_database(path: &Path) -> Result<(), String> {
    let stamp = config::now_epoch_ms();
    let suffix = config::random_urlsafe(4);
    let backup_path = path.with_file_name(format!("{DB_FILE}.bak-{stamp}-{suffix}"));
    let mut moves: Vec<(PathBuf, PathBuf)> = Vec::new();
    let candidates = [
        (path.to_path_buf(), backup_path.clone()),
        (
            PathBuf::from(format!("{}-wal", path.display())),
            PathBuf::from(format!("{}-wal", backup_path.display())),
        ),
        (
            PathBuf::from(format!("{}-shm", path.display())),
            PathBuf::from(format!("{}-shm", backup_path.display())),
        ),
    ];
    for (from, to) in candidates {
        if !from.exists() {
            continue;
        }
        if let Err(error) = fs::rename(&from, &to) {
            let mut rollback_errors = Vec::new();
            for (done_from, done_to) in moves.into_iter().rev() {
                if let Err(rollback_error) = fs::rename(&done_to, &done_from) {
                    rollback_errors.push(format!(
                        "{} -> {}: {rollback_error}",
                        done_to.display(),
                        done_from.display()
                    ));
                }
            }
            if rollback_errors.is_empty() {
                return Err(format!("failed to back up {}: {error}", from.display()));
            }
            return Err(format!(
                "failed to back up {}: {error}; rollback failed: {}",
                from.display(),
                rollback_errors.join("; ")
            ));
        }
        moves.push((from, to));
    }
    Ok(())
}

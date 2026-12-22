//! SQLite-backed message history.
//!
//! Messages live in `<data_dir>/history.db` and are kept until the user explicitly cleans
//! them (all, older than 6 months, or older than 1 year). `config.json` keeps only small
//! settings and credentials; legacy inline `messages` are migrated once on startup.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use super::config;
use super::history_migrations::{
    CURRENT_SCHEMA_VERSION, HistoryOpenError, Migration, apply_pending, database_error, migrations,
    validate_before_pragmas,
};

const DB_FILE: &str = "history.db";
const ERROR_LOG_FILE: &str = "history-error.log";

const COLUMNS: &str = "id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms";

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
                inserted += count;
            }
        }
        tx.commit().map_err(db_err)?;
        Ok(inserted)
    }

    pub(crate) fn insert(&self, record: &MessageRecord) -> Result<(), String> {
        let conn = self.lock();
        conn.execute(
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
        Ok(())
    }

    pub(crate) fn delete(&self, id: &str) -> Result<bool, String> {
        let conn = self.lock();
        let deleted = conn
            .execute("DELETE FROM messages WHERE id = ?1", params![id])
            .map_err(db_err)?;
        Ok(deleted > 0)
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

    pub(crate) fn delete_all(&self) -> Result<usize, String> {
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let deleted = tx.execute("DELETE FROM messages", []).map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        reclaim_space(&conn);
        Ok(deleted)
    }

    pub(crate) fn delete_older_than(&self, cutoff_ms: u64) -> Result<usize, String> {
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let deleted = tx
            .execute(
                "DELETE FROM messages WHERE created_at < ?1",
                params![cutoff_ms as i64],
            )
            .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        reclaim_space(&conn);
        Ok(deleted)
    }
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

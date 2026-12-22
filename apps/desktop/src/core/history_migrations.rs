//! Versioned SQLite schema migrations for `history.db`.
//!
//! `PRAGMA user_version` stores the applied schema version. Each migration runs in its own
//! immediate transaction and records the new version in that same transaction, so a failed
//! migration rolls back to the previous schema without touching user data.

use std::collections::BTreeSet;
use std::fmt;

use rusqlite::{Connection, ErrorCode, OptionalExtension, Transaction, TransactionBehavior};

pub(super) const CURRENT_SCHEMA_VERSION: i32 = 1;

const BASELINE_SCHEMA_V1: &str = "
CREATE TABLE IF NOT EXISTS messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    client_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    device_name TEXT NOT NULL,
    text TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    error_detail TEXT,
    latency_ms INTEGER NOT NULL,
    UNIQUE(device_id, client_id)
);
CREATE INDEX IF NOT EXISTS messages_created_at ON messages(created_at);
";

const BASELINE_COLUMNS_V1: &[&str] = &[
    "seq",
    "id",
    "client_id",
    "device_id",
    "device_name",
    "text",
    "source",
    "created_at",
    "status",
    "error",
    "error_detail",
    "latency_ms",
];

pub(super) struct Migration {
    pub(super) version: i32,
    pub(super) name: &'static str,
    pub(super) apply: fn(&Transaction<'_>) -> Result<(), MigrationError>,
    /// Rebuild migrations temporarily disable foreign keys outside the transaction and
    /// validate referential integrity before committing.
    pub(super) rebuild: bool,
}

#[derive(Debug)]
pub(super) enum MigrationError {
    Sqlite(rusqlite::Error),
    Message(String),
}

impl From<rusqlite::Error> for MigrationError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Sqlite(error)
    }
}

#[derive(Debug)]
pub(super) enum HistoryOpenError {
    Corrupt {
        detail: String,
    },
    RecoveryFailed {
        original: String,
        recovery: String,
    },
    Migration {
        version: i32,
        name: &'static str,
        detail: String,
        sqlite_code: Option<i32>,
    },
    UnsupportedVersion {
        found: i32,
        supported: i32,
    },
    InvalidPlan {
        detail: String,
    },
    Open {
        detail: String,
    },
}

impl HistoryOpenError {
    pub(super) fn category(&self) -> &'static str {
        match self {
            Self::Corrupt { .. } => "corrupt",
            Self::RecoveryFailed { .. } => "recovery_failed",
            Self::Migration { .. } => "migration_failed",
            Self::UnsupportedVersion { .. } => "unsupported_version",
            Self::InvalidPlan { .. } => "invalid_plan",
            Self::Open { .. } => "open_failed",
        }
    }
}

impl fmt::Display for HistoryOpenError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Corrupt { detail } => write!(f, "history database is corrupt ({detail})"),
            Self::RecoveryFailed { original, recovery } => write!(
                f,
                "history database is corrupt ({original}); recovery failed: {recovery}"
            ),
            Self::Migration {
                version,
                name,
                detail,
                sqlite_code,
            } => {
                write!(
                    f,
                    "schema migration to version {version} ({name}) failed: {detail}"
                )?;
                if let Some(code) = sqlite_code {
                    write!(f, " [sqlite code {code}]")?;
                }
                Ok(())
            }
            Self::UnsupportedVersion { found, supported } => write!(
                f,
                "history database schema version {found} is not supported (app supports up to {supported})"
            ),
            Self::InvalidPlan { detail } => write!(f, "invalid history migration plan: {detail}"),
            Self::Open { detail } => write!(f, "cannot open history database: {detail}"),
        }
    }
}

pub(super) fn migrations() -> &'static [Migration] {
    &MIGRATIONS
}

static MIGRATIONS: [Migration; CURRENT_SCHEMA_VERSION as usize] = [Migration {
    version: 1,
    name: "baseline_v1",
    apply: baseline_v1,
    rebuild: false,
}];

pub(super) fn is_corrupt_error(error: &rusqlite::Error) -> bool {
    matches!(
        error.sqlite_error_code(),
        Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase)
    )
}

pub(super) fn sqlite_code(error: &rusqlite::Error) -> Option<i32> {
    error.sqlite_extended_error_code()
}

pub(super) fn database_error(context: &str, error: rusqlite::Error) -> HistoryOpenError {
    if is_corrupt_error(&error) {
        HistoryOpenError::Corrupt {
            detail: format!("{context}: {error}"),
        }
    } else {
        HistoryOpenError::Open {
            detail: format!("{context}: {error}"),
        }
    }
}

fn migration_error(
    migration: &Migration,
    context: &str,
    error: &rusqlite::Error,
) -> HistoryOpenError {
    if is_corrupt_error(error) {
        HistoryOpenError::Corrupt {
            detail: format!(
                "migration {} ({}) {context}: {error}",
                migration.version, migration.name
            ),
        }
    } else {
        HistoryOpenError::Migration {
            version: migration.version,
            name: migration.name,
            detail: format!("{context}: {error}"),
            sqlite_code: sqlite_code(error),
        }
    }
}

fn apply_error(migration: &Migration, error: MigrationError) -> HistoryOpenError {
    match error {
        MigrationError::Sqlite(error) => {
            if is_corrupt_error(&error) {
                HistoryOpenError::Corrupt {
                    detail: format!(
                        "migration {} ({}) failed: {error}",
                        migration.version, migration.name
                    ),
                }
            } else {
                HistoryOpenError::Migration {
                    version: migration.version,
                    name: migration.name,
                    detail: error.to_string(),
                    sqlite_code: sqlite_code(&error),
                }
            }
        }
        MigrationError::Message(detail) => HistoryOpenError::Migration {
            version: migration.version,
            name: migration.name,
            detail,
            sqlite_code: None,
        },
    }
}

fn validate_plan(plan: &[Migration], target: i32) -> Result<(), HistoryOpenError> {
    if target < 0 {
        return Err(HistoryOpenError::InvalidPlan {
            detail: format!("target schema version must be non-negative, got {target}"),
        });
    }
    let mut expected = 1;
    for migration in plan {
        if migration.version != expected {
            return Err(HistoryOpenError::InvalidPlan {
                detail: format!(
                    "expected migration version {expected}, found {}",
                    migration.version
                ),
            });
        }
        if migration.name.trim().is_empty() {
            return Err(HistoryOpenError::InvalidPlan {
                detail: format!("migration version {} has an empty name", migration.version),
            });
        }
        expected += 1;
    }
    let last = expected - 1;
    if last != target {
        return Err(HistoryOpenError::InvalidPlan {
            detail: format!("last migration version is {last}, but target is {target}"),
        });
    }
    Ok(())
}

pub(super) fn validate_before_pragmas(
    conn: &Connection,
    plan: &[Migration],
    target: i32,
) -> Result<i32, HistoryOpenError> {
    validate_plan(plan, target)?;
    let found: i32 = conn
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(|error| database_error("reading schema version", error))?;
    if found < 0 || found > target {
        return Err(HistoryOpenError::UnsupportedVersion {
            found,
            supported: target,
        });
    }
    Ok(found)
}

pub(super) fn apply_pending(
    conn: &mut Connection,
    plan: &[Migration],
    target: i32,
) -> Result<i32, HistoryOpenError> {
    let found = validate_before_pragmas(conn, plan, target)?;
    if found == target {
        return Ok(found);
    }

    let mut current = found;
    for migration in plan {
        if migration.version <= current {
            continue;
        }
        run_migration(conn, migration)?;
        current = migration.version;
    }
    debug_assert_eq!(current, target);
    Ok(current)
}

fn read_foreign_keys(conn: &Connection) -> Result<i32, HistoryOpenError> {
    conn.pragma_query_value(None, "foreign_keys", |row| row.get(0))
        .map_err(|error| database_error("reading foreign_keys pragma", error))
}

fn run_migration(conn: &mut Connection, migration: &Migration) -> Result<(), HistoryOpenError> {
    let foreign_keys = read_foreign_keys(conn)?;
    let disable_foreign_keys = migration.rebuild && foreign_keys != 0;
    if disable_foreign_keys {
        conn.execute_batch("PRAGMA foreign_keys = OFF")
            .map_err(|error| migration_error(migration, "disabling foreign keys", &error))?;
    }

    let result = run_migration_transaction(conn, migration);
    let restored = if disable_foreign_keys {
        conn.execute_batch("PRAGMA foreign_keys = ON")
            .map_err(|error| migration_error(migration, "restoring foreign keys", &error))
    } else {
        Ok(())
    };

    match (result, restored) {
        (Err(error), _) => Err(error),
        (Ok(()), Err(error)) => Err(error),
        (Ok(()), Ok(())) => Ok(()),
    }
}

fn run_migration_transaction(
    conn: &mut Connection,
    migration: &Migration,
) -> Result<(), HistoryOpenError> {
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| migration_error(migration, "beginning transaction", &error))?;

    if let Err(error) = (migration.apply)(&tx) {
        return Err(apply_error(migration, error));
    }
    if migration.rebuild {
        check_foreign_keys(&tx).map_err(|error| apply_error(migration, error))?;
    }
    tx.pragma_update(None, "user_version", migration.version)
        .map_err(|error| migration_error(migration, "recording schema version", &error))?;
    tx.commit()
        .map_err(|error| migration_error(migration, "committing migration", &error))?;
    Ok(())
}

fn check_foreign_keys(tx: &Transaction<'_>) -> Result<(), MigrationError> {
    let mut stmt = tx.prepare("PRAGMA foreign_key_check")?;
    let mut rows = stmt.query([])?;
    if rows.next()?.is_some() {
        return Err(MigrationError::Message(
            "PRAGMA foreign_key_check reported violations".to_string(),
        ));
    }
    Ok(())
}

fn baseline_v1(tx: &Transaction<'_>) -> Result<(), MigrationError> {
    tx.execute_batch(BASELINE_SCHEMA_V1)?;
    validate_v1_schema(tx)?;
    Ok(())
}

fn validate_v1_schema(tx: &Transaction<'_>) -> Result<(), MigrationError> {
    let mut columns = BTreeSet::new();
    let mut seq_is_integer_pk = false;
    {
        let mut stmt = tx.prepare("PRAGMA table_info(messages)")?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(5)?,
            ))
        })?;
        for row in rows {
            let (name, column_type, pk) = row?;
            if name == "seq" {
                seq_is_integer_pk = pk == 1 && column_type.eq_ignore_ascii_case("INTEGER");
            }
            columns.insert(name);
        }
    }
    let required: BTreeSet<String> = BASELINE_COLUMNS_V1
        .iter()
        .map(|column| (*column).to_string())
        .collect();
    if columns != required {
        return Err(MigrationError::Message(
            "existing messages table does not match the v1 column layout".to_string(),
        ));
    }
    if !seq_is_integer_pk {
        return Err(MigrationError::Message(
            "existing messages.seq is not an INTEGER PRIMARY KEY".to_string(),
        ));
    }

    let table_sql: Option<String> = tx
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'messages'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    let Some(table_sql) = table_sql else {
        return Err(MigrationError::Message(
            "messages table is missing".to_string(),
        ));
    };
    if !table_sql.to_ascii_uppercase().contains("AUTOINCREMENT") {
        return Err(MigrationError::Message(
            "existing messages.seq is not AUTOINCREMENT".to_string(),
        ));
    }

    let mut unique_id = false;
    let mut unique_device_client = false;
    let mut created_at_index = false;
    {
        let mut stmt = tx.prepare("PRAGMA index_list(messages)")?;
        let indexes = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(1)?, row.get::<_, i64>(2)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (name, unique) in indexes {
            let cols = index_columns(tx, &name)?;
            if unique != 0 && cols == ["id"] {
                unique_id = true;
            }
            if unique != 0 && cols == ["device_id", "client_id"] {
                unique_device_client = true;
            }
            if name == "messages_created_at" && cols == ["created_at"] {
                created_at_index = true;
            }
        }
    }
    if !unique_id || !unique_device_client {
        return Err(MigrationError::Message(
            "existing messages table is missing required unique constraints".to_string(),
        ));
    }
    if !created_at_index {
        return Err(MigrationError::Message(
            "messages_created_at index is missing or has the wrong columns".to_string(),
        ));
    }
    Ok(())
}

fn index_columns(tx: &Transaction<'_>, name: &str) -> Result<Vec<String>, MigrationError> {
    let escaped = name.replace('"', "\"\"");
    let mut stmt = tx.prepare(&format!("PRAGMA index_info(\"{escaped}\")"))?;
    let mut columns = stmt
        .query_map([], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(2)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    columns.sort_by_key(|(seqno, _)| *seqno);
    Ok(columns.into_iter().map(|(_, name)| name).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn baseline_migration() -> Migration {
        Migration {
            version: 1,
            name: "baseline_v1",
            apply: baseline_v1,
            rebuild: false,
        }
    }

    fn v2_migration(apply: fn(&Transaction<'_>) -> Result<(), MigrationError>) -> Migration {
        Migration {
            version: 2,
            name: "test_v2",
            apply,
            rebuild: false,
        }
    }

    fn rebuild_v2_migration(
        apply: fn(&Transaction<'_>) -> Result<(), MigrationError>,
    ) -> Migration {
        Migration {
            version: 2,
            name: "test_rebuild_v2",
            apply,
            rebuild: true,
        }
    }

    fn v1_connection() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        let plan = [baseline_migration()];
        assert_eq!(apply_pending(&mut conn, &plan, 1).unwrap(), 1);
        conn
    }

    fn noop_v2(_tx: &Transaction<'_>) -> Result<(), MigrationError> {
        Ok(())
    }

    fn failing_v2(tx: &Transaction<'_>) -> Result<(), MigrationError> {
        tx.execute_batch("CREATE TABLE migration_scratch (id INTEGER);")?;
        Err(MigrationError::Message("forced v2 failure".to_string()))
    }

    fn corrupt_v2(_tx: &Transaction<'_>) -> Result<(), MigrationError> {
        Err(MigrationError::Sqlite(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(11),
            Some("simulated corrupt database".to_string()),
        )))
    }

    fn create_marker_v2(tx: &Transaction<'_>) -> Result<(), MigrationError> {
        tx.execute_batch("CREATE TABLE migration_marker (id INTEGER PRIMARY KEY);")?;
        Ok(())
    }

    fn check_foreign_keys_off_v2(tx: &Transaction<'_>) -> Result<(), MigrationError> {
        let enabled: i32 = tx.pragma_query_value(None, "foreign_keys", |row| row.get(0))?;
        if enabled != 0 {
            return Err(MigrationError::Message(format!(
                "foreign_keys was still enabled during rebuild: {enabled}"
            )));
        }
        Ok(())
    }

    fn foreign_key_violation_v2(tx: &Transaction<'_>) -> Result<(), MigrationError> {
        tx.execute_batch(
            "CREATE TABLE fk_parent (id INTEGER PRIMARY KEY);
             CREATE TABLE fk_child (parent_id INTEGER NOT NULL REFERENCES fk_parent(id));
             INSERT INTO fk_child (parent_id) VALUES (999);",
        )?;
        Ok(())
    }

    fn foreign_keys(conn: &Connection) -> i32 {
        conn.pragma_query_value(None, "foreign_keys", |row| row.get(0))
            .unwrap()
    }

    #[test]
    fn plan_is_contiguous_and_complete() {
        let plan = migrations();
        assert_eq!(plan.len(), CURRENT_SCHEMA_VERSION as usize);
        assert_eq!(plan.first().unwrap().version, 1);
        assert_eq!(plan.last().unwrap().version, CURRENT_SCHEMA_VERSION);
        assert!(validate_plan(plan, CURRENT_SCHEMA_VERSION).is_ok());
        assert!(matches!(
            validate_plan(plan, CURRENT_SCHEMA_VERSION + 1),
            Err(HistoryOpenError::InvalidPlan { .. })
        ));
    }

    #[test]
    fn plan_validation_rejects_gaps_duplicates_and_wrong_target() {
        let v1 = baseline_migration();
        let v2 = v2_migration(noop_v2);
        let cases: Vec<(Vec<Migration>, i32)> = vec![
            (vec![], 1),
            (vec![v2_migration(noop_v2)], 2),
            (
                vec![
                    Migration {
                        version: 1,
                        name: "v1",
                        apply: noop_v2,
                        rebuild: false,
                    },
                    Migration {
                        version: 1,
                        name: "dup",
                        apply: noop_v2,
                        rebuild: false,
                    },
                ],
                2,
            ),
            (vec![v1], 2),
            (vec![], -1),
        ];
        for (plan, target) in cases {
            assert!(
                matches!(
                    validate_plan(&plan, target),
                    Err(HistoryOpenError::InvalidPlan { .. })
                ),
                "expected invalid plan for target {target}"
            );
        }
        let valid = [baseline_migration(), v2];
        assert!(validate_plan(&valid, 2).is_ok());
    }

    #[test]
    fn fresh_connection_migrates_to_v1_and_skips_when_current() {
        let mut conn = Connection::open_in_memory().unwrap();
        let plan = [baseline_migration()];
        assert_eq!(apply_pending(&mut conn, &plan, 1).unwrap(), 1);
        assert_eq!(
            conn.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            1
        );
        conn.execute(
            "INSERT INTO messages
             (id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms)
             VALUES ('m1', 'c1', 'd1', 'Phone', 'hello', 'text', 1, 'delivered', NULL, NULL, 5)",
            [],
        )
        .unwrap();

        let plan_with_failing_v1 = [Migration {
            version: 1,
            name: "should_not_run",
            apply: failing_v2,
            rebuild: false,
        }];
        assert_eq!(
            apply_pending(&mut conn, &plan_with_failing_v1, 1).unwrap(),
            1
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM messages", [], |row| row
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }

    #[test]
    fn failed_migration_rolls_back_schema_data_and_version() {
        let mut conn = v1_connection();
        conn.execute(
            "INSERT INTO messages
             (id, client_id, device_id, device_name, text, source, created_at, status, error, error_detail, latency_ms)
             VALUES ('m1', 'c1', 'd1', 'Phone', 'keep me', 'text', 1, 'delivered', NULL, NULL, 5)",
            [],
        )
        .unwrap();
        let plan = [baseline_migration(), v2_migration(failing_v2)];
        let error = apply_pending(&mut conn, &plan, 2).unwrap_err();
        assert!(
            matches!(
                error,
                HistoryOpenError::Migration {
                    version: 2,
                    name: "test_v2",
                    ..
                }
            ),
            "unexpected error: {error}"
        );
        assert_eq!(
            conn.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            1
        );
        let scratch: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name = 'migration_scratch'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(scratch, 0);
        assert_eq!(
            conn.query_row("SELECT text FROM messages WHERE id = 'm1'", [], |row| {
                row.get::<_, String>(0)
            })
            .unwrap(),
            "keep me"
        );
    }

    #[test]
    fn successful_v2_commits_and_second_open_skips() {
        let mut conn = v1_connection();
        let plan = [baseline_migration(), v2_migration(create_marker_v2)];
        assert_eq!(apply_pending(&mut conn, &plan, 2).unwrap(), 2);
        assert_eq!(
            conn.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            2
        );
        let marker: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name = 'migration_marker'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(marker, 1);

        let plan_with_failing_v2 = [baseline_migration(), v2_migration(failing_v2)];
        assert_eq!(
            apply_pending(&mut conn, &plan_with_failing_v2, 2).unwrap(),
            2
        );
    }

    #[test]
    fn newer_and_negative_versions_are_rejected() {
        let mut conn = v1_connection();
        conn.pragma_update(None, "user_version", 2).unwrap();
        let error = apply_pending(&mut conn, migrations(), 1).unwrap_err();
        assert!(
            matches!(
                error,
                HistoryOpenError::UnsupportedVersion {
                    found: 2,
                    supported: 1
                }
            ),
            "unexpected error: {error}"
        );
        assert_eq!(
            conn.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            2
        );

        conn.pragma_update(None, "user_version", -1).unwrap();
        let error = apply_pending(&mut conn, migrations(), 1).unwrap_err();
        assert!(
            matches!(
                error,
                HistoryOpenError::UnsupportedVersion {
                    found: -1,
                    supported: 1
                }
            ),
            "unexpected error: {error}"
        );
    }

    #[test]
    fn sqlite_corrupt_error_from_migration_is_classified_as_corrupt() {
        let mut conn = v1_connection();
        let plan = [baseline_migration(), v2_migration(corrupt_v2)];
        let error = apply_pending(&mut conn, &plan, 2).unwrap_err();
        assert!(
            matches!(error, HistoryOpenError::Corrupt { .. }),
            "unexpected error: {error}"
        );
        assert_eq!(
            conn.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            1
        );
    }

    #[test]
    fn baseline_rejects_wrong_existing_schema_without_marking_v1() {
        for (name, schema) in [
            ("missing columns", "CREATE TABLE messages (id TEXT UNIQUE);"),
            (
                "missing unique constraints",
                "CREATE TABLE messages (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    id TEXT NOT NULL,
                    client_id TEXT NOT NULL,
                    device_id TEXT NOT NULL,
                    device_name TEXT NOT NULL,
                    text TEXT NOT NULL,
                    source TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    error TEXT,
                    error_detail TEXT,
                    latency_ms INTEGER NOT NULL
                );",
            ),
        ] {
            let mut conn = Connection::open_in_memory().unwrap();
            conn.execute_batch(schema).unwrap();
            let error = apply_pending(&mut conn, migrations(), 1).unwrap_err();
            assert!(
                matches!(
                    error,
                    HistoryOpenError::Migration {
                        version: 1,
                        name: "baseline_v1",
                        ..
                    }
                ),
                "{name}: unexpected error: {error}"
            );
            assert_eq!(
                conn.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                    .unwrap(),
                0
            );
            let index: i64 = conn
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE name = 'messages_created_at'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(index, 0, "{name}: rolled back index must not remain");
        }
    }

    #[test]
    fn rebuild_migration_manages_foreign_keys_and_checks_integrity() {
        let mut conn = v1_connection();
        let initially_enabled = foreign_keys(&conn);
        let plan = [
            baseline_migration(),
            rebuild_v2_migration(check_foreign_keys_off_v2),
        ];
        assert_eq!(apply_pending(&mut conn, &plan, 2).unwrap(), 2);
        assert_eq!(foreign_keys(&conn), initially_enabled);

        let mut failing_conn = v1_connection();
        let plan = [baseline_migration(), rebuild_v2_migration(failing_v2)];
        let error = apply_pending(&mut failing_conn, &plan, 2).unwrap_err();
        assert!(matches!(error, HistoryOpenError::Migration { .. }));
        assert_eq!(foreign_keys(&failing_conn), initially_enabled);

        let mut violation_conn = v1_connection();
        let plan = [
            baseline_migration(),
            rebuild_v2_migration(foreign_key_violation_v2),
        ];
        let error = apply_pending(&mut violation_conn, &plan, 2).unwrap_err();
        assert!(
            matches!(error, HistoryOpenError::Migration { .. }),
            "unexpected error: {error}"
        );
        assert!(
            error.to_string().contains("foreign_key_check"),
            "unexpected error: {error}"
        );
        assert_eq!(
            violation_conn
                .pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            1
        );
        let leaked_tables: i64 = violation_conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name IN ('fk_parent', 'fk_child')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(leaked_tables, 0);
        assert_eq!(foreign_keys(&violation_conn), initially_enabled);
    }
}

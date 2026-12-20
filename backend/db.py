import os
import sqlite3
from datetime import datetime, timedelta, timezone

_default_db = os.path.join(os.path.dirname(__file__), "foodbridge.db")
DB_PATH = os.environ.get("DB_PATH", _default_db)
os.makedirs(os.path.dirname(os.path.abspath(DB_PATH)), exist_ok=True)


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _column_exists(conn, table, column):
    cols = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return any(c["name"] == column for c in cols)


def init_db():
    conn = get_conn()
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            role TEXT NOT NULL DEFAULT 'admin',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS mbg_donors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            address TEXT NOT NULL,
            lat REAL NOT NULL,
            lon REAL NOT NULL,
            contact TEXT
        );

        CREATE TABLE IF NOT EXISTS recipients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            address TEXT NOT NULL,
            lat REAL NOT NULL,
            lon REAL NOT NULL,
            capacity INTEGER NOT NULL,
            need INTEGER NOT NULL,
            contact TEXT
        );

        CREATE TABLE IF NOT EXISTS tps_locations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            address TEXT NOT NULL,
            lat REAL NOT NULL,
            lon REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS food_surplus (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            donor_id INTEGER NOT NULL,
            food_name TEXT NOT NULL,
            portions INTEGER NOT NULL,
            production_time TEXT NOT NULL,
            expiry_time TEXT NOT NULL,
            lat REAL,
            lon REAL,
            eligibility TEXT,
            status TEXT NOT NULL DEFAULT 'PENDING',
            created_at TEXT NOT NULL,
            FOREIGN KEY (donor_id) REFERENCES mbg_donors(id)
        );

        CREATE TABLE IF NOT EXISTS pending_matching (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            food_id INTEGER NOT NULL UNIQUE,
            status TEXT NOT NULL DEFAULT 'READY_TO_MATCH',
            created_at TEXT NOT NULL,
            FOREIGN KEY (food_id) REFERENCES food_surplus(id)
        );

        CREATE TABLE IF NOT EXISTS distribution_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            food_id INTEGER NOT NULL,
            donor_id INTEGER NOT NULL,
            destination_type TEXT NOT NULL,
            destination_id INTEGER,
            destination_name TEXT,
            distance_km REAL,
            portions INTEGER NOT NULL,
            status TEXT NOT NULL,
            reason TEXT,
            scheduled_at TEXT,
            delivered_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (food_id) REFERENCES food_surplus(id),
            FOREIGN KEY (donor_id) REFERENCES mbg_donors(id)
        );
        """
    )

    # seed only when empty
    count = cur.execute("SELECT COUNT(*) AS c FROM mbg_donors").fetchone()["c"]
    if count == 0:
        _seed(cur)

    conn.commit()
    conn.close()


def _seed(cur):
    now = datetime.now(timezone.utc).isoformat()

    cur.executemany(
        "INSERT INTO users (name, email, role, created_at) VALUES (?, ?, ?, ?)",
        [
            ("Admin FoodBridge", "admin@foodbridge.id", "admin", now),
            ("Operator MBG", "operator@foodbridge.id", "operator", now),
        ],
    )

    # 3 MBG donors (Madiun area coordinates)
    cur.executemany(
        "INSERT INTO mbg_donors (name, address, lat, lon, contact) VALUES (?, ?, ?, ?, ?)",
        [
            ("MBG Madiun Kota", "Jl. Pahlawan No. 10, Madiun", -7.6298, 111.5239, "0812-1111-0001"),
            ("MBG Kartoharjo", "Jl. Letjen S. Parman, Madiun", -7.6155, 111.5335, "0812-1111-0002"),
            ("MBG Taman", "Jl. Raya Taman, Madiun", -7.6450, 111.5100, "0812-1111-0003"),
        ],
    )

    # 5 panti asuhan (capacity = max portions can take now, need = portions needed)
    cur.executemany(
        "INSERT INTO recipients (name, address, lat, lon, capacity, need, contact) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
            ("Panti Asuhan Bina Kasih", "Jl. Yos Sudarso 5, Madiun", -7.6325, 111.5180, 80, 60, "0813-2001"),
            ("Panti Asuhan Nur Hidayah", "Jl. Cokroaminoto 12, Madiun", -7.6200, 111.5280, 50, 45, "0813-2002"),
            ("Panti Asuhan Al-Ikhlas", "Jl. Diponegoro 30, Madiun", -7.6400, 111.5400, 120, 30, "0813-2003"),
            ("Panti Sosial Harapan", "Jl. Salak 8, Madiun", -7.6100, 111.5050, 40, 40, "0813-2004"),
            ("Lembaga Anak Mandiri", "Jl. Veteran 22, Madiun", -7.6500, 111.5300, 100, 80, "0813-2005"),
        ],
    )

    # 3 TPS
    cur.executemany(
        "INSERT INTO tps_locations (name, address, lat, lon) VALUES (?, ?, ?, ?)",
        [
            ("TPS Winongo", "Kel. Winongo, Madiun", -7.6355, 111.5120),
            ("TPS Klegen", "Kel. Klegen, Madiun", -7.6250, 111.5450),
            ("TPS Manisrejo", "Kel. Manisrejo, Madiun", -7.6550, 111.5200),
        ],
    )


def row_to_dict(row):
    if row is None:
        return None
    return dict(row)


def rows_to_dicts(rows):
    return [dict(r) for r in rows]

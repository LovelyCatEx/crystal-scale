import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { dataDir } from '@/common/paths';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS networks (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  cidr        TEXT NOT NULL UNIQUE,
  iface       TEXT NOT NULL UNIQUE,
  port        INTEGER NOT NULL UNIQUE,
  invite      TEXT NOT NULL UNIQUE,
  pubkey      TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  platform   TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  last_seen  INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
  id         TEXT PRIMARY KEY,
  network_id TEXT NOT NULL REFERENCES networks(id) ON DELETE CASCADE,
  device_id  TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  pubkey     TEXT NOT NULL,
  ip         TEXT NOT NULL,
  label      TEXT,
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (network_id, ip),
  UNIQUE (network_id, pubkey),
  UNIQUE (network_id, device_id)
);

CREATE TABLE IF NOT EXISTS accounts (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
`;

export function openDb(file?: string): Database {
  const target = file ?? path.join(dataDir(), 'crystal-scale.db');

  if (target !== ':memory:') {
    mkdirSync(path.dirname(target), { recursive: true });
  }

  const db = new Database(target, { create: true });
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);

  return db;
}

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
`;

export function openDb(file?: string): Database {
  const target = file ?? path.join(dataDir(), 'crystal-scale.db');

  if (target !== ':memory:') {
    mkdirSync(path.dirname(target), { recursive: true });
  }

  const db = new Database(target, { create: true });
  db.exec(SCHEMA);

  return db;
}

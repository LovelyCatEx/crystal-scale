import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

import { dataDir } from '@/common/paths';
import * as schema from '@/db/schema';

export type Db = BunSQLiteDatabase<typeof schema>;

/** 迁移目录里 drizzle 一定会写的那个文件(相对迁移目录)。 */
const MIGRATION_JOURNAL = 'meta/_journal.json';

/** 迁移目录名:`drizzle.config.ts` 的 `out` 最后一段。 */
const MIGRATIONS_DIR_NAME = 'drizzle';

/**
 * 迁移目录:dev 与产物各读一份。
 * dev 按模块位置解析,不依赖工作目录;产物从 `Bun.embeddedFiles` 反推,
 * 写死目录名会在 `--asset` 换写法后静默变成"没有迁移"。
 */
function migrationsFolder(): string | null {
  if (!Bun.isStandaloneExecutable) {
    return path.join(import.meta.dir, '../../drizzle');
  }

  const journal = Bun.embeddedFiles.find((file) =>
    (file as File).name.endsWith(`${MIGRATIONS_DIR_NAME}/${MIGRATION_JOURNAL}`),
  );

  if (journal === undefined) return null;

  const name = (journal as File).name;

  return `${import.meta.dir}/${name.slice(0, -(MIGRATION_JOURNAL.length + 1))}`;
}

/** 启动即把迁移执行到最新;迁移失败必须抛出,不能带着半旧的结构继续服务。 */
export function createDatabase(file?: string): Db {
  const target = file ?? path.join(dataDir(), 'crystal-scale.db');

  if (target !== ':memory:') {
    const dir = path.dirname(target);

    if (dir !== '.' && !existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }

  const client = new Database(target, { create: true });

  const db = drizzle(client, { schema });
  const folder = migrationsFolder();

  if (folder !== null) {
    migrate(db, { migrationsFolder: folder });
  }

  return db;
}

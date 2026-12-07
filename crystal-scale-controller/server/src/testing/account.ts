import type { Database } from 'bun:sqlite';

import { SESSION_COOKIE, createSession } from '@/auth/session';

/** 测试夹具:直接投放一个已登录账号,跳过口令校验路径。 */
export function seedAdmin(db: Database): string {
  const id = 'account-test';

  db.query('INSERT INTO accounts (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)')
    .run(id, 'admin', 'not-a-real-hash', Date.now());

  const { token } = createSession(db, id);

  return `${SESSION_COOKIE}=${token}`;
}

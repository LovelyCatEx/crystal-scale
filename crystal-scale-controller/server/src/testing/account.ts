import { SESSION_COOKIE, createSession } from '@/auth/session';
import type { Db } from '@/db/database';
import { accounts } from '@/db/schema';

/** 测试夹具:直接投放一个已登录账号,跳过口令校验路径。 */
export function seedAdmin(db: Db): string {
  const id = 'account-test';

  db.insert(accounts)
    .values({ id, username: 'admin', passwordHash: 'not-a-real-hash', createdAt: Date.now() })
    .run();

  const { token } = createSession(db, id);

  return `${SESSION_COOKIE}=${token}`;
}

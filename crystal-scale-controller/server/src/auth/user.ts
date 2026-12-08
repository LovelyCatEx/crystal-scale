import { eq } from 'drizzle-orm';

import { verifyToken } from '@/auth/jwt';
import type { Db } from '@/db/database';
import { accounts } from '@/db/schema';

export type AuthenticatedUser = {
  id: string;
  username: string;
};

/** 从 `Authorization: Bearer <jwt>` 解析账号;令牌无效或账号已删除时返回 null。 */
export async function currentUser(db: Db, request: Request): Promise<AuthenticatedUser | null> {
  const header = request.headers.get('authorization') ?? '';
  const prefix = 'Bearer ';

  if (!header.startsWith(prefix)) return null;

  const payload = await verifyToken(header.slice(prefix.length));

  if (payload === null) return null;

  const row = db
    .select({ id: accounts.id, username: accounts.username })
    .from(accounts)
    .where(eq(accounts.id, payload.accountId))
    .get();

  return row ?? null;
}

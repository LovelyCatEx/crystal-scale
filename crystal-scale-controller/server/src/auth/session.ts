import { and, eq, gt } from 'drizzle-orm';

import { hashToken, newToken } from '@/auth/token';
import type { Db } from '@/db/database';
import { type Account, accounts, sessions } from '@/db/schema';

export const SESSION_COOKIE = 'crystal_scale_session';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 会话一律服务端存储:令牌只落摘要,客户端只持有 Cookie。 */
export function createSession(db: Db, accountId: string): { token: string; maxAge: number } {
  const token = newToken();
  const now = Date.now();

  db.insert(sessions)
    .values({
      tokenHash: hashToken(token),
      accountId,
      expiresAt: now + SESSION_TTL_MS,
      createdAt: now,
    })
    .run();

  return { token, maxAge: Math.floor(SESSION_TTL_MS / 1000) };
}

export function destroySession(db: Db, token: string): void {
  db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token))).run();
}

export function readToken(request: Request): string | null {
  const header = request.headers.get('cookie');

  if (header === null) return null;

  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');

    if (name === SESSION_COOKIE) return rest.join('=');
  }

  return null;
}

export function currentAccount(db: Db, request: Request): Account | null {
  const token = readToken(request);

  if (token === null) return null;

  const row = db
    .select({
      id: accounts.id,
      username: accounts.username,
      passwordHash: accounts.passwordHash,
      createdAt: accounts.createdAt,
    })
    .from(sessions)
    .innerJoin(accounts, eq(accounts.id, sessions.accountId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, Date.now())))
    .get();

  return row ?? null;
}

export function sessionCookie(token: string, maxAge: number, secure: boolean): string {
  const attributes = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];

  if (secure) attributes.push('Secure');

  return attributes.join('; ');
}

export function clearedCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

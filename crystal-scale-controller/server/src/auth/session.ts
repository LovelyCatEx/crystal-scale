import type { Database } from 'bun:sqlite';

import { hashToken, newToken } from '@/auth/token';

export const SESSION_COOKIE = 'crystal_scale_session';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type AccountRow = {
  id: string;
  username: string;
  password_hash: string;
  created_at: number;
};

/** 会话一律服务端存储:令牌只落摘要,客户端只持有 Cookie。 */
export function createSession(
  db: Database,
  accountId: string,
): { token: string; maxAge: number } {
  const token = newToken();
  const now = Date.now();

  db.query(
    'INSERT INTO sessions (token_hash, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(hashToken(token), accountId, now + SESSION_TTL_MS, now);

  return { token, maxAge: Math.floor(SESSION_TTL_MS / 1000) };
}

export function destroySession(db: Database, token: string): void {
  db.query('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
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

export function currentAccount(db: Database, request: Request): AccountRow | null {
  const token = readToken(request);

  if (token === null) return null;

  return db
    .query(
      `SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), Date.now()) as AccountRow | null;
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

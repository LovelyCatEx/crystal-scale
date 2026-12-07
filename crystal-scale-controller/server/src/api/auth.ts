import type { Database } from 'bun:sqlite';
import { Elysia, t } from 'elysia';

import { newId } from '@/alloc/allocator';
import {
  type AccountRow,
  clearedCookie,
  createSession,
  currentAccount,
  destroySession,
  readToken,
  sessionCookie,
} from '@/auth/session';

type Deps = { db: Database };

function isSecure(request: Request): boolean {
  return new URL(request.url).protocol === 'https:';
}

function accountCount(db: Database): number {
  return (db.query('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }).n;
}

/**
 * 初始化、登录与登出。首次进入时前端据 `state.initialized` 决定是否走引导。
 * 初始化只在没有任何账号时可用;不做角色,登录即拥有全部管理权限。
 */
export function authApi({ db }: Deps) {
  const credentials = t.Object({
    username: t.String({ minLength: 1 }),
    password: t.String({ minLength: 1 }),
  });

  return new Elysia()
    .get('/api/auth/state', ({ request }) => ({
      initialized: accountCount(db) > 0,
      authenticated: currentAccount(db, request) !== null,
    }))
    .post(
      '/api/auth/init',
      async ({ body, request, set }) => {
        if (accountCount(db) > 0) {
          set.status = 409;

          return { message: 'already initialized' };
        }

        const id = newId();

        db.query(
          'INSERT INTO accounts (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)',
        ).run(id, body.username, await Bun.password.hash(body.password), Date.now());

        const { token, maxAge } = createSession(db, id);

        set.headers['set-cookie'] = sessionCookie(token, maxAge, isSecure(request));
        set.status = 201;

        return { username: body.username };
      },
      { body: credentials },
    )
    .post(
      '/api/auth/login',
      async ({ body, request, set }) => {
        const account = db
          .query('SELECT * FROM accounts WHERE username = ?')
          .get(body.username) as AccountRow | null;

        if (account === null || !(await Bun.password.verify(body.password, account.password_hash))) {
          set.status = 401;

          return { message: 'invalid credentials' };
        }

        const { token, maxAge } = createSession(db, account.id);

        set.headers['set-cookie'] = sessionCookie(token, maxAge, isSecure(request));

        return { username: account.username };
      },
      { body: credentials },
    )
    .post('/api/auth/logout', ({ request }) => {
      const token = readToken(request);

      if (token !== null) destroySession(db, token);

      return new Response(null, { status: 204, headers: { 'set-cookie': clearedCookie() } });
    });
}

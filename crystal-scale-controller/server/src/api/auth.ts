import { eq } from 'drizzle-orm';
import { Elysia, t } from 'elysia';

import { newId } from '@/alloc/allocator';
import {
  clearedCookie,
  createSession,
  currentAccount,
  destroySession,
  readToken,
  sessionCookie,
} from '@/auth/session';
import type { Db } from '@/db/database';
import { accounts } from '@/db/schema';

type Deps = { db: Db };

function isSecure(request: Request): boolean {
  return new URL(request.url).protocol === 'https:';
}

function accountCount(db: Db): number {
  return db.select({ id: accounts.id }).from(accounts).all().length;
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

        db.insert(accounts)
          .values({
            id,
            username: body.username,
            passwordHash: await Bun.password.hash(body.password),
            createdAt: Date.now(),
          })
          .run();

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
          .select()
          .from(accounts)
          .where(eq(accounts.username, body.username))
          .get();

        if (
          account === undefined ||
          !(await Bun.password.verify(body.password, account.passwordHash))
        ) {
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

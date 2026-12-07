import { eq } from 'drizzle-orm';
import { Elysia, t } from 'elysia';

import { newId } from '@/alloc/allocator';
import { authCheck, authDerive } from '@/auth/guard';
import { signToken } from '@/auth/jwt';
import type { Db } from '@/db/database';
import { accounts } from '@/db/schema';

type Deps = { db: Db };

function accountCount(db: Db): number {
  return db.select({ id: accounts.id }).from(accounts).all().length;
}

/**
 * 初始化、登录与当前身份。会话不落在服务端:登录返回 JWT,由前端持有并放入
 * `Authorization: Bearer`,服务端只验签。
 */
export function authApi({ db }: Deps) {
  const credentials = t.Object({
    username: t.String({ minLength: 1 }),
    password: t.String({ minLength: 1 }),
  });

  // 需要认证的路由单独一个实例,免守卫外溢到上面的公开接口
  const me = new Elysia()
    .derive(authDerive(db))
    .onBeforeHandle(authCheck)
    .get('/api/auth/me', ({ authenticatedUser }) =>
      authenticatedUser === null
        ? { message: 'unauthorized' }
        : { id: authenticatedUser.id, username: authenticatedUser.username },
    );

  return new Elysia()
    .get('/api/auth/state', () => ({ initialized: accountCount(db) > 0 }))
    .post(
      '/api/auth/init',
      async ({ body, set }) => {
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

        set.status = 201;

        return { token: await signToken({ accountId: id, username: body.username }) };
      },
      { body: credentials },
    )
    .post(
      '/api/auth/login',
      async ({ body, set }) => {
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

        return { token: await signToken({ accountId: account.id, username: account.username }) };
      },
      { body: credentials },
    )
    .use(me);
}

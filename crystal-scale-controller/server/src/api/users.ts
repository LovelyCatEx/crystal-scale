import { eq } from 'drizzle-orm';
import { Elysia, t } from 'elysia';

import { newId } from '@/alloc/allocator';
import { authCheck, authDerive } from '@/auth/guard';
import type { Db } from '@/db/database';
import { accounts, networks, userNetworks } from '@/db/schema';

type Deps = { db: Db };

/** 账号列表,并带上每个账号已加入的网络(由 members.user_id 汇总)。 */
export function usersApi({ db }: Deps) {
  return new Elysia()
    .derive(authDerive(db))
    .onBeforeHandle(authCheck)
    .get('/api/users', () => {
      const rows = db
        .select({ id: accounts.id, username: accounts.username, createdAt: accounts.createdAt })
        .from(accounts)
        .orderBy(accounts.createdAt, accounts.username)
        .all();

      const joined = new Map<string, { id: string; name: string }[]>();

      for (const link of db
        .select({ userId: userNetworks.userId, id: networks.id, name: networks.name })
        .from(userNetworks)
        .innerJoin(networks, eq(networks.id, userNetworks.networkId))
        .all()) {
        const list = joined.get(link.userId) ?? [];

        if (!list.some((entry) => entry.id === link.id)) {
          list.push({ id: link.id, name: link.name });
        }

        joined.set(link.userId, list);
      }

      return rows.map((row) => ({ ...row, networks: joined.get(row.id) ?? [] }));
    })
    .post(
      '/api/users',
      async ({ body, set }) => {
        const existing = db
          .select({ id: accounts.id })
          .from(accounts)
          .where(eq(accounts.username, body.username))
          .get();

        if (existing !== undefined) {
          set.status = 409;

          return { message: 'username already taken' };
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

        return { id, username: body.username, networks: [] };
      },
      {
        body: t.Object({
          username: t.String({ minLength: 1 }),
          password: t.String({ minLength: 1 }),
        }),
      },
    );
}

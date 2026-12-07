import { count, eq } from 'drizzle-orm';
import { Elysia, t } from 'elysia';

import { hubAddress, inviteCode, newId, nextCidr, nextPort } from '@/alloc/allocator';
import { requireAdmin } from '@/auth/guard';
import type { Db } from '@/db/database';
import { members, networks } from '@/db/schema';
import type { Runner, SpawnDaemon } from '@/wg/exec';
import { createKeyPair, createWg } from '@/wg/manager';

type Deps = { db: Db; run: Runner; daemon: SpawnDaemon; platform?: string };

/** 对外不返回 hub 私钥。 */
const publicColumns = {
  id: networks.id,
  name: networks.name,
  cidr: networks.cidr,
  iface: networks.iface,
  port: networks.port,
  invite: networks.invite,
  pubkey: networks.pubkey,
  createdAt: networks.createdAt,
};

export function networksApi({ db, run, daemon, platform }: Deps) {
  const wg = createWg(run, daemon, platform);

  return new Elysia()
    .onBeforeHandle(requireAdmin(db))
    .get('/api/networks', () => {
      const rows = db
        .select(publicColumns)
        .from(networks)
        .orderBy(networks.createdAt, networks.port)
        .all();
      const totals = new Map(
        db
          .select({ networkId: members.networkId, total: count() })
          .from(members)
          .groupBy(members.networkId)
          .all()
          .map((row) => [row.networkId, row.total]),
      );

      return rows.map((row) => ({ ...row, memberCount: totals.get(row.id) ?? 0 }));
    })
    .post(
      '/api/networks',
      async ({ body, set }) => {
        const rows = db.select({ cidr: networks.cidr, port: networks.port }).from(networks).all();

        const cidr = nextCidr(rows.map((row) => row.cidr));
        const port = nextPort(rows.map((row) => row.port));
        const id = newId();
        const address = hubAddress(cidr);
        const { privateKey, pubkey } = await createKeyPair(run);

        // Linux 用期望名;macOS 由 wireguard-go 分配,实际名取自返回值
        const iface = await wg.up({ name: `wg-${id}`, address, port, privateKey });

        try {
          db.insert(networks)
            .values({
              id,
              name: body.name,
              cidr,
              iface,
              port,
              invite: inviteCode(),
              pubkey,
              privateKey,
              createdAt: Date.now(),
            })
            .run();
        } catch (error) {
          await wg.down(iface);

          throw error;
        }

        set.status = 201;

        return {
          ...db.select(publicColumns).from(networks).where(eq(networks.id, id)).get(),
          memberCount: 0,
        };
      },
      { body: t.Object({ name: t.String({ minLength: 1 }) }) },
    )
    .post('/api/networks/:id/invite/reset', ({ params, set }) => {
      const row = db
        .select({ id: networks.id })
        .from(networks)
        .where(eq(networks.id, params.id))
        .get();

      if (row === undefined) {
        set.status = 404;

        return { message: 'network not found' };
      }

      const invite = inviteCode();

      db.update(networks).set({ invite }).where(eq(networks.id, params.id)).run();

      return { invite };
    })
    .delete('/api/networks/:id', async ({ params, set }) => {
      const row = db
        .select({ iface: networks.iface })
        .from(networks)
        .where(eq(networks.id, params.id))
        .get();

      if (row === undefined) {
        set.status = 404;

        return { message: 'network not found' };
      }

      await wg.down(row.iface);
      // 不建外键:先清掉引用该网络的行,再删网络本身
      db.delete(members).where(eq(members.networkId, params.id)).run();
      db.delete(networks).where(eq(networks.id, params.id)).run();

      return new Response(null, { status: 204 });
    });
}

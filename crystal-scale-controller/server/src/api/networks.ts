import { and, count, eq } from 'drizzle-orm';import { Elysia, t } from 'elysia';

import { hubAddress, inviteCode, newId, nextCidr, nextPort } from '@/alloc/allocator';
import { authCheck, authDerive } from '@/auth/guard';
import type { Db } from '@/db/database';
import { members, networks, userNetworks } from '@/db/schema';
import { syncFromDb, type Forwarding } from '@/net/forwarding';
import type { Runner, SpawnDaemon } from '@/wg/exec';
import { createKeyPair, createWg, type Wg } from '@/wg/manager';

type Deps = {
  db: Db;
  run: Runner;
  daemon: SpawnDaemon;
  platform?: string;
  wg?: Wg;
  forwarding?: Forwarding;
};

/** 对外响应不包含 hub 私钥。 */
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

export function networksApi({ db, run, daemon, platform, wg: shared, forwarding }: Deps) {
  // 启动时可能已重建网卡:复用传入的实例,才能识别其持有的守护进程
  const wg = shared ?? createWg(run, daemon, platform);

  /**
   * 网络增删后重建转发规则。规则与网络记录不一致时成员互访失效,
   * 但不回滚已完成的变更:重启控制平面会重新同步。
   */
  async function syncForwarding(): Promise<void> {
    if (forwarding === undefined) return;

    try {
      await syncFromDb(db, forwarding);
    } catch (error) {
      console.error('failed to sync forwarding rules:', error);
    }
  }

  /** 每个网络加入的账号数,与设备数分开统计。 */
  function joinedTotals(): Map<string, number> {
    return new Map(
      db
        .select({ networkId: userNetworks.networkId, total: count() })
        .from(userNetworks)
        .groupBy(userNetworks.networkId)
        .all()
        .map((row) => [row.networkId, row.total]),
    );
  }

  return new Elysia()
    .derive(authDerive(db))
    .onBeforeHandle(authCheck)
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
      const joiners = joinedTotals();

      return rows.map((row) => ({
        ...row,
        memberCount: totals.get(row.id) ?? 0,
        userCount: joiners.get(row.id) ?? 0,
      }));
    })
    .get('/api/networks/joined', ({ authenticatedUser }) => {
      if (authenticatedUser === null) return [];

      const rows = db
        .select({ ...publicColumns, joinedAt: userNetworks.createdAt })
        .from(userNetworks)
        .innerJoin(networks, eq(networks.id, userNetworks.networkId))
        .where(eq(userNetworks.userId, authenticatedUser.id))
        .orderBy(userNetworks.createdAt)
        .all();
      const totals = new Map(
        db
          .select({ networkId: members.networkId, total: count() })
          .from(members)
          .groupBy(members.networkId)
          .all()
          .map((row) => [row.networkId, row.total]),
      );
      const joiners = joinedTotals();

      return rows.map((row) => ({
        ...row,
        memberCount: totals.get(row.id) ?? 0,
        userCount: joiners.get(row.id) ?? 0,
      }));
    })
    .post(
      '/api/networks/join',
      ({ body, authenticatedUser, set }) => {
        if (authenticatedUser === null) {
          set.status = 401;

          return { message: 'unauthorized' };
        }

        const network = db
          .select()
          .from(networks)
          .where(eq(networks.invite, body.invite))
          .get();

        if (network === undefined) {
          set.status = 404;

          return { message: 'invite not found' };
        }

        const existing = db
          .select({ userId: userNetworks.userId })
          .from(userNetworks)
          .where(
            and(
              eq(userNetworks.userId, authenticatedUser.id),
              eq(userNetworks.networkId, network.id),
            ),
          )
          .get();

        if (existing === undefined) {
          db.insert(userNetworks)
            .values({
              userId: authenticatedUser.id,
              networkId: network.id,
              createdAt: Date.now(),
            })
            .run();
          set.status = 201;
        }

        return {
          id: network.id,
          name: network.name,
          cidr: network.cidr,
          port: network.port,
        };
      },
      { body: t.Object({ invite: t.String({ minLength: 1 }) }) },
    )
    .post(
      '/api/networks',
      async ({ body, set }) => {
        const rows = db.select({ cidr: networks.cidr, port: networks.port }).from(networks).all();

        const cidr = nextCidr(rows.map((row) => row.cidr));
        const port = nextPort(rows.map((row) => row.port));
        const id = newId();
        const address = hubAddress(cidr);
        const { privateKey, pubkey } = await createKeyPair(run);

        // Linux 采用预期名称;macOS 由 wireguard-go 分配,实际名称取自返回值
        const iface = await wg.up({ name: `wg-${id}`, address, cidr, port, privateKey });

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

        await syncForwarding();

        return {
          ...db.select(publicColumns).from(networks).where(eq(networks.id, id)).get(),
          memberCount: 0,
          userCount: 0,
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
      // 不使用外键:先删除引用该网络的成员行,再删除网络记录
      db.delete(members).where(eq(members.networkId, params.id)).run();
      db.delete(networks).where(eq(networks.id, params.id)).run();

      await syncForwarding();

      return new Response(null, { status: 204 });
    });
}

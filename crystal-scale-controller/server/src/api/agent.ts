import { and, eq } from 'drizzle-orm';
import { Elysia, t } from 'elysia';

import { newId, nextMemberIp } from '@/alloc/allocator';
import { hashToken, newToken } from '@/auth/token';
import type { Db } from '@/db/database';
import { accounts, type Device, devices, members, networks, userNetworks } from '@/db/schema';
import type { Runner, SpawnDaemon } from '@/wg/exec';
import { createWg, type Wg } from '@/wg/manager';

type Deps = { db: Db; run: Runner; daemon: SpawnDaemon; platform?: string; wg?: Wg };

/** 账号已加入的网络,以及本设备是否已挂载该网络。 */
type JoinedNetwork = {
  networkId: string;
  name: string;
  cidr: string;
  attached: boolean;
};

/** 令牌仅以摘要形式落库,明文只在注册响应中出现一次。 */
function authenticate(db: Db, request: Request): Device | null {
  const header = request.headers.get('authorization') ?? '';
  const prefix = 'Bearer ';

  if (!header.startsWith(prefix)) return null;

  const token = header.slice(prefix.length);

  if (token === '') return null;

  return db.select().from(devices).where(eq(devices.tokenHash, hashToken(token))).get() ?? null;
}

export function agentApi({ db, run, daemon, platform, wg: shared }: Deps) {
  const wg = shared ?? createWg(run, daemon, platform);

  function joinedNetworks(userId: string | null, deviceId: string): JoinedNetwork[] {
    if (userId === null) return [];

    const joined = db
      .select({ id: networks.id, name: networks.name, cidr: networks.cidr })
      .from(userNetworks)
      .innerJoin(networks, eq(networks.id, userNetworks.networkId))
      .where(eq(userNetworks.userId, userId))
      .orderBy(networks.createdAt, networks.port)
      .all();
    const attached = new Set(
      db
        .select({ networkId: members.networkId })
        .from(members)
        .where(eq(members.deviceId, deviceId))
        .all()
        .map((row) => row.networkId),
    );

    return joined.map((row) => ({
      networkId: row.id,
      name: row.name,
      cidr: row.cidr,
      attached: attached.has(row.id),
    }));
  }

  return new Elysia()
    .post(
      '/api/register',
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

        // 携带邀请码时,等同网页上的“加入该网络”。
        if (body.invite !== undefined) {
          const target = db
            .select({ id: networks.id })
            .from(networks)
            .where(eq(networks.invite, body.invite))
            .get();

          if (target === undefined) {
            set.status = 404;

            return { message: 'invite not found' };
          }

          db.insert(userNetworks)
            .values({ userId: account.id, networkId: target.id, createdAt: Date.now() })
            .onConflictDoNothing()
            .run();
        }

        const token = newToken();
        const now = Date.now();
        const known =
          body.deviceId === undefined
            ? undefined
            : db.select().from(devices).where(eq(devices.id, body.deviceId)).get();
        const deviceId = known?.id ?? newId();

        if (known === undefined) {
          db.insert(devices)
            .values({
              id: deviceId,
              userId: account.id,
              name: body.deviceName,
              platform: body.platform,
              tokenHash: hashToken(token),
              lastSeen: now,
              createdAt: now,
            })
            .run();
        } else {
          db.update(devices)
            .set({
              userId: account.id,
              name: body.deviceName,
              platform: body.platform,
              tokenHash: hashToken(token),
              lastSeen: now,
            })
            .where(eq(devices.id, deviceId))
            .run();
        }

        return { deviceId, token, networks: joinedNetworks(account.id, deviceId) };
      },
      {
        body: t.Object({
          username: t.String({ minLength: 1 }),
          password: t.String({ minLength: 1 }),
          deviceName: t.String({ minLength: 1 }),
          platform: t.String({ minLength: 1 }),
          deviceId: t.Optional(t.String({ minLength: 1 })),
          invite: t.Optional(t.String({ minLength: 1 })),
        }),
      },
    )
    .get('/api/agent/networks', ({ request, set }) => {
      const device = authenticate(db, request);

      if (device === null) {
        set.status = 401;

        return { message: 'unauthorized' };
      }

      return { deviceId: device.id, networks: joinedNetworks(device.userId, device.id) };
    })
    .post(
      '/api/agent/attach',
      async ({ body, request, set }) => {
        const device = authenticate(db, request);

        if (device === null) {
          set.status = 401;

          return { message: 'unauthorized' };
        }

        if (device.userId === null) {
          set.status = 403;

          return { message: 'device is not bound to an account' };
        }

        const network = db
          .select()
          .from(networks)
          .where(eq(networks.id, body.networkId))
          .get();

        if (network === undefined) {
          set.status = 404;

          return { message: 'network not found' };
        }

        const joined = db
          .select({ userId: userNetworks.userId })
          .from(userNetworks)
          .where(
            and(
              eq(userNetworks.userId, device.userId),
              eq(userNetworks.networkId, network.id),
            ),
          )
          .get();

        if (joined === undefined) {
          set.status = 404;

          return { message: 'network not joined' };
        }

        const existing = db
          .select()
          .from(members)
          .where(and(eq(members.networkId, network.id), eq(members.deviceId, device.id)))
          .get();

        // 已挂载:仅在公钥变更时替换 peer,地址保持不变。
        if (existing !== undefined) {
          if (existing.pubkey !== body.pubkey) {
            await wg.removePeer(network.iface, existing.pubkey);
            await wg.addPeer(network.iface, body.pubkey, existing.ip);
            db.update(members)
              .set({ pubkey: body.pubkey, userId: device.userId })
              .where(eq(members.id, existing.id))
              .run();
          }

          return { ip: existing.ip };
        }

        const used = db
          .select({ ip: members.ip })
          .from(members)
          .where(eq(members.networkId, network.id))
          .all()
          .map((row) => row.ip);
        const ip = nextMemberIp(network.cidr, used);

        await wg.addPeer(network.iface, body.pubkey, ip);

        try {
          db.insert(members)
            .values({
              id: newId(),
              networkId: network.id,
              deviceId: device.id,
              userId: device.userId,
              pubkey: body.pubkey,
              ip,
              label: device.name,
              enabled: true,
              createdAt: Date.now(),
            })
            .run();
        } catch (error) {
          await wg.removePeer(network.iface, body.pubkey);

          throw error;
        }

        return { ip };
      },
      {
        body: t.Object({
          networkId: t.String({ minLength: 1 }),
          pubkey: t.String({ minLength: 1 }),
        }),
      },
    )
    .get('/api/agent/config', ({ request, set }) => {
      const device = authenticate(db, request);

      if (device === null) {
        set.status = 401;

        return { message: 'unauthorized' };
      }

      // hub 地址取自本次请求的主机名:请求方可访问该主机名,即可用同一主机名连接隧道端口。
      const host = new URL(request.url).hostname;
      const rows = db
        .select({
          ip: members.ip,
          networkId: networks.id,
          cidr: networks.cidr,
          port: networks.port,
          pubkey: networks.pubkey,
        })
        .from(members)
        .innerJoin(networks, eq(networks.id, members.networkId))
        // 账号退出网络后,设备随之停止接入。
        .innerJoin(
          userNetworks,
          and(
            eq(userNetworks.networkId, members.networkId),
            eq(userNetworks.userId, members.userId),
          ),
        )
        .where(and(eq(members.deviceId, device.id), eq(members.enabled, true)))
        .orderBy(networks.createdAt, networks.port)
        .all();

      return {
        deviceId: device.id,
        networks: rows.map((row) => ({
          networkId: row.networkId,
          address: `${row.ip}/32`,
          cidr: row.cidr,
          hub: { endpoint: `${host}:${row.port}`, pubkey: row.pubkey },
        })),
      };
    })
    .post('/api/agent/heartbeat', ({ request, set }) => {
      const device = authenticate(db, request);

      if (device === null) {
        set.status = 401;

        return { message: 'unauthorized' };
      }

      db.update(devices).set({ lastSeen: Date.now() }).where(eq(devices.id, device.id)).run();

      return new Response(null, { status: 204 });
    });
}

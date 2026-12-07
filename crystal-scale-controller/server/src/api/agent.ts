import { and, eq } from 'drizzle-orm';
import { Elysia, t } from 'elysia';

import { newId, nextMemberIp } from '@/alloc/allocator';
import { hashToken, newToken } from '@/auth/token';
import type { Db } from '@/db/database';
import { type Device, devices, members, networks } from '@/db/schema';
import type { Runner, SpawnDaemon } from '@/wg/exec';
import { createWg } from '@/wg/manager';

type Deps = { db: Db; run: Runner; daemon: SpawnDaemon; platform?: string };

/** 令牌只以摘要形式落库,明文仅在注册响应里出现。 */
function authenticate(db: Db, request: Request): Device | null {
  const header = request.headers.get('authorization') ?? '';
  const prefix = 'Bearer ';

  if (!header.startsWith(prefix)) return null;

  const token = header.slice(prefix.length);

  if (token === '') return null;

  return db.select().from(devices).where(eq(devices.tokenHash, hashToken(token))).get() ?? null;
}

export function agentApi({ db, run, daemon, platform }: Deps) {
  const wg = createWg(run, daemon, platform);

  return new Elysia()
    .post(
      '/api/register',
      async ({ body, set }) => {
        const network = db
          .select()
          .from(networks)
          .where(eq(networks.invite, body.invite))
          .get();

        if (network === undefined) {
          set.status = 404;

          return { message: 'invite not found' };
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
              name: body.deviceName,
              platform: body.platform,
              tokenHash: hashToken(token),
              lastSeen: now,
            })
            .where(eq(devices.id, deviceId))
            .run();
        }

        const existing = db
          .select()
          .from(members)
          .where(and(eq(members.networkId, network.id), eq(members.deviceId, deviceId)))
          .get();

        // 重新注册:同一设备换密钥时,先摘旧 peer 再挂新的,虚拟 IP 保持不变。
        if (existing !== undefined) {
          if (existing.pubkey !== body.pubkey) {
            await wg.removePeer(network.iface, existing.pubkey);
            await wg.addPeer(network.iface, body.pubkey, existing.ip);
            db.update(members).set({ pubkey: body.pubkey }).where(eq(members.id, existing.id)).run();
          }

          return { deviceId, token, networkId: network.id, ip: existing.ip };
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
              deviceId,
              pubkey: body.pubkey,
              ip,
              label: body.deviceName,
              enabled: true,
              createdAt: now,
            })
            .run();
        } catch (error) {
          await wg.removePeer(network.iface, body.pubkey);

          throw error;
        }

        set.status = 201;

        return { deviceId, token, networkId: network.id, ip };
      },
      {
        body: t.Object({
          invite: t.String({ minLength: 1 }),
          pubkey: t.String({ minLength: 1 }),
          deviceName: t.String({ minLength: 1 }),
          platform: t.String({ minLength: 1 }),
          deviceId: t.Optional(t.String({ minLength: 1 })),
        }),
      },
    )
    .get('/api/agent/config', ({ request, set }) => {
      const device = authenticate(db, request);

      if (device === null) {
        set.status = 401;

        return { message: 'unauthorized' };
      }

      // hub 地址取自本次请求的主机名:接入方既然能到这里,就能用同一主机名连隧道端口。
      const host = new URL(request.url).hostname;
      const rows = db
        .select({
          ip: members.ip,
          networkId: networks.id,
          iface: networks.iface,
          port: networks.port,
          pubkey: networks.pubkey,
        })
        .from(members)
        .innerJoin(networks, eq(networks.id, members.networkId))
        .where(and(eq(members.deviceId, device.id), eq(members.enabled, true)))
        .orderBy(networks.createdAt, networks.port)
        .all();

      return {
        deviceId: device.id,
        networks: rows.map((row) => ({
          networkId: row.networkId,
          iface: row.iface,
          address: `${row.ip}/32`,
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

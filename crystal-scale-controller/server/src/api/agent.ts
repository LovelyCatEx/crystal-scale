import type { Database } from 'bun:sqlite';
import { Elysia, t } from 'elysia';

import { newId, nextMemberIp } from '@/alloc/allocator';
import { hashToken, newToken } from '@/auth/token';
import type { Runner } from '@/wg/exec';
import { createWg } from '@/wg/manager';

type Deps = { db: Database; run: Runner };

type DeviceRow = {
  id: string;
  name: string;
  platform: string;
  token_hash: string;
  last_seen: number | null;
  created_at: number;
};

type NetworkRow = {
  id: string;
  iface: string;
  cidr: string;
  port: number;
  pubkey: string;
};

type MemberRow = {
  id: string;
  network_id: string;
  device_id: string;
  pubkey: string;
  ip: string;
};

type ConfigRow = {
  ip: string;
  network_id: string;
  iface: string;
  port: number;
  pubkey: string;
};

/** 令牌只以摘要形式落库,明文仅在注册响应里出现。 */
function authenticate(db: Database, request: Request): DeviceRow | null {
  const header = request.headers.get('authorization') ?? '';
  const prefix = 'Bearer ';

  if (!header.startsWith(prefix)) return null;

  const token = header.slice(prefix.length);

  if (token === '') return null;

  return db.query('SELECT * FROM devices WHERE token_hash = ?').get(hashToken(token)) as
    | DeviceRow
    | null;
}

export function agentApi({ db, run }: Deps) {
  const wg = createWg(run);

  return new Elysia()
    .post(
      '/api/register',
      async ({ body, set }) => {
        const network = db.query('SELECT * FROM networks WHERE invite = ?').get(body.invite) as
          | NetworkRow
          | null;

        if (network === null) {
          set.status = 404;

          return { message: 'invite not found' };
        }

        const token = newToken();
        const now = Date.now();
        const known =
          body.deviceId === undefined
            ? null
            : (db.query('SELECT * FROM devices WHERE id = ?').get(body.deviceId) as
                | DeviceRow
                | null);
        const deviceId = known?.id ?? newId();

        if (known === null) {
          db.query(
            `INSERT INTO devices (id, name, platform, token_hash, last_seen, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(deviceId, body.deviceName, body.platform, hashToken(token), now, now);
        } else {
          db.query(
            'UPDATE devices SET name = ?, platform = ?, token_hash = ?, last_seen = ? WHERE id = ?',
          ).run(body.deviceName, body.platform, hashToken(token), now, deviceId);
        }

        const existing = db
          .query('SELECT * FROM members WHERE network_id = ? AND device_id = ?')
          .get(network.id, deviceId) as MemberRow | null;

        // 重新注册:同一设备换密钥时,先摘旧 peer 再挂新的,虚拟 IP 保持不变。
        if (existing !== null) {
          if (existing.pubkey !== body.pubkey) {
            await wg.removePeer(network.iface, existing.pubkey);
            await wg.addPeer(network.iface, body.pubkey, existing.ip);
            db.query('UPDATE members SET pubkey = ? WHERE id = ?').run(body.pubkey, existing.id);
          }

          return { deviceId, token, networkId: network.id, ip: existing.ip };
        }

        const used = (
          db.query('SELECT ip FROM members WHERE network_id = ?').all(network.id) as {
            ip: string;
          }[]
        ).map((row) => row.ip);
        const ip = nextMemberIp(network.cidr, used);

        await wg.addPeer(network.iface, body.pubkey, ip);

        try {
          db.query(
            `INSERT INTO members (id, network_id, device_id, pubkey, ip, label, enabled, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
          ).run(newId(), network.id, deviceId, body.pubkey, ip, body.deviceName, now);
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
        .query(
          `SELECT m.ip AS ip, n.id AS network_id, n.iface AS iface, n.port AS port, n.pubkey AS pubkey
           FROM members m JOIN networks n ON n.id = m.network_id
           WHERE m.device_id = ? AND m.enabled = 1
           ORDER BY n.created_at`,
        )
        .all(device.id) as ConfigRow[];

      return {
        deviceId: device.id,
        networks: rows.map((row) => ({
          networkId: row.network_id,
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

      db.query('UPDATE devices SET last_seen = ? WHERE id = ?').run(Date.now(), device.id);

      return new Response(null, { status: 204 });
    });
}

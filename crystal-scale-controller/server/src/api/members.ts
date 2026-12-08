import { eq } from 'drizzle-orm';
import { Elysia } from 'elysia';

import { authCheck, authDerive } from '@/auth/guard';
import type { Db } from '@/db/database';
import { devices, members, networks } from '@/db/schema';
import type { Runner, SpawnDaemon } from '@/wg/exec';
import { createWg, type Wg } from '@/wg/manager';

type Deps = { db: Db; run: Runner; daemon: SpawnDaemon; platform?: string; wg?: Wg };

export function membersApi({ db, run, daemon, platform, wg: shared }: Deps) {
  const wg = shared ?? createWg(run, daemon, platform);

  return new Elysia()
    .derive(authDerive(db))
    .onBeforeHandle(authCheck)
    .get('/api/networks/:id/members', ({ params, set }) => {
      const network = db
        .select({ id: networks.id })
        .from(networks)
        .where(eq(networks.id, params.id))
        .get();

      if (network === undefined) {
        set.status = 404;

        return { message: 'network not found' };
      }

      return db
        .select({
          id: members.id,
          networkId: members.networkId,
          deviceId: members.deviceId,
          ip: members.ip,
          label: members.label,
          enabled: members.enabled,
          createdAt: members.createdAt,
          deviceName: devices.name,
          platform: devices.platform,
        })
        .from(members)
        .innerJoin(devices, eq(devices.id, members.deviceId))
        .where(eq(members.networkId, params.id))
        .orderBy(members.createdAt, members.ip)
        .all();
    })
    .delete('/api/members/:id', async ({ params, set }) => {
      const row = db
        .select({ pubkey: members.pubkey, iface: networks.iface })
        .from(members)
        .innerJoin(networks, eq(networks.id, members.networkId))
        .where(eq(members.id, params.id))
        .get();

      if (row === undefined) {
        set.status = 404;

        return { message: 'member not found' };
      }

      await wg.removePeer(row.iface, row.pubkey);
      db.delete(members).where(eq(members.id, params.id)).run();

      return new Response(null, { status: 204 });
    });
}

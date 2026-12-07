import type { Database } from 'bun:sqlite';
import { Elysia } from 'elysia';

import { requireAdmin } from '@/auth/guard';
import type { Runner } from '@/wg/exec';
import { createWg } from '@/wg/manager';

type Deps = { db: Database; run: Runner };

type MemberRow = {
  id: string;
  network_id: string;
  device_id: string;
  pubkey: string;
  ip: string;
  label: string | null;
  enabled: number;
  created_at: number;
};

export function membersApi({ db, run }: Deps) {
  const wg = createWg(run);

  return new Elysia()
    .onBeforeHandle(requireAdmin(db))
    .get('/api/networks/:id/members', ({ params, set }) => {
      const network = db.query('SELECT id FROM networks WHERE id = ?').get(params.id);

      if (network === null) {
        set.status = 404;

        return { message: 'network not found' };
      }

      return db
        .query(
          `SELECT m.id, m.network_id, m.device_id, m.ip, m.label, m.enabled, m.created_at,
                  d.name AS device_name, d.platform
           FROM members m JOIN devices d ON d.id = m.device_id
           WHERE m.network_id = ? ORDER BY m.created_at`,
        )
        .all(params.id);
    })
    .delete('/api/members/:id', async ({ params, set }) => {
      const row = db
        .query(
          `SELECT m.*, n.iface AS iface
           FROM members m JOIN networks n ON n.id = m.network_id
           WHERE m.id = ?`,
        )
        .get(params.id) as (MemberRow & { iface: string }) | null;

      if (row === null) {
        set.status = 404;

        return { message: 'member not found' };
      }

      await wg.removePeer(row.iface, row.pubkey);
      db.query('DELETE FROM members WHERE id = ?').run(params.id);

      return new Response(null, { status: 204 });
    });
}

import type { Database } from 'bun:sqlite';
import { Elysia, t } from 'elysia';

import { hubAddress, inviteCode, newId, nextCidr, nextPort } from '@/alloc/allocator';
import { requireAdmin } from '@/auth/guard';
import type { Runner } from '@/wg/exec';
import { createKeyPair, createWg } from '@/wg/manager';

type Deps = { db: Database; run: Runner };

type NetworkRow = {
  id: string;
  name: string;
  cidr: string;
  iface: string;
  port: number;
  invite: string;
  pubkey: string;
  private_key: string;
  created_at: number;
};

/** 对外不返回 hub 私钥。 */
function present(row: NetworkRow) {
  const { private_key: _privateKey, ...rest } = row;

  return rest;
}

export function networksApi({ db, run }: Deps) {
  const wg = createWg(run);

  return new Elysia()
    .onBeforeHandle(requireAdmin(db))
    .get('/api/networks', () =>
      (db.query('SELECT * FROM networks ORDER BY created_at').all() as NetworkRow[]).map(present),
    )
    .post(
      '/api/networks',
      async ({ body, set }) => {
        const rows = db.query('SELECT cidr, port FROM networks').all() as {
          cidr: string;
          port: number;
        }[];

        const cidr = nextCidr(rows.map((row) => row.cidr));
        const port = nextPort(rows.map((row) => row.port));
        const id = newId();
        const iface = `wg-${id}`;
        const address = hubAddress(cidr);
        const { privateKey, pubkey } = await createKeyPair(run);

        await wg.up({ iface, address, port, privateKey });

        try {
          db.query(
            `INSERT INTO networks (id, name, cidr, iface, port, invite, pubkey, private_key, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(id, body.name, cidr, iface, port, inviteCode(), pubkey, privateKey, Date.now());
        } catch (error) {
          await wg.down(iface);
          throw error;
        }

        set.status = 201;

        return present(
          db.query('SELECT * FROM networks WHERE id = ?').get(id) as NetworkRow,
        );
      },
      { body: t.Object({ name: t.String({ minLength: 1 }) }) },
    )
    .delete('/api/networks/:id', async ({ params, set }) => {
      const row = db.query('SELECT * FROM networks WHERE id = ?').get(params.id) as
        | NetworkRow
        | null;

      if (row === null) {
        set.status = 404;

        return { message: 'network not found' };
      }

      await wg.down(row.iface);
      db.query('DELETE FROM networks WHERE id = ?').run(params.id);

      return new Response(null, { status: 204 });
    });
}

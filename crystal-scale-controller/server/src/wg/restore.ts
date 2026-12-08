import { eq } from 'drizzle-orm';

import { hubAddress } from '@/alloc/allocator';
import type { Db } from '@/db/database';
import { members, networks } from '@/db/schema';
import type { Wg } from '@/wg/manager';

/**
 * 重建缺失的网卡。
 *
 * macOS 的接口由 `wireguard-go` 进程持有,控制平面重启后随之消失,而 `networks.iface`
 * 仍为旧值。此处按需重建:Linux 沿用 `wg-<id>`,macOS 接受新分配的 `utunN` 并回写,
 * 随后补齐该网络全部启用的成员。
 *
 * 返回被重建的网络名称。
 */
export async function restoreInterfaces(db: Db, wg: Wg): Promise<string[]> {
  const existing = new Set(await wg.interfaces());
  const restored: string[] = [];

  for (const network of db.select().from(networks).all()) {
    if (existing.has(network.iface)) continue;

    const iface = await wg.up({
      name: `wg-${network.id}`,
      address: hubAddress(network.cidr),
      cidr: network.cidr,
      port: network.port,
      privateKey: network.privateKey,
    });

    if (iface !== network.iface) {
      db.update(networks).set({ iface }).where(eq(networks.id, network.id)).run();
    }

    const peers = db
      .select()
      .from(members)
      .where(eq(members.networkId, network.id))
      .all()
      .filter((member) => member.enabled);

    for (const member of peers) {
      await wg.addPeer(iface, member.pubkey, member.ip);
    }

    restored.push(network.name);
  }

  return restored;
}

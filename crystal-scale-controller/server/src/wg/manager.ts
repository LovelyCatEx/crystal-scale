import { randomBytes } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { Runner } from '@/wg/exec';

export type InterfaceSpec = {
  iface: string;
  /** hub 在该网络里的地址,不带掩码 */
  address: string;
  port: number;
  privateKey: string;
};

/** `wg set ... private-key` 只收文件路径,所以密钥要短暂落盘(0600),用完即删。 */
async function withKeyFile<T>(key: string, use: (file: string) => Promise<T>): Promise<T> {
  const file = path.join(os.tmpdir(), `crystal-scale-${randomBytes(4).toString('hex')}.key`);

  await writeFile(file, key, { mode: 0o600 });

  try {
    return await use(file);
  } finally {
    await rm(file, { force: true });
  }
}

/** hub 的密钥对由服务器的 `wg` 生成,私钥留在服务器,不对外。 */
export async function createKeyPair(
  run: Runner,
): Promise<{ privateKey: string; pubkey: string }> {
  const privateKey = (await run(['wg', 'genkey'])).trim();
  const pubkey = (await run(['wg', 'pubkey'], privateKey)).trim();

  return { privateKey, pubkey };
}

export function createWg(run: Runner) {
  return {
    /** 动态建接口:不留 `/etc/wireguard/*.conf`,网络数量可变。 */
    async up(spec: InterfaceSpec): Promise<void> {
      await run(['ip', 'link', 'add', spec.iface, 'type', 'wireguard']);

      await withKeyFile(spec.privateKey, async (file) => {
        await run([
          'wg',
          'set',
          spec.iface,
          'private-key',
          file,
          'listen-port',
          String(spec.port),
        ]);
      });

      await run(['ip', 'addr', 'add', `${spec.address}/24`, 'dev', spec.iface]);
      await run(['ip', 'link', 'set', spec.iface, 'up']);
    },

    async down(iface: string): Promise<void> {
      await run(['ip', 'link', 'del', iface]);
    },

    /** 加成员用 `wg set`:down/up 会踢掉该网络所有人的连接。 */
    async addPeer(iface: string, pubkey: string, ip: string): Promise<void> {
      await run(['wg', 'set', iface, 'peer', pubkey, 'allowed-ips', `${ip}/32`]);
    },

    async removePeer(iface: string, pubkey: string): Promise<void> {
      await run(['wg', 'set', iface, 'peer', pubkey, 'remove']);
    },
  };
}

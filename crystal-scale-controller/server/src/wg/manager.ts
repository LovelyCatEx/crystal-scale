import { randomBytes } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { Daemon, Runner, SpawnDaemon } from '@/wg/exec';

export type InterfaceSpec = {
  /** Linux 直接用作网卡名称;macOS 由 wireguard-go 分配,此值仅作参考 */
  name: string;
  /** hub 在该网络中的地址,不含掩码 */
  address: string;
  /** 网络网段:Linux 由 `ip addr add` 自动生成网段路由;macOS 需显式安装 */
  cidr: string;
  port: number;
  privateKey: string;
};

/** `/24`,与项目分配的网段一致 */
const NETMASK = '255.255.255.0';

const INTERFACE_POLL_MS = 50;
const INTERFACE_WAIT_MS = 2000;

/** `wg set ... private-key` 仅接受文件路径,密钥需短暂落盘(0600),用后立即删除。 */
async function withKeyFile<T>(key: string, use: (file: string) => Promise<T>): Promise<T> {
  const file = path.join(os.tmpdir(), `crystal-scale-${randomBytes(4).toString('hex')}.key`);

  await writeFile(file, key, { mode: 0o600 });

  try {
    return await use(file);
  } finally {
    await rm(file, { force: true });
  }
}

/** hub 密钥对由服务端 `wg` 生成,私钥保留在服务器,不对外提供。 */
export async function createKeyPair(
  run: Runner,
): Promise<{ privateKey: string; pubkey: string }> {
  const privateKey = (await run(['wg', 'genkey'])).trim();
  const pubkey = (await run(['wg', 'pubkey'], privateKey)).trim();

  return { privateKey, pubkey };
}

function interfaceNames(run: Runner): Promise<string[]> {
  return run(['wg', 'show', 'interfaces']).then((out) =>
    out
      .trim()
      .split(/\s+/)
      .filter((name) => name !== ''),
  );
}

/** macOS 不可指定网卡名称,须比对创建前后的接口列表,识别 wireguard-go 新建的那一个。 */
async function waitForNewInterface(run: Runner, before: string[]): Promise<string> {
  const deadline = Date.now() + INTERFACE_WAIT_MS;

  while (Date.now() < deadline) {
    const created = (await interfaceNames(run)).find((name) => !before.includes(name));

    if (created !== undefined) return created;

    await Bun.sleep(INTERFACE_POLL_MS);
  }

  throw new Error('wireguard-go did not create an interface in time');
}

export function createWg(
  run: Runner,
  spawnDaemon: SpawnDaemon,
  platform: string = process.platform,
) {
  /** 本进程创建的 wireguard-go 进程,按网卡名称索引;进程重启后该映射为空。 */
  const daemons = new Map<string, Daemon>();

  async function upLinux(spec: InterfaceSpec): Promise<string> {
    await run(['ip', 'link', 'add', spec.name, 'type', 'wireguard']);

    await withKeyFile(spec.privateKey, async (file) => {
      await run([
        'wg',
        'set',
        spec.name,
        'private-key',
        file,
        'listen-port',
        String(spec.port),
      ]);
    });

    await run(['ip', 'addr', 'add', `${spec.address}/24`, 'dev', spec.name]);
    await run(['ip', 'link', 'set', spec.name, 'up']);

    return spec.name;
  }

  async function upDarwin(spec: InterfaceSpec): Promise<string> {
    const before = await interfaceNames(run);
    const daemon = spawnDaemon(['wireguard-go', 'utun']);
    const iface = await waitForNewInterface(run, before);

    daemons.set(iface, daemon);

    try {
      await withKeyFile(spec.privateKey, async (file) => {
        await run([
          'wg',
          'set',
          iface,
          'private-key',
          file,
          'listen-port',
          String(spec.port),
        ]);
      });

      await run([
        'ifconfig',
        iface,
        'inet',
        spec.address,
        spec.address,
        'netmask',
        NETMASK,
      ]);
      await run(['ifconfig', iface, 'up']);

      // utun 是点对点设备,掩码不生成网段路由;不加则 hub 无法转发到成员地址
      await run(['route', '-n', 'add', '-net', spec.cidr, '-interface', iface]);
    } catch (error) {
      daemon.stop();
      daemons.delete(iface);

      throw error;
    }

    return iface;
  }

  const exists = async (iface: string): Promise<boolean> =>
    (await interfaceNames(run)).includes(iface);

  return {
    /** 创建网卡并返回实际名称:Linux 为 `spec.name`,macOS 为 `utunN`。 */
    async up(spec: InterfaceSpec): Promise<string> {
      return platform === 'darwin' ? upDarwin(spec) : upLinux(spec);
    },

    /** 网卡不存在时视为已删除:控制平面重启后,接口可能已随进程或内核清理消失。 */
    async down(iface: string): Promise<void> {
      if (platform !== 'darwin') {
        if (await exists(iface)) {
          await run(['ip', 'link', 'del', iface]);
        }

        return;
      }

      const daemon = daemons.get(iface);

      if (daemon !== undefined) {
        daemon.stop();
        daemons.delete(iface);

        return;
      }

      // 非本进程创建(如服务曾重启):仅关闭网卡,守护进程保留在系统中
      if (await exists(iface)) {
        await run(['ifconfig', iface, 'down']);
      }
    },

    /** 系统中已存在的 WireGuard 网卡,供启动时判定哪些网络需要重建。 */
    async interfaces(): Promise<string[]> {
      return interfaceNames(run);
    },

    /** 新增成员使用 `wg set`:接口重启将中断该网络全部成员的连接。 */
    async addPeer(iface: string, pubkey: string, ip: string): Promise<void> {
      await run(['wg', 'set', iface, 'peer', pubkey, 'allowed-ips', `${ip}/32`]);
    },

    async removePeer(iface: string, pubkey: string): Promise<void> {
      await run(['wg', 'set', iface, 'peer', pubkey, 'remove']);
    },
  };
}

export type Wg = ReturnType<typeof createWg>;

import { readFile, writeFile } from 'node:fs/promises';

import type { Db } from '@/db/database';
import { networks } from '@/db/schema';
import type { Runner } from '@/wg/exec';

export type NetworkRule = {
  /** 该网络的网卡名称 */
  iface: string;
  /** 该网络的网段,转发仅在此范围内放行 */
  cidr: string;
};

export type Forwarding = {
  /** 启用内核转发。hub 需在接口之间转发成员流量。 */
  enable: () => Promise<void>;
  /** 以给定网络重建转发与隔离规则。规则整体重建,重复调用幂等。 */
  sync: (rules: NetworkRule[]) => Promise<void>;
};

/** 自定义链:挂在 FORWARD 首位,只约束本产品的网卡,其余流量仍走宿主策略。 */
const CHAIN = 'CRYSTAL-SCALE';

/** pf 涉及的路径,集中定义以便在临时目录上验证。 */
export type PfPaths = {
  anchorFile: string;
  pfConf: string;
};

const DEFAULT_PF_PATHS: PfPaths = {
  anchorFile: '/etc/pf.anchors/crystal-scale',
  pfConf: '/etc/pf.conf',
};

const ANCHOR = 'crystal-scale';

async function exists(run: Runner, command: string[]): Promise<boolean> {
  try {
    await run(command);

    return true;
  } catch {
    return false;
  }
}

/**
 * iptables 规则:入方向仅接受目的地址属于本网段的包,其余来自该网卡的转发一律丢弃。
 * 规则只作用于本产品的网卡,不依赖宿主机的 FORWARD 默认策略。
 */
async function syncRules(run: Runner, rules: NetworkRule[]): Promise<void> {
  if (!(await exists(run, ['iptables', '-n', '-L', CHAIN]))) {
    await run(['iptables', '-N', CHAIN]);
  }

  if (!(await exists(run, ['iptables', '-C', 'FORWARD', '-j', CHAIN]))) {
    await run(['iptables', '-I', 'FORWARD', '1', '-j', CHAIN]);
  }

  await run(['iptables', '-F', CHAIN]);

  for (const { iface, cidr } of rules) {
    await run(['iptables', '-A', CHAIN, '-i', iface, '-d', cidr, '-j', 'ACCEPT']);
    await run(['iptables', '-A', CHAIN, '-i', iface, '-j', 'DROP']);
  }
}

/**
 * pf 规则:入方向仅接受目的地址属于本网段的包,出方向仅接受源地址属于本网段的包。
 * 两条 drop 覆盖其余,因此成员既无法到达其他网络,也无法出网。
 */
function anchorRules(rules: NetworkRule[]): string {
  return rules
    .flatMap(({ iface, cidr }) => [
      `pass in quick on ${iface} inet from any to ${cidr} keep state`,
      `pass out quick on ${iface} inet from ${cidr} to any keep state`,
      `block drop in quick on ${iface} all`,
      `block drop out quick on ${iface} all`,
    ])
    .join('\n');
}

/**
 * 在 pf.conf 的 anchor 段插入本产品的引用。
 * macOS 的 pf 只求值主规则集引用过的 anchor,不插入则规则加载后不生效。
 * 位置置于 `com.apple` 之前,避免被系统规则先行放行。
 */
async function ensureAnchorReference({ anchorFile, pfConf }: PfPaths): Promise<void> {
  const text = await readFile(pfConf, 'utf8');

  if (text.includes(`anchor "${ANCHOR}"`)) return;

  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.trimStart().startsWith('anchor "com.apple'));

  lines.splice(
    at === -1 ? lines.length : at,
    0,
    `anchor "${ANCHOR}"`,
    `load anchor "${ANCHOR}" from "${anchorFile}"`,
  );

  await writeFile(pfConf, lines.join('\n'));
}

export function createForwarding(
  run: Runner,
  platform: string = process.platform,
  paths: PfPaths = DEFAULT_PF_PATHS,
): Forwarding {
  return {
    async enable(): Promise<void> {
      const key = platform === 'darwin' ? 'net.inet.ip.forwarding=1' : 'net.ipv4.ip_forward=1';

      await run(['sysctl', '-n', '-w', key]);
    },

    async sync(rules: NetworkRule[]): Promise<void> {
      if (platform !== 'darwin') {
        await syncRules(run, rules);

        return;
      }

      await writeFile(paths.anchorFile, `${anchorRules(rules)}\n`);
      await ensureAnchorReference(paths);
      await run(['pfctl', '-f', paths.pfConf]);

      // 带引用计数,重复调用会累积,已启用时跳过
      if (!(await run(['pfctl', '-s', 'info'])).includes('Status: Enabled')) {
        await run(['pfctl', '-E']);
      }
    },
  };
}

/** 以数据库中的全部网络重建规则。 */
export async function syncFromDb(db: Db, forwarding: Forwarding): Promise<void> {
  await forwarding.sync(
    db.select({ iface: networks.iface, cidr: networks.cidr }).from(networks).all(),
  );
}

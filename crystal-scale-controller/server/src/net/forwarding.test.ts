import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createForwarding, type NetworkRule } from '@/net/forwarding';
import type { Runner } from '@/wg/exec';

const rules: NetworkRule[] = [{ iface: 'wg-net-1', cidr: '100.64.1.0/24' }];

/** 记录命令;按给定状态回答链、跳转与 pf 的查询。 */
function fakeRunner(state: { chain: boolean; jump: boolean; pfEnabled: boolean }) {
  const calls: string[][] = [];

  const run: Runner = async (command) => {
    calls.push(command);

    if (command[0] === 'iptables') {
      if (command[1] === '-n') {
        if (!state.chain) throw new Error('iptables: No chain/target/match by that name');
      }

      if (command[1] === '-C') {
        if (!state.jump) throw new Error('iptables: Bad rule');
      }
    }

    if (command[0] === 'pfctl' && command[1] === '-s') {
      return state.pfEnabled ? 'Status: Enabled for 0 days' : 'Status: Disabled';
    }

    return '';
  };

  return { calls, run };
}

/** 与 macOS 自带文件结构一致:只有 com.apple 一个 anchor。 */
const APPLE_PF_CONF = [
  '# 由系统维护',
  'scrub-anchor "com.apple/*"',
  'anchor "com.apple/*"',
  'load anchor "com.apple" from "/etc/pf.anchors/com.apple"',
  '',
].join('\n');

async function tempPaths() {
  const dir = await mkdtemp(path.join(tmpdir(), 'crystal-scale-pf-'));
  const pfConf = path.join(dir, 'pf.conf');
  const anchorFile = path.join(dir, 'crystal-scale');

  await writeFile(pfConf, APPLE_PF_CONF);

  return { anchorFile, pfConf };
}

describe('forwarding', () => {
  test('Linux:启用内核转发', async () => {
    const { calls, run } = fakeRunner({ chain: true, jump: true, pfEnabled: false });

    await createForwarding(run, 'linux').enable();

    expect(calls).toEqual([['sysctl', '-n', '-w', 'net.ipv4.ip_forward=1']]);
  });

  test('Linux:首次同步建立链与跳转,并按网段放行', async () => {
    const { calls, run } = fakeRunner({ chain: false, jump: false, pfEnabled: false });

    await createForwarding(run, 'linux').sync(rules);

    expect(calls).toContainEqual(['iptables', '-N', 'CRYSTAL-SCALE']);
    expect(calls).toContainEqual(['iptables', '-I', 'FORWARD', '1', '-j', 'CRYSTAL-SCALE']);
    expect(calls).toContainEqual(['iptables', '-F', 'CRYSTAL-SCALE']);
    expect(calls).toContainEqual([
      'iptables',
      '-A',
      'CRYSTAL-SCALE',
      '-i',
      'wg-net-1',
      '-d',
      '100.64.1.0/24',
      '-j',
      'ACCEPT',
    ]);
    // 同一网卡的其余转发一律丢弃,成员因此无法跨网络或出网
    expect(calls).toContainEqual([
      'iptables',
      '-A',
      'CRYSTAL-SCALE',
      '-i',
      'wg-net-1',
      '-j',
      'DROP',
    ]);
  });

  test('Linux:链与跳转已存在时不重复创建', async () => {
    const { calls, run } = fakeRunner({ chain: true, jump: true, pfEnabled: false });

    await createForwarding(run, 'linux').sync(rules);

    expect(calls.some((call) => call[1] === '-N')).toBe(false);
    expect(calls.some((call) => call[1] === '-I')).toBe(false);
  });

  test('macOS:写入 anchor 并在系统配置中引用', async () => {
    const { calls, run } = fakeRunner({ chain: true, jump: true, pfEnabled: false });
    const paths = await tempPaths();

    await createForwarding(run, 'darwin', paths).sync(rules);

    const anchor = await readFile(paths.anchorFile, 'utf8');
    expect(anchor).toContain('pass in quick on wg-net-1 inet from any to 100.64.1.0/24');
    expect(anchor).toContain('block drop out quick on wg-net-1 all');

    const conf = await readFile(paths.pfConf, 'utf8');
    // 必须排在 com.apple 之前,否则被系统规则先行放行
    const lines = conf.split('\n');
    expect(lines.indexOf('anchor "crystal-scale"')).toBeLessThan(
      lines.indexOf('anchor "com.apple/*"'),
    );

    expect(calls).toContainEqual(['pfctl', '-f', paths.pfConf]);
    expect(calls).toContainEqual(['pfctl', '-E']);
  });

  test('macOS:已启用 pf 且已引用时不重复写入与启用', async () => {
    const { calls, run } = fakeRunner({ chain: true, jump: true, pfEnabled: true });
    const paths = await tempPaths();

    await createForwarding(run, 'darwin', paths).sync(rules);
    await createForwarding(run, 'darwin', paths).sync(rules);

    const conf = await readFile(paths.pfConf, 'utf8');
    expect(conf.split('\n').filter((line) => line === 'anchor "crystal-scale"')).toHaveLength(1);
    expect(calls.some((call) => call[1] === '-E')).toBe(false);
  });
});

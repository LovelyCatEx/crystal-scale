import { describe, expect, test } from 'bun:test';

import { createDatabase } from '@/db/database';
import { members, networks } from '@/db/schema';
import type { Runner, SpawnDaemon } from '@/wg/exec';
import { createWg } from '@/wg/manager';
import { restoreInterfaces } from '@/wg/restore';

/** 记录命令;`wg show interfaces` 返回可变列表,以模拟网卡的创建与消失。 */
function fakeRunner(interfaces: string[]) {
  const calls: string[][] = [];
  const state = { interfaces };

  const run: Runner = async (command, stdin) => {
    calls.push(stdin === undefined ? command : [...command, `stdin:${stdin.trim()}`]);

    if (command[1] === 'show' && command[2] === 'interfaces') {
      return state.interfaces.join(' ');
    }

    return '';
  };

  return { calls, run, state };
}

/** 守护进程启动后接口才出现,与 wireguard-go 的实际行为一致。 */
function fakeDaemon(state: { interfaces: string[] }): SpawnDaemon {
  return () => {
    state.interfaces = [...state.interfaces, 'utun7'];

    return { stop: () => {} };
  };
}

function seed(db: ReturnType<typeof createDatabase>, peerCount: number) {
  db.insert(networks)
    .values({
      id: 'net-1',
      name: '游戏专用',
      cidr: '100.64.1.0/24',
      iface: 'wg-net-1',
      port: 51820,
      invite: 'INVITE',
      pubkey: 'HUB-PUBLIC-KEY',
      privateKey: 'HUB-PRIVATE-KEY',
      createdAt: 0,
    })
    .run();

  for (let index = 0; index < peerCount; index += 1) {
    db.insert(members)
      .values({
        id: `member-${index}`,
        networkId: 'net-1',
        deviceId: `device-${index}`,
        pubkey: `PEER-${index}`,
        ip: `100.64.1.${index + 2}`,
        enabled: index !== 0,
        createdAt: 0,
      })
      .run();
  }
}

describe('restore interfaces', () => {
  test('接口仍在:不下发任何重建命令', async () => {
    const db = createDatabase(':memory:');
    seed(db, 1);

    const { calls, run, state } = fakeRunner(['wg-net-1']);
    const restored = await restoreInterfaces(db, createWg(run, fakeDaemon(state), 'linux'));

    expect(restored).toHaveLength(0);
    // 仅查询接口列表,不下发重建命令
    expect(calls).toEqual([['wg', 'show', 'interfaces']]);
  });

  test('接口缺失:按原名称重建,并补齐启用的成员', async () => {
    const db = createDatabase(':memory:');
    seed(db, 2);

    const { calls, run, state } = fakeRunner([]);
    const restored = await restoreInterfaces(db, createWg(run, fakeDaemon(state), 'linux'));

    expect(restored).toEqual(['游戏专用']);
    expect(calls).toContainEqual(['ip', 'link', 'add', 'wg-net-1', 'type', 'wireguard']);
    expect(calls).toContainEqual(['ip', 'addr', 'add', '100.64.1.1/24', 'dev', 'wg-net-1']);
    // 首条成员为停用状态,不写入 peer
    expect(calls).toContainEqual([
      'wg',
      'set',
      'wg-net-1',
      'peer',
      'PEER-1',
      'allowed-ips',
      '100.64.1.3/32',
    ]);
    expect(calls.some((call) => call.includes('PEER-0'))).toBe(false);
  });

  test('macOS:新接口名回写数据库,后续删除才认得守护进程', async () => {
    const db = createDatabase(':memory:');
    seed(db, 0);

    const { run, state } = fakeRunner([]);
    const wg = createWg(run, fakeDaemon(state), 'darwin');

    await restoreInterfaces(db, wg);

    const row = db.select({ iface: networks.iface }).from(networks).get();

    expect(row?.iface).toBe('utun7');
  });
});

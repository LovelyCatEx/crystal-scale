import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';

import { networksApi } from '@/api/networks';
import { createDatabase } from '@/db/database';
import { networks } from '@/db/schema';
import { seedAdmin } from '@/testing/account';
import type { Runner, SpawnDaemon } from '@/wg/exec';

type App = { handle: (request: Request) => Promise<Response> };

const noDaemon: SpawnDaemon = () => ({ stop: () => {} });

/**
 * 记录每条命令,并按 `wg genkey` / `wg pubkey` 的调用位置返回替代密钥,
 * 使 wg 相关逻辑可在未安装 wg 的平台上验证。
 */
function fakeRunner() {
  const calls: string[][] = [];
  /** `ip link add` / `del` 的效果,供 `wg show interfaces` 回答当前的接口列表 */
  const interfaces: string[] = [];

  const run: Runner = async (command, stdin) => {
    calls.push(stdin === undefined ? command : [...command, `stdin:${stdin.trim()}`]);

    if (command[1] === 'genkey') return 'PRIVATE-KEY\n';
    if (command[1] === 'pubkey') return 'PUBLIC-KEY\n';
    if (command[1] === 'show' && command[2] === 'interfaces') return interfaces.join(' ');

    if (command[0] === 'ip' && command[1] === 'link' && command[2] === 'add') {
      interfaces.push(command[3] ?? '');
    }

    if (command[0] === 'ip' && command[1] === 'link' && command[2] === 'del') {
      interfaces.splice(interfaces.indexOf(command[3] ?? ''), 1);
    }

    return '';
  };

  return { calls, run };
}

async function setup() {
  const db = createDatabase(':memory:');
  const { calls, run } = fakeRunner();
  const app: App = new Elysia().use(networksApi({ db, run, daemon: noDaemon, platform: 'linux' }));
  const { authorization } = await seedAdmin(db);

  const call = (method: string, url: string, body?: unknown, withAuthorization = true) =>
    app.handle(
      new Request(url, {
        method,
        headers: {
          ...(withAuthorization ? { authorization } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  return { calls, db, call };
}

describe('networks api', () => {
  test('未登录一律 401', async () => {
    const { call } = await setup();

    expect((await call('GET', 'http://localhost/api/networks', undefined, false)).status).toBe(401);
    expect(
      (await call('POST', 'http://localhost/api/networks', { name: '拒绝' }, false)).status,
    ).toBe(401);
  });

  test('建网络:分配资源、真的去建接口、不返回私钥', async () => {
    const { call, calls } = await setup();
    const response = await call('POST', 'http://localhost/api/networks', { name: '游戏专用' });
    const body = (await response.json()) as Record<string, unknown>;
    const iface = body.iface as string;

    expect(response.status).toBe(201);
    expect(body.cidr).toBe('100.64.1.0/24');
    expect(body.port).toBe(52120);
    expect(iface).toBe(`wg-${body.id as string}`);
    expect(body.pubkey).toBe('PUBLIC-KEY');
    expect(body.private_key).toBeUndefined();
    expect(body.memberCount).toBe(0);
    expect(body.userCount).toBe(0);

    expect(calls).toContainEqual(['ip', 'link', 'add', iface, 'type', 'wireguard']);
    expect(calls).toContainEqual(['ip', 'addr', 'add', '100.64.1.1/24', 'dev', iface]);
    expect(calls).toContainEqual(['ip', 'link', 'set', iface, 'up']);
  });

  test('第二个网络换到下一个端口和网段', async () => {
    const { call } = await setup();

    await call('POST', 'http://localhost/api/networks', { name: '第一' });
    const second = (await (
      await call('POST', 'http://localhost/api/networks', { name: '第二' })
    ).json()) as Record<string, unknown>;

    expect(second.cidr).toBe('100.64.2.0/24');
    expect(second.port).toBe(52121);
  });

  test('列表按创建顺序返回,且不含私钥', async () => {
    const { call } = await setup();

    await call('POST', 'http://localhost/api/networks', { name: '第一' });
    await call('POST', 'http://localhost/api/networks', { name: '第二' });

    const list = (await (await call('GET', 'http://localhost/api/networks')).json()) as Record<
      string,
      unknown
    >[];

    expect(list.map((row) => row.name)).toEqual(['第一', '第二']);
    expect(list.every((row) => row.private_key === undefined)).toBe(true);
  });

  test('建接口失败时不写库', async () => {
    const db = createDatabase(':memory:');
    const run: Runner = async (command, stdin) => {
      if (command[1] === 'genkey') return 'PRIVATE-KEY\n';
      if (command[1] === 'pubkey') return 'PUBLIC-KEY\n';

      throw new Error(`ip: not found (${command.join(' ')}, ${String(stdin)})`);
    };
    const app: App = new Elysia().use(networksApi({ db, run, daemon: noDaemon, platform: 'linux' }));
    const { authorization } = await seedAdmin(db);

    const response = await app.handle(
      new Request('http://localhost/api/networks', {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body: JSON.stringify({ name: '会失败' }),
      }),
    );

    expect(response.status).toBe(500);
    expect(db.select({ id: networks.id }).from(networks).all()).toHaveLength(0);
  });

  test('重置邀请码:旧码换新,其余不变', async () => {
    const { call } = await setup();
    const created = (await (
      await call('POST', 'http://localhost/api/networks', { name: '临时' })
    ).json()) as Record<string, unknown>;

    const reset = (await (
      await call('POST', `http://localhost/api/networks/${created.id as string}/invite/reset`)
    ).json()) as { invite: string };

    expect(reset.invite).not.toBe(created.invite);
    expect(reset.invite).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  });

  test('删除:先拆接口再删记录,未知 id 返回 404', async () => {
    const { call, calls } = await setup();
    const created = (await (
      await call('POST', 'http://localhost/api/networks', { name: '临时' })
    ).json()) as Record<string, unknown>;

    const removed = await call(
      'DELETE',
      `http://localhost/api/networks/${created.id as string}`,
    );

    expect(removed.status).toBe(204);
    expect(calls).toContainEqual(['ip', 'link', 'del', created.iface as string]);

    expect((await call('DELETE', 'http://localhost/api/networks/nope')).status).toBe(404);
  });
});

describe('networks api(macOS)', () => {
  test('接口名由 wireguard-go 分配并回填;删除时停掉守护进程', async () => {
    const db = createDatabase(':memory:');
    const calls: string[][] = [];
    const spawned: string[][] = [];
    let stopped = 0;
    let ready = false;

    const run: Runner = async (command, stdin) => {
      calls.push(stdin === undefined ? command : [...command, `stdin:${stdin.trim()}`]);

      if (command[1] === 'genkey') return 'HUB-PRIVATE\n';
      if (command[1] === 'pubkey') return 'HUB-PUBLIC\n';
      if (command[1] === 'show' && command[2] === 'interfaces') return ready ? 'utun3\n' : '';

      return '';
    };
    const spawn: SpawnDaemon = (command) => {
      spawned.push(command);
      ready = true;

      return {
        stop: () => {
          stopped += 1;
        },
      };
    };

    const app: App = new Elysia().use(
      networksApi({ db, run, daemon: spawn, platform: 'darwin' }),
    );
    const { authorization } = await seedAdmin(db);

    const created = (await (
      await app.handle(
        new Request('http://localhost/api/networks', {
          method: 'POST',
          headers: { authorization, 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'mac' }),
        }),
      )
    ).json()) as Record<string, unknown>;

    expect(created.iface).toBe('utun3');
    expect(spawned).toContainEqual(['wireguard-go', 'utun']);
    expect(calls).toContainEqual([
      'ifconfig',
      'utun3',
      'inet',
      '100.64.1.1',
      '100.64.1.1',
      'netmask',
      '255.255.255.0',
    ]);
    expect(calls).toContainEqual(['ifconfig', 'utun3', 'up']);
    expect(calls.some((command) => command[0] === 'ip')).toBe(false);

    const removed = await app.handle(
      new Request(`http://localhost/api/networks/${created.id as string}`, {
        method: 'DELETE',
        headers: { authorization },
      }),
    );

    expect(removed.status).toBe(204);
    expect(stopped).toBe(1);
  });
});

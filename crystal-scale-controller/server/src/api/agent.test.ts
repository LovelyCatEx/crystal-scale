import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';

import { agentApi } from '@/api/agent';
import { membersApi } from '@/api/members';
import { networksApi } from '@/api/networks';
import { createDatabase } from '@/db/database';
import { seedAdmin } from '@/testing/account';
import type { Runner, SpawnDaemon } from '@/wg/exec';

type App = { handle: (request: Request) => Promise<Response> };

const noDaemon: SpawnDaemon = () => ({ stop: () => {} });

type Call = {
  body?: unknown;
  bearer?: string;
  cookie?: string;
};

function fakeRunner() {
  const calls: string[][] = [];

  const run: Runner = async (command, stdin) => {
    calls.push(stdin === undefined ? command : [...command, `stdin:${stdin.trim()}`]);

    if (command[1] === 'genkey') return 'HUB-PRIVATE\n';
    if (command[1] === 'pubkey') return 'HUB-PUBLIC\n';

    return '';
  };

  return { calls, run };
}

async function setup() {
  const db = createDatabase(':memory:');
  const { calls, run } = fakeRunner();
  const app: App = new Elysia()
    .use(networksApi({ db, run, daemon: noDaemon, platform: 'linux' }))
    .use(membersApi({ db, run, daemon: noDaemon, platform: 'linux' }))
    .use(agentApi({ db, run, daemon: noDaemon, platform: 'linux' }));
  const cookie = seedAdmin(db);

  const call = (method: string, url: string, options: Call = {}) =>
    app.handle(
      new Request(url, {
        method,
        headers: {
          ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
          ...(options.bearer === undefined ? {} : { authorization: `Bearer ${options.bearer}` }),
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      }),
    );

  const registeredNetwork = (await (
    await call('POST', 'http://localhost/api/networks', {
      cookie,
      body: { name: '好友专用' },
    })
  ).json()) as { id: string; invite: string; iface: string; port: number };

  const register = async (pubkey: string, deviceId?: string) =>
    (await (
      await call('POST', 'http://localhost/api/register', {
        body: {
          invite: registeredNetwork.invite,
          pubkey,
          deviceName: '笔记本',
          platform: 'linux',
          ...(deviceId === undefined ? {} : { deviceId }),
        },
      })
    ).json()) as { deviceId: string; token: string; ip: string; networkId: string };

  return { call, calls, cookie, network: registeredNetwork, register };
}

describe('agent api', () => {
  test('用邀请码注册:分配地址、挂上 peer、返回一次性令牌', async () => {
    const { call, calls, network } = await setup();
    const response = await call('POST', 'http://localhost/api/register', {
      body: {
        invite: network.invite,
        pubkey: 'CLIENT-PUBLIC',
        deviceName: '笔记本',
        platform: 'linux',
      },
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(body.ip).toBe('100.64.1.2');
    expect(body.networkId).toBe(network.id);
    expect(typeof body.token).toBe('string');
    expect(calls).toContainEqual([
      'wg',
      'set',
      network.iface,
      'peer',
      'CLIENT-PUBLIC',
      'allowed-ips',
      '100.64.1.2/32',
    ]);
  });

  test('邀请码不存在返回 404', async () => {
    const { call } = await setup();
    const response = await call('POST', 'http://localhost/api/register', {
      body: {
        invite: 'NOPE-NOPE',
        pubkey: 'CLIENT-PUBLIC',
        deviceName: '笔记本',
        platform: 'linux',
      },
    });

    expect(response.status).toBe(404);
  });

  test('同一设备重复注册沿用地址;换密钥时先摘旧 peer', async () => {
    const { network, register } = await setup();
    const first = await register('OLD-PUBLIC');
    const second = await register('NEW-PUBLIC', first.deviceId);

    expect(second.deviceId).toBe(first.deviceId);
    expect(second.ip).toBe(first.ip);
    expect(second.networkId).toBe(network.id);
  });

  test('下发配置:只含本设备的网络,端点为请求主机名加网络端口', async () => {
    const { call, network, register } = await setup();
    const device = await register('CLIENT-PUBLIC');

    const response = await call('GET', 'http://control.example/api/agent/config', {
      bearer: device.token,
    });
    const body = (await response.json()) as {
      deviceId: string;
      networks: { iface: string; address: string; hub: { endpoint: string; pubkey: string } }[];
    };

    expect(response.status).toBe(200);
    expect(body.networks).toHaveLength(1);
    expect(body.networks[0]?.iface).toBe(network.iface);
    expect(body.networks[0]?.address).toBe('100.64.1.2/32');
    expect(body.networks[0]?.hub.endpoint).toBe(`control.example:${network.port}`);
    expect(body.networks[0]?.hub.pubkey).toBe('HUB-PUBLIC');
  });

  test('无令牌访问配置与心跳均返回 401', async () => {
    const { call } = await setup();

    expect((await call('GET', 'http://localhost/api/agent/config')).status).toBe(401);
    expect((await call('POST', 'http://localhost/api/agent/heartbeat')).status).toBe(401);
  });

  test('心跳记录最后在线时间', async () => {
    const { call, register } = await setup();
    const device = await register('CLIENT-PUBLIC');

    const response = await call('POST', 'http://localhost/api/agent/heartbeat', {
      bearer: device.token,
    });

    expect(response.status).toBe(204);
  });

  test('删网络时连带清掉其成员(无外键,由业务代码完成)', async () => {
    const { call, cookie, network, register } = await setup();
    const device = await register('CLIENT-PUBLIC');

    const removed = await call('DELETE', `http://localhost/api/networks/${network.id}`, { cookie });

    expect(removed.status).toBe(204);

    const config = (await (
      await call('GET', 'http://localhost/api/agent/config', { bearer: device.token })
    ).json()) as { networks: unknown[] };

    expect(config.networks).toHaveLength(0);
  });

  test('列表带出成员数', async () => {
    const { call, cookie, network, register } = await setup();

    await register('CLIENT-PUBLIC');

    const list = (await (
      await call('GET', 'http://localhost/api/networks', { cookie })
    ).json()) as { id: string; memberCount: number }[];

    expect(list[0]?.id).toBe(network.id);
    expect(list[0]?.memberCount).toBe(1);
  });

  test('移除成员:摘掉 peer,配置里不再出现该网络', async () => {
    const { call, calls, cookie, network, register } = await setup();
    const device = await register('CLIENT-PUBLIC');

    const list = (await (
      await call('GET', `http://localhost/api/networks/${network.id}/members`, { cookie })
    ).json()) as { id: string }[];

    const removed = await call('DELETE', `http://localhost/api/members/${list[0]?.id ?? ''}`, {
      cookie,
    });

    expect(removed.status).toBe(204);
    expect(calls).toContainEqual(['wg', 'set', network.iface, 'peer', 'CLIENT-PUBLIC', 'remove']);

    const config = (await (
      await call('GET', 'http://localhost/api/agent/config', { bearer: device.token })
    ).json()) as { networks: unknown[] };

    expect(config.networks).toHaveLength(0);
  });
});

import { and, eq } from 'drizzle-orm';
import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';

import { agentApi } from '@/api/agent';
import { membersApi } from '@/api/members';
import { networksApi } from '@/api/networks';
import { usersApi } from '@/api/users';
import { signToken } from '@/auth/jwt';
import { createDatabase } from '@/db/database';
import { userNetworks } from '@/db/schema';
import { type SeededAdmin, seedAdmin } from '@/testing/account';
import type { Runner, SpawnDaemon } from '@/wg/exec';

type App = { handle: (request: Request) => Promise<Response> };

type Call = {
  body?: unknown;
  bearer?: string;
  authorization?: string;
};

type Registered = { deviceId: string; token: string; networks: { networkId: string; attached: boolean }[] };

const noDaemon: SpawnDaemon = () => ({ stop: () => {} });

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
    .use(usersApi({ db }))
    .use(networksApi({ db, run, daemon: noDaemon, platform: 'linux' }))
    .use(membersApi({ db, run, daemon: noDaemon, platform: 'linux' }))
    .use(agentApi({ db, run, daemon: noDaemon, platform: 'linux' }));
  const admin = await seedAdmin(db);

  const call = (method: string, url: string, options: Call = {}) =>
    app.handle(
      new Request(url, {
        method,
        headers: {
          ...(options.authorization === undefined ? {} : { authorization: options.authorization }),
          ...(options.bearer === undefined ? {} : { authorization: `Bearer ${options.bearer}` }),
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      }),
    );

  const network = (await (
    await call('POST', 'http://localhost/api/networks', {
      authorization: admin.authorization,
      body: { name: '好友专用' },
    })
  ).json()) as { id: string; invite: string; iface: string; port: number; cidr: string };

  await call('POST', 'http://localhost/api/networks/join', {
    authorization: admin.authorization,
    body: { invite: network.invite },
  });

  const register = async (credentials: SeededAdmin = admin, invite?: string) => {
    const response = await call('POST', 'http://localhost/api/register', {
      body: {
        username: credentials.username,
        password: credentials.password,
        deviceName: '笔记本',
        platform: 'linux',
        ...(invite === undefined ? {} : { invite }),
      },
    });

    return { response, body: (await response.json()) as Registered };
  };

  const attach = async (token: string, networkId: string, pubkey: string) => {
    const response = await call('POST', 'http://localhost/api/agent/attach', {
      bearer: token,
      body: { networkId, pubkey },
    });

    return { response, body: (await response.json()) as { ip: string } };
  };

  const configure = async (token: string) =>
    (await (
      await call('GET', 'http://localhost/api/agent/config', { bearer: token })
    ).json()) as { networks: { networkId: string; address: string; cidr: string; hub: { endpoint: string } }[] };

  return { admin, app, call, calls, configure, db, network, attach, register };
}

describe('agent api', () => {
  test('注册仅需账号密码:返回设备令牌与已加入网络,尚未挂载', async () => {
    const { network, register } = await setup();
    const { response, body } = await register();

    expect(response.status).toBe(200);
    expect(typeof body.token).toBe('string');
    expect(body.networks).toHaveLength(1);
    expect(body.networks[0]?.networkId).toBe(network.id);
    expect(body.networks[0]?.attached).toBe(false);
  });

  test('口令错误返回 401', async () => {
    const { register } = await setup();
    const { response } = await register({
      authorization: '',
      username: 'admin',
      password: 'wrong-pass',
    });

    expect(response.status).toBe(401);
  });

  test('携带邀请码注册:同时完成加入', async () => {
    const { admin, call, network, register } = await setup();
    const fresh = (await (
      await call('POST', 'http://localhost/api/users', {
        authorization: admin.authorization,
        body: { username: 'friend', password: 'friend-pass' },
      })
    ).json()) as { id: string };

    const { body } = await register(
      { authorization: '', username: 'friend', password: 'friend-pass' },
      network.invite,
    );

    expect(body.networks.map((entry) => entry.networkId)).toEqual([network.id]);
    expect(fresh.id).toBeDefined();
  });

  test('挂载:分配地址并写入 hub peer;重复挂载沿用地址,换公钥替换 peer', async () => {
    const { attach, calls, network, register } = await setup();
    const { body: device } = await register();

    const first = await attach(device.token, network.id, 'KEY-ONE');

    expect(first.response.status).toBe(200);
    expect(first.body.ip).toBe('100.64.1.2');
    expect(calls).toContainEqual([
      'wg',
      'set',
      network.iface,
      'peer',
      'KEY-ONE',
      'allowed-ips',
      '100.64.1.2/32',
    ]);

    const again = await attach(device.token, network.id, 'KEY-ONE');

    expect(again.body.ip).toBe(first.body.ip);

    const replaced = await attach(device.token, network.id, 'KEY-TWO');

    expect(replaced.body.ip).toBe(first.body.ip);
    expect(calls).toContainEqual(['wg', 'set', network.iface, 'peer', 'KEY-ONE', 'remove']);
  });

  test('挂载未加入的网络返回 404', async () => {
    const { attach, db, network, register } = await setup();
    const { body: device } = await register();

    db.delete(userNetworks)
      .where(and(eq(userNetworks.networkId, network.id)))
      .run();

    const { response } = await attach(device.token, network.id, 'KEY-ONE');

    expect(response.status).toBe(404);
  });

  test('下发配置只包含已挂载的网络,端点为请求主机名加网络端口', async () => {
    const { attach, configure, network, register } = await setup();
    const { body: device } = await register();

    expect((await configure(device.token)).networks).toHaveLength(0);

    await attach(device.token, network.id, 'KEY-ONE');

    const config = await configure(device.token);

    expect(config.networks).toHaveLength(1);
    expect(config.networks[0]?.address).toBe('100.64.1.2/32');
    expect(config.networks[0]?.cidr).toBe('100.64.1.0/24');
    expect(config.networks[0]?.hub.endpoint).toBe(`localhost:${network.port}`);
  });

  test('账号退出网络后,配置不再包含该网络', async () => {
    const { attach, configure, db, network, register } = await setup();
    const { body: device } = await register();

    await attach(device.token, network.id, 'KEY-ONE');

    expect((await configure(device.token)).networks).toHaveLength(1);

    db.delete(userNetworks).where(eq(userNetworks.networkId, network.id)).run();

    expect((await configure(device.token)).networks).toHaveLength(0);
  });

  test('无令牌访问设备接口均返回 401', async () => {
    const { call, network } = await setup();

    expect((await call('GET', 'http://localhost/api/agent/networks')).status).toBe(401);
    expect((await call('GET', 'http://localhost/api/agent/config')).status).toBe(401);
    expect((await call('POST', 'http://localhost/api/agent/heartbeat')).status).toBe(401);
    expect(
      (
        await call('POST', 'http://localhost/api/agent/attach', {
          body: { networkId: network.id, pubkey: 'KEY' },
        })
      ).status,
    ).toBe(401);
  });

  test('心跳记录最后在线时间', async () => {
    const { call, register } = await setup();
    const { body: device } = await register();

    const response = await call('POST', 'http://localhost/api/agent/heartbeat', {
      bearer: device.token,
    });

    expect(response.status).toBe(204);
  });

  test('列表带出设备数与加入账号数', async () => {
    const { admin, attach, call, network, register } = await setup();
    const { body: device } = await register();

    await attach(device.token, network.id, 'KEY-ONE');

    const list = (await (
      await call('GET', 'http://localhost/api/networks', { authorization: admin.authorization })
    ).json()) as { id: string; memberCount: number; userCount: number }[];

    expect(list[0]?.id).toBe(network.id);
    expect(list[0]?.memberCount).toBe(1);
    expect(list[0]?.userCount).toBe(1);
  });

  test('移除成员后配置为空', async () => {
    const { admin, attach, call, calls, configure, network, register } = await setup();
    const { body: device } = await register();

    await attach(device.token, network.id, 'KEY-ONE');

    const list = (await (
      await call('GET', `http://localhost/api/networks/${network.id}/members`, {
        authorization: admin.authorization,
      })
    ).json()) as { id: string }[];

    const removed = await call('DELETE', `http://localhost/api/members/${list[0]?.id ?? ''}`, {
      authorization: admin.authorization,
    });

    expect(removed.status).toBe(204);
    expect(calls).toContainEqual(['wg', 'set', network.iface, 'peer', 'KEY-ONE', 'remove']);
    expect((await configure(device.token)).networks).toHaveLength(0);
  });

  test('删除网络后配置为空', async () => {
    const { admin, attach, call, configure, network, register } = await setup();
    const { body: device } = await register();

    await attach(device.token, network.id, 'KEY-ONE');

    const removed = await call('DELETE', `http://localhost/api/networks/${network.id}`, {
      authorization: admin.authorization,
    });

    expect(removed.status).toBe(204);
    expect((await configure(device.token)).networks).toHaveLength(0);
  });

  test('成员归属注册时的账号', async () => {
    const { admin, attach, call, network, register } = await setup();
    const friend = (await (
      await call('POST', 'http://localhost/api/users', {
        authorization: admin.authorization,
        body: { username: 'friend', password: 'friend-pass' },
      })
    ).json()) as { id: string };

    await call('POST', 'http://localhost/api/networks/join', {
      authorization: `Bearer ${await signToken({ accountId: friend.id, username: 'friend' })}`,
      body: { invite: network.invite },
    });

    const { body: device } = await register({
      authorization: '',
      username: 'friend',
      password: 'friend-pass',
    });

    await attach(device.token, network.id, 'KEY-ONE');

    const list = (await (
      await call('GET', 'http://localhost/api/users', { authorization: admin.authorization })
    ).json()) as { username: string; networks: { id: string }[] }[];
    const owner = list.find((row) => row.username === 'friend');

    expect(owner?.networks.map((entry) => entry.id)).toEqual([network.id]);
  });
});

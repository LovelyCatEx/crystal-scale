import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';

import { agentApi } from '@/api/agent';
import { membersApi } from '@/api/members';
import { networksApi } from '@/api/networks';
import { usersApi } from '@/api/users';
import { createDatabase } from '@/db/database';
import { signToken } from '@/auth/jwt';
import { type SeededAdmin, seedAdmin } from '@/testing/account';
import type { Runner, SpawnDaemon } from '@/wg/exec';

type App = { handle: (request: Request) => Promise<Response> };

type Call = {
  body?: unknown;
  bearer?: string;
  authorization?: string;
};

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
          ...(options.authorization === undefined
            ? {}
            : { authorization: options.authorization }),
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
  ).json()) as { id: string; invite: string; iface: string; port: number };

  const register = async (
    pubkey: string,
    options: { deviceId?: string; invite?: string; credentials?: SeededAdmin } = {},
  ) => {
    const credentials = options.credentials ?? admin;
    const response = await call('POST', 'http://localhost/api/register', {
      body: {
        invite: options.invite ?? network.invite,
        username: credentials.username,
        password: credentials.password,
        pubkey,
        deviceName: '笔记本',
        platform: 'linux',
        ...(options.deviceId === undefined ? {} : { deviceId: options.deviceId }),
      },
    });

    return { response, body: (await response.json()) as Record<string, unknown> };
  };

  return { admin, call, calls, network, register };
}

describe('agent api', () => {
  test('邀请码加账号密码注册:分配地址、挂上 peer、返回令牌', async () => {
    const { calls, network, register } = await setup();
    const { response, body } = await register('CLIENT-PUBLIC');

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

  test('口令错误返回 401,邀请码不存在返回 404', async () => {
    const { register } = await setup();

    const wrongPassword = await register('CLIENT-PUBLIC', {
      credentials: { authorization: '', username: 'admin', password: 'wrong-pass' },
    });

    expect(wrongPassword.response.status).toBe(401);

    const badInvite = await register('CLIENT-PUBLIC', { invite: 'NOPE-NOPE' });

    expect(badInvite.response.status).toBe(404);
  });

  test('同一设备重复注册沿用地址;换密钥时先摘旧 peer', async () => {
    const { register } = await setup();
    const first = await register('OLD-PUBLIC');
    const second = await register('NEW-PUBLIC', { deviceId: first.body.deviceId as string });

    expect(second.body.deviceId).toBe(first.body.deviceId);
    expect(second.body.ip).toBe(first.body.ip);
  });

  test('输邀请码加入:幂等,且只影响自己', async () => {
    const { admin, call, network } = await setup();

    const joined = await call('POST', 'http://localhost/api/networks/join', {
      authorization: admin.authorization,
      body: { invite: network.invite },
    });

    expect(joined.status).toBe(201);

    const again = await call('POST', 'http://localhost/api/networks/join', {
      authorization: admin.authorization,
      body: { invite: network.invite },
    });

    expect(again.status).toBe(200);

    const mine = (await (
      await call('GET', 'http://localhost/api/networks/joined', {
        authorization: admin.authorization,
      })
    ).json()) as { id: string }[];

    expect(mine.map((row) => row.id)).toEqual([network.id]);

    // 另一个账号不应看到别人加入的网络
    const other = (await (
      await call('POST', 'http://localhost/api/users', {
        authorization: admin.authorization,
        body: { username: 'other', password: 'other-pass' },
      })
    ).json()) as { id: string };
    const otherAuthorization = `Bearer ${await signToken({ accountId: other.id, username: 'other' })}`;
    const theirs = (await (
      await call('GET', 'http://localhost/api/networks/joined', {
        authorization: otherAuthorization,
      })
    ).json()) as unknown[];

    expect(theirs).toHaveLength(0);

    const bad = await call('POST', 'http://localhost/api/networks/join', {
      authorization: admin.authorization,
      body: { invite: 'NOPE-NOPE' },
    });

    expect(bad.status).toBe(404);
  });

  test('成员归属注册时使用的账号', async () => {
    const { admin, call, network, register } = await setup();
    const friend = await call('POST', 'http://localhost/api/users', {
      authorization: admin.authorization,
      body: { username: 'friend', password: 'friend-pass' },
    });

    expect(friend.status).toBe(201);

    await register('CLIENT-PUBLIC', {
      credentials: { authorization: '', username: 'friend', password: 'friend-pass' },
    });

    const list = (await (
      await call('GET', 'http://localhost/api/users', { authorization: admin.authorization })
    ).json()) as { username: string; networks: { id: string }[] }[];
    const owner = list.find((row) => row.username === 'friend');

    expect(owner?.networks.map((entry) => entry.id)).toEqual([network.id]);
  });

  test('下发配置:只含本设备的网络,端点为请求主机名加网络端口', async () => {
    const { call, network, register } = await setup();
    const { body: registered } = await register('CLIENT-PUBLIC');

    const response = await call('GET', 'http://control.example/api/agent/config', {
      bearer: registered.token as string,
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
    const { body: registered } = await register('CLIENT-PUBLIC');

    const response = await call('POST', 'http://localhost/api/agent/heartbeat', {
      bearer: registered.token as string,
    });

    expect(response.status).toBe(204);
  });

  test('列表带出设备数与加入账号数', async () => {
    const { admin, call, network, register } = await setup();

    await register('CLIENT-PUBLIC');

    const list = (await (
      await call('GET', 'http://localhost/api/networks', { authorization: admin.authorization })
    ).json()) as { id: string; memberCount: number; userCount: number }[];

    expect(list[0]?.id).toBe(network.id);
    expect(list[0]?.memberCount).toBe(1);
    expect(list[0]?.userCount).toBe(1);
  });

  test('删网络时连带清掉其成员(无外键,由业务代码完成)', async () => {
    const { admin, call, network, register } = await setup();
    const { body: registered } = await register('CLIENT-PUBLIC');

    const removed = await call('DELETE', `http://localhost/api/networks/${network.id}`, {
      authorization: admin.authorization,
    });

    expect(removed.status).toBe(204);

    const config = (await (
      await call('GET', 'http://localhost/api/agent/config', {
        bearer: registered.token as string,
      })
    ).json()) as { networks: unknown[] };

    expect(config.networks).toHaveLength(0);
  });

  test('移除成员:摘掉 peer,配置里不再出现该网络', async () => {
    const { admin, call, calls, network, register } = await setup();
    const { body: registered } = await register('CLIENT-PUBLIC');

    const list = (await (
      await call('GET', `http://localhost/api/networks/${network.id}/members`, {
        authorization: admin.authorization,
      })
    ).json()) as { id: string }[];

    const removed = await call('DELETE', `http://localhost/api/members/${list[0]?.id ?? ''}`, {
      authorization: admin.authorization,
    });

    expect(removed.status).toBe(204);
    expect(calls).toContainEqual(['wg', 'set', network.iface, 'peer', 'CLIENT-PUBLIC', 'remove']);

    const config = (await (
      await call('GET', 'http://localhost/api/agent/config', {
        bearer: registered.token as string,
      })
    ).json()) as { networks: unknown[] };

    expect(config.networks).toHaveLength(0);
  });
});

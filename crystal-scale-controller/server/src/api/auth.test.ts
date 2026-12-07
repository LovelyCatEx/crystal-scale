import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';

import { authApi } from '@/api/auth';
import { networksApi } from '@/api/networks';
import { usersApi } from '@/api/users';
import { createDatabase } from '@/db/database';
import type { Runner, SpawnDaemon } from '@/wg/exec';

type App = { handle: (request: Request) => Promise<Response> };

const noDaemon: SpawnDaemon = () => ({ stop: () => {} });

const runner: Runner = async (command) => {
  if (command[1] === 'genkey') return 'PRIVATE-KEY\n';
  if (command[1] === 'pubkey') return 'PUBLIC-KEY\n';

  return '';
};

function setup() {
  const db = createDatabase(':memory:');
  const app: App = new Elysia()
    .use(authApi({ db }))
    .use(usersApi({ db }))
    .use(networksApi({ db, run: runner, daemon: noDaemon, platform: 'linux' }));

  const call = (method: string, url: string, body?: unknown, authorization?: string) =>
    app.handle(
      new Request(url, {
        method,
        headers: {
          ...(authorization === undefined ? {} : { authorization }),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  return { call };
}

const bearer = (token: string) => `Bearer ${token}`;

async function loginAs(call: ReturnType<typeof setup>['call'], username = 'admin') {
  const init = await call('POST', 'http://localhost/api/auth/init', {
    username,
    password: 'secret-pass',
  });
  const { token } = (await init.json()) as { token: string };

  return bearer(token);
}

describe('auth api', () => {
  test('无账号时 state 为未初始化', async () => {
    const { call } = setup();
    const body = (await (await call('GET', 'http://localhost/api/auth/state')).json()) as unknown;

    expect(body).toEqual({ initialized: false });
  });

  test('init 建账号并签发令牌;重复 init 被拒', async () => {
    const { call } = setup();
    const response = await call('POST', 'http://localhost/api/auth/init', {
      username: 'admin',
      password: 'secret-pass',
    });
    const { token } = (await response.json()) as { token: string };

    expect(response.status).toBe(201);
    expect(typeof token).toBe('string');

    const me = (await (
      await call('GET', 'http://localhost/api/auth/me', undefined, bearer(token))
    ).json()) as { username: string };

    expect(me.username).toBe('admin');

    const again = await call('POST', 'http://localhost/api/auth/init', {
      username: 'second',
      password: 'another-pass',
    });

    expect(again.status).toBe(409);
  });

  test('登录:错口令 401,对口令签发令牌', async () => {
    const { call } = setup();

    await call('POST', 'http://localhost/api/auth/init', {
      username: 'admin',
      password: 'secret-pass',
    });

    const denied = await call('POST', 'http://localhost/api/auth/login', {
      username: 'admin',
      password: 'wrong-pass',
    });

    expect(denied.status).toBe(401);

    const granted = await call('POST', 'http://localhost/api/auth/login', {
      username: 'admin',
      password: 'secret-pass',
    });
    const { token } = (await granted.json()) as { token: string };

    expect(granted.status).toBe(200);

    const me = (await (
      await call('GET', 'http://localhost/api/auth/me', undefined, bearer(token))
    ).json()) as { username: string };

    expect(me.username).toBe('admin');
  });

  test('管理端要令牌:无令牌 401,有效令牌可操作', async () => {
    const { call } = setup();

    expect((await call('GET', 'http://localhost/api/networks')).status).toBe(401);

    const authorization = await loginAs(call);

    expect((await call('GET', 'http://localhost/api/networks', undefined, authorization)).status) //
      .toBe(200);
  });

  test('伪造令牌被拒', async () => {
    const { call } = setup();

    await loginAs(call);

    expect(
      (await call('GET', 'http://localhost/api/networks', undefined, 'Bearer not-a-jwt')).status,
    ).toBe(401);
  });

  test('用户管理:新建后可登录,重名 409,列表带已加入网络', async () => {
    const { call } = setup();
    const authorization = await loginAs(call);

    const created = await call(
      'POST',
      'http://localhost/api/users',
      { username: 'friend', password: 'friend-pass' },
      authorization,
    );

    expect(created.status).toBe(201);

    const duplicate = await call(
      'POST',
      'http://localhost/api/users',
      { username: 'friend', password: 'other-pass' },
      authorization,
    );

    expect(duplicate.status).toBe(409);

    const login = await call('POST', 'http://localhost/api/auth/login', {
      username: 'friend',
      password: 'friend-pass',
    });

    expect(login.status).toBe(200);

    const list = (await (
      await call('GET', 'http://localhost/api/users', undefined, authorization)
    ).json()) as { username: string; networks: unknown[] }[];

    expect(list.map((row) => row.username)).toEqual(['admin', 'friend']);
    expect(list.every((row) => Array.isArray(row.networks))).toBe(true);
  });
});

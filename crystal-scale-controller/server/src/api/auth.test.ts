import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';

import { authApi } from '@/api/auth';
import { networksApi } from '@/api/networks';
import { createDatabase } from '@/db/database';
import type { Runner, SpawnDaemon } from '@/wg/exec';

type App = { handle: (request: Request) => Promise<Response> };

const runner: Runner = async (command) => {
  if (command[1] === 'genkey') return 'PRIVATE-KEY\n';
  if (command[1] === 'pubkey') return 'PUBLIC-KEY\n';

  return '';
};

const noDaemon: SpawnDaemon = () => ({ stop: () => {} });

function setup() {
  const db = createDatabase(':memory:');
  const app: App = new Elysia()
    .use(authApi({ db }))
    .use(networksApi({ db, run: runner, daemon: noDaemon, platform: 'linux' }));

  const call = (method: string, url: string, body?: unknown, cookie?: string) =>
    app.handle(
      new Request(url, {
        method,
        headers: {
          ...(cookie === undefined ? {} : { cookie }),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  return { call };
}

/** 只取 `name=value` 部分,丢掉的属性不参与回传。 */
function cookieOf(response: Response): string {
  const header = response.headers.get('set-cookie') ?? '';

  return header.split(';')[0] ?? '';
}

describe('auth api', () => {
  test('无账号时 state 为未初始化、未登录', async () => {
    const { call } = setup();
    const body = (await (await call('GET', 'http://localhost/api/auth/state')).json()) as {
      initialized: boolean;
      authenticated: boolean;
    };

    expect(body).toEqual({ initialized: false, authenticated: false });
  });

  test('init 建账号并直接登录;重复 init 被拒', async () => {
    const { call } = setup();
    const response = await call('POST', 'http://localhost/api/auth/init', {
      username: 'admin',
      password: 'secret-pass',
    });
    const cookie = cookieOf(response);
    const state = (await (
      await call('GET', 'http://localhost/api/auth/state', undefined, cookie)
    ).json()) as { initialized: boolean; authenticated: boolean };

    expect(response.status).toBe(201);
    expect(cookie).toContain('crystal_scale_session=');
    expect(state).toEqual({ initialized: true, authenticated: true });

    const again = await call('POST', 'http://localhost/api/auth/init', {
      username: 'second',
      password: 'another-pass',
    });

    expect(again.status).toBe(409);
  });

  test('登录:错口令 401,对口令发放会话', async () => {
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
    const cookie = cookieOf(granted);

    expect(granted.status).toBe(200);
    expect(cookie).toContain('crystal_scale_session=');
  });

  test('管理端受守卫保护:无会话 401,有会话可操作', async () => {
    const { call } = setup();

    expect((await call('GET', 'http://localhost/api/networks')).status).toBe(401);

    const init = await call('POST', 'http://localhost/api/auth/init', {
      username: 'admin',
      password: 'secret-pass',
    });
    const cookie = cookieOf(init);

    expect((await call('GET', 'http://localhost/api/networks', undefined, cookie)).status).toBe(
      200,
    );
  });

  test('登出后会话失效', async () => {
    const { call } = setup();
    const init = await call('POST', 'http://localhost/api/auth/init', {
      username: 'admin',
      password: 'secret-pass',
    });
    const cookie = cookieOf(init);

    const loggedOut = await call('POST', 'http://localhost/api/auth/logout', undefined, cookie);

    expect(loggedOut.status).toBe(204);

    const state = (await (
      await call('GET', 'http://localhost/api/auth/state', undefined, cookie)
    ).json()) as { authenticated: boolean };

    expect(state.authenticated).toBe(false);
  });
});

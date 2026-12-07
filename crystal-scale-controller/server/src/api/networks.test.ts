import type { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';

import { networksApi } from '@/api/networks';
import { openDb } from '@/db';
import type { Runner } from '@/wg/exec';

/** 只用到 handle,按结构取类型,免得把 Elysia 的完整泛型拖进签名。 */
type App = { handle: (request: Request) => Promise<Response> };

/**
 * 记录每条命令,并按 `wg genkey` / `wg pubkey` 的调用位置返回假密钥。
 * 这样 wg 相关逻辑能在没有 wg 的机器上被验证。
 */
function fakeRunner() {
  const calls: string[][] = [];

  const run: Runner = async (command, stdin) => {
    calls.push(stdin === undefined ? command : [...command, `stdin:${stdin.trim()}`]);

    if (command[1] === 'genkey') return 'PRIVATE-KEY\n';
    if (command[1] === 'pubkey') return 'PUBLIC-KEY\n';

    return '';
  };

  return { calls, run };
}

function setup() {
  const db: Database = openDb(':memory:');
  const { calls, run } = fakeRunner();
  const app: App = new Elysia().use(networksApi({ db, run }));

  return { calls, app };
}

function post(app: App, body: unknown) {
  return app.handle(
    new Request('http://localhost/api/networks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

describe('networks api', () => {
  test('建网络:分配资源、真的去建接口、不返回私钥', async () => {
    const { app, calls } = setup();
    const response = await post(app, { name: '游戏专用' });
    const body = (await response.json()) as Record<string, unknown>;
    const iface = body.iface as string;

    expect(response.status).toBe(201);
    expect(body.cidr).toBe('100.64.1.0/24');
    expect(body.port).toBe(51820);
    expect(iface).toBe(`wg-${body.id as string}`);
    expect(body.pubkey).toBe('PUBLIC-KEY');
    expect(body.private_key).toBeUndefined();

    expect(calls).toContainEqual(['ip', 'link', 'add', iface, 'type', 'wireguard']);
    expect(calls).toContainEqual(['ip', 'addr', 'add', '100.64.1.1/24', 'dev', iface]);
    expect(calls).toContainEqual(['ip', 'link', 'set', iface, 'up']);
  });

  test('第二个网络换到下一个端口和网段', async () => {
    const { app } = setup();

    await post(app, { name: '第一' });
    const second = (await (await post(app, { name: '第二' })).json()) as Record<string, unknown>;

    expect(second.cidr).toBe('100.64.2.0/24');
    expect(second.port).toBe(51821);
  });

  test('列表按创建顺序返回,且不含私钥', async () => {
    const { app } = setup();

    await post(app, { name: '第一' });
    await post(app, { name: '第二' });

    const list = (await (await app.handle(new Request('http://localhost/api/networks'))).json()) as
      Record<string, unknown>[];

    expect(list.map((row) => row.name)).toEqual(['第一', '第二']);
    expect(list.every((row) => row.private_key === undefined)).toBe(true);
  });

  test('建接口失败时不写库', async () => {
    const db: Database = openDb(':memory:');
    const run: Runner = async (command, stdin) => {
      if (command[1] === 'genkey') return 'PRIVATE-KEY\n';
      if (command[1] === 'pubkey') return 'PUBLIC-KEY\n';

      throw new Error(`ip: not found (${command.join(' ')}, ${String(stdin)})`);
    };
    const app: App = new Elysia().use(networksApi({ db, run }));

    const response = await post(app, { name: '会失败' });

    expect(response.status).toBe(500);
    expect((db.query('SELECT COUNT(*) AS n FROM networks').get() as { n: number }).n).toBe(0);
  });

  test('删除:先拆接口再删记录,未知 id 返回 404', async () => {
    const { app, calls } = setup();
    const created = (await (await post(app, { name: '临时' })).json()) as Record<string, unknown>;

    const removed = await app.handle(
      new Request(`http://localhost/api/networks/${created.id as string}`, { method: 'DELETE' }),
    );

    expect(removed.status).toBe(204);
    expect(calls).toContainEqual(['ip', 'link', 'del', created.iface as string]);

    const missing = await app.handle(
      new Request('http://localhost/api/networks/nope', { method: 'DELETE' }),
    );

    expect(missing.status).toBe(404);
  });
});

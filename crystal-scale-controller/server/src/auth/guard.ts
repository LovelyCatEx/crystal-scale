import { currentUser } from '@/auth/user';
import type { Db } from '@/db/database';

/**
 * 认证钩子:解析 Bearer JWT,把账号作为 `authenticatedUser` 注入 ctx。
 *
 * 用**本地** derive(不加 `as: 'scoped'`)——scoped 会作用到所在实例的全部路由,
 * 把同一实例里的公开接口(登录等)一起挡住。本地钩子只作用于本实例注册的路由,
 * 合并进父实例时随路由一起搬运,不会外溢。
 */
export function authDerive(db: Db) {
  return async ({ request }: { request: Request }) => ({
    authenticatedUser: await currentUser(db, request),
  });
}

export function authCheck({
  authenticatedUser,
  set,
}: {
  authenticatedUser: unknown;
  set: { status?: number | string };
}) {
  if (authenticatedUser === null) {
    set.status = 401;

    return { message: 'unauthorized' };
  }

  return undefined;
}

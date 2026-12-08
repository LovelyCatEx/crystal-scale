import { currentUser } from '@/auth/user';
import type { Db } from '@/db/database';

/**
 * 认证钩子:解析 Bearer JWT,将账号以 `authenticatedUser` 注入 ctx。
 *
 * 使用**本地** derive,不加 `as: 'scoped'`。scoped 的作用范围为所在实例的全部路由,
 * 会连带拦截同一实例中的公开接口;本地钩子仅作用于本实例注册的路由,
 * 合并至父实例时随路由迁移,不向外溢出。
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

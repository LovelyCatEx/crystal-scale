import type { Database } from 'bun:sqlite';

import { currentAccount } from '@/auth/session';

/**
 * 管理端守卫:只校验是否已登录,不做角色区分。
 * 作为局部钩子放在路由定义之前,仅作用于所在实例注册的路由。
 */
export function requireAdmin(db: Database) {
  return ({ request, set }: { request: Request; set: { status?: number | string } }) => {
    if (currentAccount(db, request) === null) {
      set.status = 401;

      return { message: 'unauthorized' };
    }
  };
}

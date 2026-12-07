import { signToken } from '@/auth/jwt';
import type { Db } from '@/db/database';
import { accounts } from '@/db/schema';

export const TEST_USERNAME = 'admin';
export const TEST_PASSWORD = 'secret-pass';

/** 口令哈希较慢,一次生成在多个用例间复用。 */
let cachedHash: Promise<string> | undefined;

function testHash(): Promise<string> {
  cachedHash ??= Bun.password.hash(TEST_PASSWORD);

  return cachedHash;
}

export type SeededAdmin = {
  /** 直接可用的 `Authorization` 头 */
  authorization: string;
  username: string;
  password: string;
};

/** 测试夹具:投放一个账号并签发令牌,跳过登录路径。 */
export async function seedAdmin(db: Db): Promise<SeededAdmin> {
  const id = 'account-test';

  db.insert(accounts)
    .values({ id, username: TEST_USERNAME, passwordHash: await testHash(), createdAt: Date.now() })
    .run();

  return {
    authorization: `Bearer ${await signToken({ accountId: id, username: TEST_USERNAME })}`,
    username: TEST_USERNAME,
    password: TEST_PASSWORD,
  };
}

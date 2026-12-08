import { createHash, randomBytes } from 'node:crypto';

/** 设备访问令牌:仅保存摘要,明文只在注册响应中出现一次。 */
export function newToken(): string {
  return randomBytes(24).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

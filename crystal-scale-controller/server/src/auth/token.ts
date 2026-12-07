import { createHash, randomBytes } from 'node:crypto';

/** 设备访问令牌:只保存摘要,明文仅在注册响应里出现一次。 */
export function newToken(): string {
  return randomBytes(24).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

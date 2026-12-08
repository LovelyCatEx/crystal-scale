import { SignJWT, jwtVerify } from 'jose';

/**
 * 未配置 `JWT_SECRET` 时使用的默认密钥:提供默认值以支持零配置启动。
 * 该默认值公开可查,可据此伪造令牌;对外部署必须覆盖。
 */
const DEFAULT_SECRET = 'crystal-scale-insecure-default-secret';

const TOKEN_TTL = '7d';

export type TokenPayload = {
  accountId: string;
  username: string;
};

function signingKey(): Uint8Array {
  return new TextEncoder().encode(process.env.JWT_SECRET ?? DEFAULT_SECRET);
}

export function signToken(payload: TokenPayload): Promise<string> {
  return new SignJWT({ username: payload.username })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.accountId)
    .setIssuedAt()
    .setExpirationTime(TOKEN_TTL)
    .sign(signingKey());
}

export async function verifyToken(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, signingKey());

    if (typeof payload.sub !== 'string' || typeof payload.username !== 'string') return null;

    return { accountId: payload.sub, username: payload.username };
  } catch {
    return null;
  }
}

import { authorizedFetch, clearToken, getToken, readJson, setToken } from '@/api/client';

export type AuthState = {
  initialized: boolean;
};

export type CurrentUser = {
  id: string;
  username: string;
};

export function fetchAuthState(): Promise<AuthState> {
  return fetch('/api/auth/state', { credentials: 'same-origin' }).then((r) => readJson<AuthState>(r));
}

/** 令牌失效时清掉本地副本并返回 null,让调用方回到登录页。 */
export async function fetchCurrentUser(): Promise<CurrentUser | null> {
  if (getToken() === null) return null;

  const response = await authorizedFetch('/api/auth/me');

  if (response.status === 401) {
    clearToken();

    return null;
  }

  return readJson<CurrentUser>(response);
}

async function signIn(url: string, username: string, password: string): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const { token } = await readJson<{ token: string }>(response);

  setToken(token);
}

export async function initWithCredentials(username: string, password: string): Promise<void> {
  await signIn('/api/auth/init', username, password);
}

export async function loginAccount(username: string, password: string): Promise<void> {
  await signIn('/api/auth/login', username, password);
}

/** 会话只存在于客户端,登出即丢弃令牌。 */
export function logout(): void {
  clearToken();
}

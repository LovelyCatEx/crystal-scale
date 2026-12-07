const TOKEN_KEY = 'crystal-scale.token';

export function getToken(): string | null {
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  window.localStorage.removeItem(TOKEN_KEY);
}

function authHeaders(): Record<string, string> {
  const token = getToken();

  return token === null ? {} : { authorization: `Bearer ${token}` };
}

/** 所有管理端请求都走这里:统一带上 localStorage 里的 JWT。 */
export function authorizedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  return fetch(input, {
    ...init,
    credentials: 'same-origin',
    headers: { ...authHeaders(), ...(init.headers ?? {}) },
  });
}

export async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.text();

    throw new Error(body === '' ? `HTTP ${response.status}` : body);
  }

  return (await response.json()) as T;
}

export async function sendVoid(response: Promise<Response>): Promise<void> {
  const resolved = await response;

  if (!resolved.ok) {
    const body = await resolved.text();

    throw new Error(body === '' ? `HTTP ${resolved.status}` : body);
  }
}

export function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

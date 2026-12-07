export type AuthState = {
  initialized: boolean;
  authenticated: boolean;
};

async function post(url: string, body?: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
}

export async function fetchAuthState(): Promise<AuthState> {
  const response = await fetch('/api/auth/state', { credentials: 'same-origin' });

  if (!response.ok) throw new Error(`auth state ${response.status}`);

  return (await response.json()) as AuthState;
}

export function initAccount(username: string, password: string): Promise<Response> {
  return post('/api/auth/init', { username, password });
}

export function loginAccount(username: string, password: string): Promise<Response> {
  return post('/api/auth/login', { username, password });
}

export function logoutAccount(): Promise<Response> {
  return post('/api/auth/logout');
}

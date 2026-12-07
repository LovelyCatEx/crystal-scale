import { authorizedFetch, readJson } from '@/api/client';

export type UserSummary = {
  id: string;
  username: string;
  createdAt: number;
  networks: { id: string; name: string }[];
};

export function fetchUsers(): Promise<UserSummary[]> {
  return authorizedFetch('/api/users').then((r) => readJson<UserSummary[]>(r));
}

export function createUser(username: string, password: string): Promise<UserSummary> {
  return authorizedFetch('/api/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  }).then((r) => readJson<UserSummary>(r));
}

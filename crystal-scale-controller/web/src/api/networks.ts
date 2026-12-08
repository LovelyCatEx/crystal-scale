import { authorizedFetch, readJson, sendVoid } from '@/api/client';

export type NetworkSummary = {
  id: string;
  name: string;
  cidr: string;
  iface: string;
  port: number;
  invite: string;
  pubkey: string;
  createdAt: number;
  memberCount: number;
  userCount: number;
};

export type MemberSummary = {
  id: string;
  networkId: string;
  deviceId: string;
  ip: string;
  label: string | null;
  enabled: boolean;
  createdAt: number;
  deviceName: string;
  platform: string;
};

export type JoinedNetwork = NetworkSummary & { joinedAt: number };
export function fetchJoinedNetworks(): Promise<JoinedNetwork[]> {
  return authorizedFetch('/api/networks/joined').then((r) => readJson<JoinedNetwork[]>(r));
}

export function joinNetwork(
  invite: string,
): Promise<{ id: string; name: string; cidr: string; port: number }> {
  return authorizedFetch('/api/networks/join', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ invite }),
  }).then((r) => readJson<{ id: string; name: string; cidr: string; port: number }>(r));
}

export function fetchNetworks(): Promise<NetworkSummary[]> {
  return authorizedFetch('/api/networks').then((r) => readJson<NetworkSummary[]>(r));
}

export function createNetwork(name: string): Promise<NetworkSummary> {
  return authorizedFetch('/api/networks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  }).then((r) => readJson<NetworkSummary>(r));
}

export function resetInvite(id: string): Promise<{ invite: string }> {
  return authorizedFetch(`/api/networks/${id}/invite/reset`, { method: 'POST' }).then((r) =>
    readJson<{ invite: string }>(r),
  );
}

export function deleteNetwork(id: string): Promise<void> {
  return sendVoid(authorizedFetch(`/api/networks/${id}`, { method: 'DELETE' }));
}

export function fetchMembers(id: string): Promise<MemberSummary[]> {
  return authorizedFetch(`/api/networks/${id}/members`).then((r) => readJson<MemberSummary[]>(r));
}

export function removeMember(id: string): Promise<void> {
  return sendVoid(authorizedFetch(`/api/members/${id}`, { method: 'DELETE' }));
}

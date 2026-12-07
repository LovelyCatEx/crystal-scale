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

async function read<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.text();

    throw new Error(body === '' ? `HTTP ${response.status}` : body);
  }

  return (await response.json()) as T;
}

async function send(response: Promise<Response>): Promise<void> {
  const resolved = await response;

  if (!resolved.ok) {
    const body = await resolved.text();

    throw new Error(body === '' ? `HTTP ${resolved.status}` : body);
  }
}

export function fetchNetworks(): Promise<NetworkSummary[]> {
  return fetch('/api/networks', { credentials: 'same-origin' }).then((r) => read<NetworkSummary[]>(r));
}

export function createNetwork(name: string): Promise<NetworkSummary> {
  return fetch('/api/networks', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  }).then((r) => read<NetworkSummary>(r));
}

export function resetInvite(id: string): Promise<{ invite: string }> {
  return fetch(`/api/networks/${id}/invite/reset`, {
    method: 'POST',
    credentials: 'same-origin',
  }).then((r) => read<{ invite: string }>(r));
}

export function deleteNetwork(id: string): Promise<void> {
  return send(fetch(`/api/networks/${id}`, { method: 'DELETE', credentials: 'same-origin' }));
}

export function fetchMembers(id: string): Promise<MemberSummary[]> {
  return fetch(`/api/networks/${id}/members`, { credentials: 'same-origin' }).then((r) =>
    read<MemberSummary[]>(r),
  );
}

export function removeMember(id: string): Promise<void> {
  return send(fetch(`/api/members/${id}`, { method: 'DELETE', credentials: 'same-origin' }));
}

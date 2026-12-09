import { randomBytes } from 'node:crypto';

/** 网段自 100.64.1.0/24 起;100.64.0.0/24 预留基础设施。 */
const CIDR_BASE = '100.64';
const CIDR_FIRST = 1;
const CIDR_LAST = 254;

/** 端口从 52120 起顺序分配;范围宽度即网络数量上限。 */
const PORT_FIRST = 52120;
const PORT_LAST = 52200;

/** 成员地址自 `.2` 起;`.1` 保留给 hub;`.0` 与 `.255` 不可分配。 */
const HOST_FIRST = 2;
const HOST_LAST = 254;

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function nextPort(used: number[]): number {
  for (let port = PORT_FIRST; port <= PORT_LAST; port += 1) {
    if (!used.includes(port)) return port;
  }

  throw new Error('port pool exhausted');
}

export function nextCidr(used: string[]): string {
  for (let n = CIDR_FIRST; n <= CIDR_LAST; n += 1) {
    const cidr = `${CIDR_BASE}.${n}.0/24`;

    if (!used.includes(cidr)) return cidr;
  }

  throw new Error('subnet pool exhausted');
}

/** `100.64.3.0/24` → `100.64.3` */
function baseOf(cidr: string): string {
  return cidr.split('/')[0].split('.').slice(0, 3).join('.');
}

export function hubAddress(cidr: string): string {
  return `${baseOf(cidr)}.1`;
}

export function nextMemberIp(cidr: string, used: string[]): string {
  const base = baseOf(cidr);

  for (let host = HOST_FIRST; host <= HOST_LAST; host += 1) {
    const ip = `${base}.${host}`;

    if (!used.includes(ip)) return ip;
  }

  throw new Error('address pool exhausted');
}

/** 网络 id 同时作为网卡名称的后缀(`wg-<id>`),8 位十六进制。 */
export function newId(): string {
  return randomBytes(4).toString('hex');
}

export function inviteCode(): string {
  const chars = Array.from(
    randomBytes(8),
    (byte) => INVITE_ALPHABET[byte % INVITE_ALPHABET.length],
  );

  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

import { describe, expect, test } from 'bun:test';

import {
  hubAddress,
  inviteCode,
  newId,
  nextCidr,
  nextMemberIp,
  nextPort,
} from '@/alloc/allocator';

describe('allocator', () => {
  test('端口从 51820 起,跳过已用', () => {
    expect(nextPort([])).toBe(51820);
    expect(nextPort([51820, 51821])).toBe(51822);
    expect(nextPort([51822])).toBe(51820);
  });

  test('网段从 100.64.1.0/24 起,100.64.0.0/24 不分配', () => {
    expect(nextCidr([])).toBe('100.64.1.0/24');
    expect(nextCidr(['100.64.1.0/24'])).toBe('100.64.2.0/24');
  });

  test('hub 取 .1,成员从 .2 起', () => {
    expect(hubAddress('100.64.3.0/24')).toBe('100.64.3.1');
    expect(nextMemberIp('100.64.3.0/24', [])).toBe('100.64.3.2');
    expect(nextMemberIp('100.64.3.0/24', ['100.64.3.2'])).toBe('100.64.3.3');
  });

  test('接口名可用作 ifname(id 为 8 位十六进制)', () => {
    expect(newId()).toMatch(/^[0-9a-f]{8}$/);
    expect(`wg-${newId()}`.length).toBeLessThanOrEqual(16);
  });

  test('邀请码格式', () => {
    expect(inviteCode()).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  });
});

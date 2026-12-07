import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const networks = sqliteTable('networks', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  cidr: text('cidr').notNull().unique(),
  iface: text('iface').notNull().unique(),
  port: integer('port').notNull().unique(),
  invite: text('invite').notNull().unique(),
  /** hub 自己的公钥,下发给成员用 */
  pubkey: text('pubkey').notNull(),
  privateKey: text('private_key').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const devices = sqliteTable('devices', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  platform: text('platform').notNull(),
  /** 访问令牌只存摘要,明文仅在注册响应出现一次 */
  tokenHash: text('token_hash').notNull().unique(),
  lastSeen: integer('last_seen'),
  createdAt: integer('created_at').notNull(),
});

export const members = sqliteTable(
  'members',
  {
    id: text('id').primaryKey(),
    /** 表间关系由业务代码维护,不建外键 */
    networkId: text('network_id').notNull(),
    deviceId: text('device_id').notNull(),
    pubkey: text('pubkey').notNull(),
    ip: text('ip').notNull(),
    label: text('label'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('members_network_ip').on(table.networkId, table.ip),
    uniqueIndex('members_network_pubkey').on(table.networkId, table.pubkey),
    uniqueIndex('members_network_device').on(table.networkId, table.deviceId),
  ],
);

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  accountId: text('account_id').notNull(),
  expiresAt: integer('expires_at').notNull(),
  createdAt: integer('created_at').notNull(),
});

export type Network = typeof networks.$inferSelect;
export type Device = typeof devices.$inferSelect;
export type Member = typeof members.$inferSelect;
export type Account = typeof accounts.$inferSelect;

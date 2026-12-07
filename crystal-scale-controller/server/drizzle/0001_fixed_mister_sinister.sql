PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_members` (
	`id` text PRIMARY KEY NOT NULL,
	`network_id` text NOT NULL,
	`device_id` text NOT NULL,
	`pubkey` text NOT NULL,
	`ip` text NOT NULL,
	`label` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_members`("id", "network_id", "device_id", "pubkey", "ip", "label", "enabled", "created_at") SELECT "id", "network_id", "device_id", "pubkey", "ip", "label", "enabled", "created_at" FROM `members`;--> statement-breakpoint
DROP TABLE `members`;--> statement-breakpoint
ALTER TABLE `__new_members` RENAME TO `members`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `members_network_ip` ON `members` (`network_id`,`ip`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_network_pubkey` ON `members` (`network_id`,`pubkey`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_network_device` ON `members` (`network_id`,`device_id`);--> statement-breakpoint
CREATE TABLE `__new_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_sessions`("token_hash", "account_id", "expires_at", "created_at") SELECT "token_hash", "account_id", "expires_at", "created_at" FROM `sessions`;--> statement-breakpoint
DROP TABLE `sessions`;--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;
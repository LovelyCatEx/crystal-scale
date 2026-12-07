CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_username_unique` ON `accounts` (`username`);--> statement-breakpoint
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`platform` text NOT NULL,
	`token_hash` text NOT NULL,
	`last_seen` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_token_hash_unique` ON `devices` (`token_hash`);--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`network_id` text NOT NULL,
	`device_id` text NOT NULL,
	`pubkey` text NOT NULL,
	`ip` text NOT NULL,
	`label` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`network_id`) REFERENCES `networks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `members_network_ip` ON `members` (`network_id`,`ip`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_network_pubkey` ON `members` (`network_id`,`pubkey`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_network_device` ON `members` (`network_id`,`device_id`);--> statement-breakpoint
CREATE TABLE `networks` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`cidr` text NOT NULL,
	`iface` text NOT NULL,
	`port` integer NOT NULL,
	`invite` text NOT NULL,
	`pubkey` text NOT NULL,
	`private_key` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `networks_cidr_unique` ON `networks` (`cidr`);--> statement-breakpoint
CREATE UNIQUE INDEX `networks_iface_unique` ON `networks` (`iface`);--> statement-breakpoint
CREATE UNIQUE INDEX `networks_port_unique` ON `networks` (`port`);--> statement-breakpoint
CREATE UNIQUE INDEX `networks_invite_unique` ON `networks` (`invite`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);

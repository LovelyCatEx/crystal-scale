CREATE TABLE `user_networks` (
	`user_id` text NOT NULL,
	`network_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `network_id`)
);

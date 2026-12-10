ALTER TABLE `auth_user` DROP INDEX `auth_user_legacy_id_idx`;--> statement-breakpoint
ALTER TABLE `auth_user` DROP COLUMN `legacy_id`;
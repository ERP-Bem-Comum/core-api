ALTER TABLE `par_acts` DROP INDEX `par_acts_legacy_id_idx`;--> statement-breakpoint
ALTER TABLE `par_collaborators` DROP INDEX `par_collaborators_legacy_id_idx`;--> statement-breakpoint
ALTER TABLE `par_financiers` DROP INDEX `par_financiers_legacy_id_idx`;--> statement-breakpoint
ALTER TABLE `par_suppliers` DROP INDEX `par_suppliers_legacy_id_idx`;--> statement-breakpoint
ALTER TABLE `par_user_profiles` DROP INDEX `par_user_profiles_legacy_id_idx`;--> statement-breakpoint
ALTER TABLE `par_acts` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `par_collaborators` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `par_financiers` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `par_suppliers` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `par_user_profiles` DROP COLUMN `legacy_id`;
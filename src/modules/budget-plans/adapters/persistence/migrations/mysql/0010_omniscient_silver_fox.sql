ALTER TABLE `bgp_budget_plans` DROP INDEX `bgp_budget_plans_legacy_id_uq`;--> statement-breakpoint
ALTER TABLE `bgp_budget_results` DROP INDEX `bgp_budget_results_legacy_id_uq`;--> statement-breakpoint
ALTER TABLE `bgp_budgets` DROP INDEX `bgp_budgets_legacy_id_uq`;--> statement-breakpoint
ALTER TABLE `bgp_categories` DROP INDEX `bgp_categories_legacy_id_uq`;--> statement-breakpoint
ALTER TABLE `bgp_cost_centers` DROP INDEX `bgp_cost_centers_legacy_id_uq`;--> statement-breakpoint
ALTER TABLE `bgp_subcategories` DROP INDEX `bgp_subcategories_legacy_id_uq`;--> statement-breakpoint
ALTER TABLE `bgp_budget_plans` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `bgp_budget_results` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `bgp_budgets` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `bgp_categories` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `bgp_cost_centers` DROP COLUMN `legacy_id`;--> statement-breakpoint
ALTER TABLE `bgp_subcategories` DROP COLUMN `legacy_id`;
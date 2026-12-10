-- Custom SQL migration file, put your code below! --
DELETE FROM `auth_role_permission` WHERE `permission_id` IN (SELECT `id` FROM `auth_permission` WHERE `name` = 'etl:mass-approver');--> statement-breakpoint
DELETE FROM `auth_permission` WHERE `name` = 'etl:mass-approver';

-- fin_document_identities — reserva das identidades fiscais de cada documento (duplicidade).
--
-- ENGINE/CHARSET inseridos MANUALMENTE: o drizzle-kit não os emite, e sem eles a tabela herda o
-- default do servidor — que difere entre a instância de dev e a de produção. As demais migrations
-- deste módulo fazem o mesmo (ver 0000, 0001, 0003, 0048, 0057). Nada mais foi editado à mão.
--
-- Sem backfill de propósito: produção pode ter duplicatas anteriores a esta tabela, e o backfill
-- falharia na PK. A reserva nasce quando o documento é gravado.
CREATE TABLE `fin_document_identities` (
	`identity_key` varchar(512) COLLATE utf8mb4_bin NOT NULL,
	`document_id` varchar(36) COLLATE utf8mb4_bin NOT NULL,
	`kind` varchar(16) NOT NULL,
	CONSTRAINT `fin_document_identities_identity_key` PRIMARY KEY(`identity_key`),
	CONSTRAINT `fin_document_identities_kind_chk` CHECK(`fin_document_identities`.`kind` IN ('access-key','supplier-number'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `fin_document_identities` ADD CONSTRAINT `fin_document_identities_document_id_fk` FOREIGN KEY (`document_id`) REFERENCES `fin_documents`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `fin_document_identities_document_id_idx` ON `fin_document_identities` (`document_id`);
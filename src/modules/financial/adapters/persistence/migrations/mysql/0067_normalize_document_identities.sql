-- Reservas de fin_document_identities na regra nova: rascunho não ocupa a nota, e zeros à esquerda
-- de número e série não diferenciam.
--
-- Gerada por `pnpm exec drizzle-kit generate --config db/drizzle/financial.ts --custom`; só o SQL
-- abaixo foi escrito à mão.
--
-- 1. Devolve a created_at de fin_documents e de fin_payables a data do primeiro registro da trilha,
--    quando ela é anterior: a gravação do documento regravava a coluna com a hora do momento. O passo 3
--    desempata pela do documento.
-- 2. Solta as reservas que a regra nova muda: as de rascunho e as de número ou série com zero à
--    esquerda. As demais já estão na forma certa e seguem com o dono atual.
-- 3. Reserva de novo, como a migration 0065, para todo documento lançado que ficou sem a chave. O
--    formato é o de identityKeyOf (document-identity.ts), com o mesmo limite de paridade da 0065.
--
-- Na colisão fica com a chave quem já a tem; entre os que não têm, o mais antigo (created_at, depois
-- id). Os demais ficam sem reserva, como o par legado da 0065, e seguem editáveis. Pode rodar de novo.
UPDATE `fin_documents` AS `d`
INNER JOIN (
	SELECT `document_id`, MIN(`occurred_at`) AS `born_at`
	FROM `fin_document_timeline`
	GROUP BY `document_id`
) AS `trail` ON `trail`.`document_id` = `d`.`id`
SET `d`.`created_at` = `trail`.`born_at`
WHERE `trail`.`born_at` < `d`.`created_at`;
--> statement-breakpoint
UPDATE `fin_payables` AS `p`
INNER JOIN (
	SELECT `target_id`, MIN(`occurred_at`) AS `born_at`
	FROM `fin_document_timeline`
	WHERE `target_kind` = 'Payable'
	GROUP BY `target_id`
) AS `trail` ON `trail`.`target_id` = `p`.`id`
SET `p`.`created_at` = `trail`.`born_at`
WHERE `trail`.`born_at` < `p`.`created_at`;
--> statement-breakpoint
DELETE `i`
FROM `fin_document_identities` AS `i`
INNER JOIN `fin_documents` AS `d` ON `d`.`id` = `i`.`document_id`
WHERE `d`.`status` = 'Draft'
	OR (
		`i`.`kind` = 'supplier-number'
		AND (
			REGEXP_LIKE(
				CAST(`d`.`document_number` AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin,
				'^[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]*0[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]*[^\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]'
			)
			OR REGEXP_LIKE(
				CAST(`d`.`series` AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin,
				'^[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]*0[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]*[^\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]'
			)
		)
	);
--> statement-breakpoint
INSERT INTO `fin_document_identities` (`identity_key`, `document_id`, `kind`)
SELECT `ranked`.`identity_key`, `ranked`.`document_id`, `ranked`.`kind`
FROM (
	SELECT
		`derived`.`identity_key`,
		`derived`.`document_id`,
		`derived`.`kind`,
		ROW_NUMBER() OVER (
			PARTITION BY `derived`.`identity_key`
			ORDER BY `derived`.`created_at`, `derived`.`document_id`
		) AS `position`
	FROM (
		SELECT
			CONCAT('access-key:', REGEXP_REPLACE(`d`.`access_key`, '[^0-9]', '')) COLLATE utf8mb4_bin AS `identity_key`,
			`d`.`id` AS `document_id`,
			'access-key' AS `kind`,
			`d`.`created_at` AS `created_at`
		FROM `fin_documents` AS `d`
		WHERE `d`.`status` NOT IN ('Draft', 'Refused')
			AND `d`.`type` = 'DANFE'
			AND REGEXP_REPLACE(`d`.`access_key`, '[^0-9]', '') <> ''
		UNION ALL
		SELECT
			CONCAT(
				'supplier-number:', `s`.`supplier_ref`, '|', `s`.`type`, '|',
				REPLACE(REPLACE(`s`.`document_number`, '\\', '\\\\'), '|', '\\|'), '|',
				REPLACE(REPLACE(`s`.`series`, '\\', '\\\\'), '|', '\\|')
			) COLLATE utf8mb4_bin AS `identity_key`,
			`s`.`id` AS `document_id`,
			'supplier-number' AS `kind`,
			`s`.`created_at` AS `created_at`
		FROM (
			SELECT
				`d`.`id`,
				`d`.`created_at`,
				CAST(`d`.`supplier_ref` AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin AS `supplier_ref`,
				CAST(`d`.`type` AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin AS `type`,
				REGEXP_REPLACE(REPLACE(UPPER(REGEXP_REPLACE(
					CAST(IFNULL(`d`.`document_number`, '') AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin,
					'^[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+|[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+$',
					''
				)), 'ß', 'SS'), '^0+(?=[\\s\\S])', '') AS `document_number`,
				REGEXP_REPLACE(REPLACE(UPPER(REGEXP_REPLACE(
					CAST(IFNULL(`d`.`series`, '') AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin,
					'^[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+|[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+$',
					''
				)), 'ß', 'SS'), '^0+(?=[\\s\\S])', '') AS `series`
			FROM `fin_documents` AS `d`
			WHERE `d`.`status` NOT IN ('Draft', 'Refused')
				AND `d`.`supplier_ref` IS NOT NULL
				AND `d`.`type` IS NOT NULL
		) AS `s`
		WHERE `s`.`document_number` <> ''
	) AS `derived`
) AS `ranked`
WHERE `ranked`.`position` = 1
	AND NOT EXISTS (
		SELECT 1 FROM `fin_document_identities` AS `taken`
		WHERE `taken`.`identity_key` = `ranked`.`identity_key`
	)
ON DUPLICATE KEY UPDATE `fin_document_identities`.`identity_key` = `fin_document_identities`.`identity_key`;

-- Backfill de fin_document_identities para os documentos anteriores à reserva (migration 0063).
--
-- Gerada por `pnpm exec drizzle-kit generate --config db/drizzle/financial.ts --custom`; só o SQL
-- abaixo foi escrito à mão.
--
-- A chave segue o formato de identityKeyOf (document-identity.ts): `access-key:<dígitos>` e
-- `supplier-number:<fornecedor>|<tipo>|<número>|<série>`, com número e série sem as pontas em branco
-- do JavaScript, em caixa alta, e `\` e `|` escapados por `\`. Documento em Refused não reserva.
-- Limite da paridade: a caixa alta é o UPPER do MySQL (mapeamento simples) mais `ß` -> `SS`. Os
-- demais caracteres cujo toUpperCase do JavaScript muda o comprimento (ligaduras como `ﬁ`, `ŉ`)
-- ficam com chave diferente da do domínio e se corrigem no próximo save do documento.
-- Na colisão fica com a chave o documento mais antigo (created_at, depois id); os demais ficam sem
-- reserva. Chave já reservada não é tocada, nem por save concorrente durante o deploy: a migration
-- pode rodar de novo.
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
		WHERE `d`.`status` <> 'Refused'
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
				REPLACE(UPPER(REGEXP_REPLACE(
					CAST(IFNULL(`d`.`document_number`, '') AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin,
					'^[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+|[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+$',
					''
				)), 'ß', 'SS') AS `document_number`,
				REPLACE(UPPER(REGEXP_REPLACE(
					CAST(IFNULL(`d`.`series`, '') AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin,
					'^[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+|[\\t\\n\\x{0B}\\f\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+$',
					''
				)), 'ß', 'SS') AS `series`
			FROM `fin_documents` AS `d`
			WHERE `d`.`status` <> 'Refused'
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

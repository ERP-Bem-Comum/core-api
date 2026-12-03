# Memory Index

- [Clock fixo em testes](feedback_clock_fixed_in_tests.md) — usar `ClockFixed` de `src/shared/adapters/clock-fixed.ts`; nunca objeto literal com `today()` cru (`PlainDate` é branded)
- [Auto-expire: decisão de lock](project_ctr_auto_expire_lock_decision.md) — `findExpirable` usa SELECT simples (leitura e save em transações separadas); coordenação entre instâncias é o `claimJobRun`
- [Outbox fanout por consumidor](project_outbox_fanout_consumer_id.md) — modelo a copiar (partners); divergências no financial (sem worker in-memory) e nas DLQs
- [markFailed virou OutboxFailure](reference_max_params_outbox_failure.md) — `max-params` resolvido com objeto `{now,errorTag,attempt}`, não com supressão
- [Adequar teste ≠ afrouxar (outbox fanout)](feedback_outbox_fanout_test_adequacy.md) — trocar a FONTE do dado (`eventos_processados`/progress), não só o argumento; `moveToDeadLetter` não apaga a origem
- [SQL | undefined em WHERE-builder](reference_sql_or_undefined_where_predicate.md) — `as SQL` e `!` colidem entre duas regras do oxlint; retornar `SQL | undefined` sem cast é o idioma
- [FOR UPDATE e errno na cadeia de cause](reference_for_update_and_error_propagation.md) — ADR-0020 não cita FOR UPDATE (só precedente); errno lido com `readDriverError`
- [Erro e transação no Drizzle](reference_drizzle_error_and_tx_semantics.md) — errno em `.cause` profundidade 1 para TODA query; tx faz rollback+release, sem retry; `values([])` é erro do builder
- [Save do documento vs ordem de lock](project_fin_document_hard_replace_lock_order.md) — diff de conjunto ou de linha não fecha deadlock de ORDEM contra `fin_remittance_payables`
- [Custo medido de mudar o schema](reference_schema_change_cost_measured.md) — cascata para em 2 arquivos; `format:check` reprova o JSON do drizzle-kit; fakes in-memory são cegos ao schema
- [NOT NULL + CHECK = 2 statements](reference_notnull_check_ddl_two_statements.md) — sem DEFAULT nem aviso; em tabela com linhas o CHECK falha 3819 e a migration fica pela metade
- [Extrair schema.sql consolidado](reference_schema_sql_extraction_toolkit.md) — `drizzle-kit export --dialect=mysql --sql` funciona e é determinístico; `--out` absoluto quebra; `ENGINE=` é sempre edição manual
- [Atlas lê o diretório do Drizzle](reference_atlas_reads_drizzle_dir.md) — `--dir-format` NÃO é o obstáculo; `migrate lint` é Atlas Pro — o gate viável é o replay num MySQL limpo
- Caminho absoluto em Bash numa worktree: vive na memória do `typescript-language-expert`, em `feedback-probe-precisa-de-cwd-explicito.md`

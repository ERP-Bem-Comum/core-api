# Agent Memory — mysql-database-expert

- [adr-0020-prohibitions](adr-0020-prohibitions.md) — ADR-0020 proíbe stored procs/triggers/eventos agendados no SGBD; lógica de negócio vive no TS
- [auto-expire-db-hypothesis-session](auto-expire-db-hypothesis-session.md) — hipóteses MySQL EVENT vs UPDATE vs read-model para o auto-expire de contratos
- [gap-lock-not-a-mutex-heuristic](gap-lock-not-a-mutex-heuristic.md) — FOR UPDATE/FOR SHARE sobre chave AUSENTE ou índice não-único não é mutex; vira deadlock 1213 no INSERT (fonte única da heurística)
- [remittance-toctou-789-lock-review](remittance-toctou-789-lock-review.md) — #789 CWE-367: FOR UPDATE por PK em fin_payables é a correção; ordenar ids no IN não muda nada; reserva com UNIQUE seria o estrutural
- [fin-remittance-payables-lock-order-review](fin-remittance-payables-lock-order-review.md) — releitura sob lock reabre o gap lock da #803; preferir a FK RESTRICT como autoridade; a ordem das FKs na migration decide a ordem de lock
- [rr-snapshot-only-first-consistent-read](rr-snapshot-only-first-consistent-read.md) — só a 1ª consistent read fixa snapshot em RR; locking read não fixa nem consome; Refman avisa que misturar os dois é frágil

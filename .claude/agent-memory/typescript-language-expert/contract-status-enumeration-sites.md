---
name: contract-status-enumeration-sites
description: Lista dos pontos que enumeram ContractStatus/ContractEvent e os estados do Amendment no módulo contracts — quais o compilador força e quais são buracos silenciosos (array/Set/Zod/CHECK SQL)
metadata:
  type: project
---

Ao adicionar um novo `ContractStatus` (estado refinado do agregado `Contract`) ou um novo
`ContractEvent['type']`, estes são os pontos a tocar. Levantado na auditoria do estado `Cancelled`
(ADR-0039). Caminhos relativos a `src/modules/contracts/`.

**Why:** o `tsc` e o `typescript/switch-exhaustiveness-check` do oxlint pegam switches sobre a union,
mas NÃO pegam allowlists em runtime (array/Set string-keyed, Zod enums, CHECK SQL). Esses são buracos
silenciosos — passam o typecheck e falham só em runtime/integração.

**How to apply:** ao revisar mudança que adiciona estado/evento, faça `git grep` por um valor
existente (ex.: `'Terminated'`, `'ContractEnded'`) em `src/` e cheque cada hit contra esta lista. A
lista pode ter envelhecido: o grep é a verdade, ela é o roteiro.

Pontos que o COMPILADOR força (switch exaustivo sobre a union, sem `default`):

- `adapters/http/contract-dto.ts` — `contractToListItem`, switch sobre `c.status`
- `adapters/http/contracts-csv.ts` — `cellsFor`, switch sobre `dto.status`
- `adapters/persistence/mappers/contract.mapper.ts` — switch final sobre `row.status` + early-return para Pending/Cancelled
- `adapters/persistence/mappers/outbox.mapper.ts` — `serializeEvent` e `extractAggregateInfo`, switch sobre `event.type`
- `domain/timeline/projection.ts` — `toTimelineEntry`, switch sobre `event.type`

Pontos que o compilador NÃO pega (revisar manualmente):

- `adapters/persistence/mappers/contract.mapper.ts` — array `KNOWN_STATUSES` `as const` + guard `isStatus`
- `adapters/http/schemas.ts` — Zod `contractListItemSchema` e `contractFullDetailSchema` (discriminatedUnion por status) + filtro `status: z.enum([...])`
- `adapters/persistence/schemas/mysql.ts` — CHECKs `status_chk` (lista de estados), `pending_consistency_chk` (Pending|Cancelled) e `ended_at_consistency_chk` (terminais com `endedAt`), mais a migration gerada
- `public-api/events.ts` — Set `KNOWN_EVENT_TYPES` (allowlist do type guard), para eventos novos
- `adapters/persistence/mappers/outbox.mapper.ts` — `deserializeEvent`, switch sobre `eventType: string` com `default` → unknown-event-type, para eventos novos
- `adapters/event-delivery/timeline-projection.delivery.ts` — switch sobre `event.type` que resolve o `contractId`

Padrão estrutural relevante: `CancelledContract` estende só `ContractRegistration` (registration-only,
como Pending) + `endedAt`, NÃO `EffectiveContractCore`. Narrowings `c.status !== 'Active'` que acessam
`c.endedAt` ficam sound porque Pending/Cancelled retornam cedo.

---

ANÁLOGO PARA O AGREGADO `Amendment` (discriminador composto: `status` + `signedDocumentRef === null`).
Ao adicionar/mudar campo por estado do Amendment (ex.: `signedAt`), checar:

Pontos que o compilador FORÇA:

- `domain/amendment/amendment.ts` — refinement constructors + transições
- `adapters/http/amendment-dto.ts` — `amendmentToDto`, switch sobre `a.kind`; `signedAt` via narrowing em `signedDocumentRef`
- `adapters/persistence/mappers/amendment.mapper.ts` — `amendmentToInsert` e `amendmentFromRow` (round-trip por estado)

Pontos que o compilador NÃO pega:

- `adapters/persistence/schemas/mysql.ts` — CHECK `ctr_amendments_signed_at_consistency_chk`, `homologation_completeness_chk` e a coluna; migration gerada
- `adapters/persistence/mappers/amendment.mapper.ts` — arrays `KINDS`/`STATUSES` + guards `isKind`/`isStatus`
- `adapters/http/schemas.ts` — Zod `amendmentSchema`/`amendmentDtoShape`, `createAmendmentBodySchema`, `amendmentDocumentUploadQuerySchema`

// Adapter Drizzle do CedenteAccountStore (MySQL). `save` = SELECT … FOR UPDATE pela PK e então
// UPDATE ou INSERT, na mesma transação; `findById` = SELECT por id.
// Boundary: todo try/catch converte para Result; nenhum Error cruza a borda
// (.claude/rules/adapters.md §"converter para Result na borda").

import { eq, ne } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import {
  MYSQL_ERRNO_DUP_ENTRY,
  describeDriverError,
  readDriverError,
} from '#src/shared/persistence/driver-error.ts';
import { withDeadlockRetry } from '#src/shared/persistence/retry-on-deadlock.ts';
import type { CedenteAccount } from '#src/modules/financial/domain/cedente/types.ts';
import type { CedenteAccountId } from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import type {
  CedenteAccountNaturalKey,
  CedenteAccountSaveError,
  CedenteAccountStore,
  CedenteAccountStoreError,
  NsaAllocationError,
} from '#src/modules/financial/application/ports/cedente-account-store.ts';
import { isActive } from '#src/modules/financial/domain/cedente/cedente-account.ts';
import * as NsaSequence from '#src/modules/financial/domain/cedente/nsa-sequence.ts';
import { canonicalNaturalKey } from '#src/modules/financial/domain/cedente/natural-key.ts';
import * as Nsa from '#src/modules/financial/domain/cedente/nsa.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finCedenteAccounts, finConvenioNsa, type NewCedenteAccountRow } from '../schemas/mysql.ts';
import { toRow, toDomain } from '../mappers/cedente-account.mapper.ts';

/** Nome do índice único de chave natural, como aparece na mensagem do `ER_DUP_ENTRY`. */
const NATURAL_KEY_INDEX = 'fin_cedente_accounts_natural_key_uq';

/**
 * Colunas que o UPDATE do `save` grava: todas as da linha, menos a PK e o contador `next_nsa`.
 *
 * @param row - a linha completa, vinda de `toRow`.
 * @returns a linha sem `id` e sem `nextNsa`.
 * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
 */
const updatableColumnsOf = (
  row: NewCedenteAccountRow,
): Omit<NewCedenteAccountRow, 'id' | 'nextNsa'> => {
  const { id: _id, nextNsa: _nextNsa, ...updatable } = row;
  return updatable;
};

/**
 * Verdadeiro quando a falha é `ER_DUP_ENTRY` no índice de chave natural.
 *
 * @param cause - o erro capturado na borda.
 * @returns se a gravação colidiu com outra conta na chave natural.
 * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
 */
const isNaturalKeyCollision = (cause: unknown): boolean => {
  const info = readDriverError(cause);
  return (
    info?.errno === MYSQL_ERRNO_DUP_ENTRY && (info.sqlMessage?.includes(NATURAL_KEY_INDEX) ?? false)
  );
};

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-cedente-account-store] ${op} failed: ${describeDriverError(cause)}\n`);
};

export const createDrizzleCedenteAccountStore = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): CedenteAccountStore => {
  const { db } = handle;

  return {
    findById: async (
      id: CedenteAccountId,
    ): Promise<Result<CedenteAccount | null, CedenteAccountStoreError>> => {
      try {
        const rows = await db
          .select()
          .from(finCedenteAccounts)
          .where(eq(finCedenteAccounts.id, id))
          .limit(1);
        const row = rows[0];
        if (row === undefined) return ok(null);

        const mapped = toDomain(row);
        if (!mapped.ok) {
          logStore('findById:map', mapped.error);
          return err('cedente-account-store-unavailable');
        }
        return ok(mapped.value);
      } catch (cause) {
        logStore('findById', cause);
        return err('cedente-account-store-unavailable');
      }
    },

    // ⚠️ A COMPARAÇÃO É CANÔNICA, E ACONTECE EM TS — não no `where` (#995, bloco A).
    //
    // Comparar as colunas cruas com `eq()` era o defeito: `'7'` e `'007'`, `'0012345'` e `'12345'`,
    // `'1234-1'` e `'1234'` são a MESMA conta para o banco e strings diferentes para o `=`. Foi assim
    // que o segundo cadastro passou em produção (06/09) sobre uma conta que já existia.
    //
    // Escrever `LPAD`/`TRIM LEADING` no `where` resolveria a busca e criaria uma SEGUNDA definição da
    // regra — com o fake in-memory precisando de uma terceira. Duas réguas para o mesmo fato divergem
    // na primeira correção feita só numa delas; é a classe que a #863 e a #837 já documentaram aqui.
    // A régua vive em `domain/cedente/natural-key.ts`, e os dois adapters descem até ela.
    //
    // O custo é varrer as linhas vivas em vez de usar o índice. Aceitável por medida, não por
    // descuido: esta tabela guarda as contas bancárias DA ORGANIZAÇÃO — unidades, não milhares.
    //
    // O filtro de `Deleted` continua no SQL (#995, B4): a conta excluída não ocupa mais a chave, e
    // isso é predicado de linha, não de forma canônica.
    findByNaturalKey: async (
      key: CedenteAccountNaturalKey,
    ): Promise<Result<CedenteAccount | null, CedenteAccountStoreError>> => {
      try {
        const rows = await db
          .select()
          .from(finCedenteAccounts)
          .where(ne(finCedenteAccounts.status, 'Deleted'));

        const wanted = canonicalNaturalKey(key);
        for (const row of rows) {
          const mapped = toDomain(row);
          // ⚠️ LINHA INMAPEÁVEL É PULADA, NÃO DERRUBA A BUSCA — e a diferença é de RAIO DE DANO.
          //
          // Enquanto o filtro era SQL, só a linha candidata era mapeada: uma linha ruim em outro
          // lugar da tabela era invisível para esta operação. Com a varredura, abortar na primeira
          // falha faz UMA linha legada com `type` fora do union (ou status, ou id não-UUID) derrubar
          // TODO cadastro de conta com 503 — a checagem de duplicata morre antes de chegar na linha
          // que procurava, e o operador não tem como saber por quê.
          //
          // Pular preserva o raio anterior: a busca responde sobre as linhas que ela consegue ler, e
          // a linha ruim fica no log para quem for consertá-la. O custo teórico é a duplicata passar
          // se a colisão for JUSTAMENTE com a linha inmapeável — e nesse caso o cadastro já está
          // quebrado de um jeito que esta função não conserta.
          if (!mapped.ok) {
            logStore('findByNaturalKey:map', mapped.error);
            continue;
          }
          if (canonicalNaturalKey(mapped.value) === wanted) return ok(mapped.value);
        }
        return ok(null);
      } catch (cause) {
        logStore('findByNaturalKey', cause);
        return err('cedente-account-store-unavailable');
      }
    },

    // ⚠️ A EXCLUÍDA NÃO APARECE (#995, B4) — nem no grid, nem no filtro "Encerradas", que é servido
    // por esta mesma listagem. Ela continua alcançável por `findById`, e é assim que o histórico é
    // lido (B5): sair da lista não é sair do sistema.
    list: async (): Promise<Result<readonly CedenteAccount[], CedenteAccountStoreError>> => {
      try {
        const rows = await db
          .select()
          .from(finCedenteAccounts)
          .where(ne(finCedenteAccounts.status, 'Deleted'));
        const accounts: CedenteAccount[] = [];
        for (const row of rows) {
          const mapped = toDomain(row);
          if (!mapped.ok) {
            logStore('list:map', mapped.error);
            return err('cedente-account-store-unavailable');
          }
          accounts.push(mapped.value);
        }
        return ok(accounts);
      } catch (cause) {
        logStore('list', cause);
        return err('cedente-account-store-unavailable');
      }
    },

    // Sem `ON DUPLICATE KEY UPDATE`: a tabela tem dois índices únicos (PK e
    // `fin_cedente_accounts_natural_key_uq`), caso em que o Refman 8.4 (§15.2.7.2) recomenda evitá-lo.
    // `next_nsa` fica fora do UPDATE: o único escritor do contador é `allocateNsa`.
    save: async (account: CedenteAccount): Promise<Result<void, CedenteAccountSaveError>> => {
      try {
        const row = toRow(account);
        await withDeadlockRetry(async () =>
          db.transaction(async (tx) => {
            const existing = await tx
              .select({ id: finCedenteAccounts.id })
              .from(finCedenteAccounts)
              .where(eq(finCedenteAccounts.id, row.id))
              .for('update')
              .limit(1);
            if (existing[0] === undefined) {
              await tx.insert(finCedenteAccounts).values(row);
              return;
            }
            await tx
              .update(finCedenteAccounts)
              .set(updatableColumnsOf(row))
              .where(eq(finCedenteAccounts.id, row.id));
          }),
        );
        return ok(undefined);
      } catch (cause) {
        logStore('save', cause);
        return err(
          isNaturalKeyCollision(cause)
            ? 'cedente-account-duplicate'
            : 'cedente-account-store-unavailable',
        );
      }
    },

    // Alocação de NSA: SELECT ... FOR UPDATE + UPDATE na MESMA transação.
    //
    // O `.for('update')` adquire lock de linha (Refman 8.4 §17.7.2.4): uma segunda transação que peça
    // o mesmo NSA fica bloqueada até esta terminar, e então lê o valor JÁ incrementado. Sem o lock,
    // duas remessas concorrentes leriam o mesmo número — e o banco trata NSA repetido como
    // RETRANSMISSÃO, não como remessa nova. É o defeito mais caro que este adapter pode ter, e é
    // por isso que a operação não é composição de `findById` + `save` no use case.
    //
    // A decisão de negócio continua no domínio: este método só empresta a serialização.
    // ⚠️ O LOCK É DA LINHA DO CONVÊNIO, não da conta (#943). A conta ainda diz QUAL convênio — por
    // isso o port continua recebendo `cedenteAccountId` —, mas quem tem o contador é o contrato
    // multipag: várias contas de pagamento sob o mesmo convênio compartilham uma sequência só.
    //
    // Enquanto o lock era da conta, duas contas irmãs não se serializavam entre si — cada uma
    // caminhava no próprio contador, ambas partindo de 1. O resultado não era uma corrida perdida:
    // era o número repetido POR DESENHO, que o banco lê como retransmissão e que o UNIQUE de
    // `your_number` recusava com 503 opaco (#942).
    //
    // A ORDEM DENTRO DA TRANSAÇÃO É REGRA, não arrumação: lê a conta e confere que ela paga ANTES
    // de tocar a sequência. Invertida, uma conta encerrada queimaria um número do convênio inteiro —
    // e o número não volta.
    allocateNsa: async (id: CedenteAccountId): Promise<Result<Nsa.Nsa, NsaAllocationError>> => {
      try {
        return await db.transaction(async (tx) => {
          // 1. A CONTA — sem lock: ela não é mais o recurso disputado, só a origem do convênio e a
          // dona da guarda de "pode pagar?".
          const accountRows = await tx
            .select()
            .from(finCedenteAccounts)
            .where(eq(finCedenteAccounts.id, id))
            .limit(1);

          const accountRow = accountRows[0];
          if (accountRow === undefined) return err('cedente-account-not-found');

          const account = toDomain(accountRow);
          if (!account.ok) {
            logStore('allocateNsa/toDomain', account.error);
            return err('cedente-account-store-unavailable');
          }

          if (!isActive(account.value)) return err('cedente-account-not-active');

          // Sem convênio não há sequência a que pertencer (CA6). A recusa nomeada vive em
          // `checkCedenteConvenio`, ANTES do NSA; chegar aqui com o campo vazio significa que um
          // chamador novo pulou a elegibilidade — e a PK da sequência não aceita string vazia como
          // identidade de contrato.
          const convenio = account.value.convenio.trim();
          if (convenio === '') return err('cedente-account-not-found');

          // 2. MATERIALIZA a linha da sequência ANTES de travá-la.
          //
          // ⚠️ ESTE INSERT NÃO É REDUNDANTE, e removê-lo traz de volta um DEADLOCK sob concorrência —
          // medido pelo CA3 da #943, que falhou com `cedente-account-store-unavailable` antes desta
          // linha existir. Em REPEATABLE READ (o default), um `SELECT … FOR UPDATE` que não encontra
          // linha trava o GAP, não uma linha: N transações do mesmo convênio novo pegam o mesmo gap,
          // todas seguem, e todas tentam inserir a mesma PK — `ER_LOCK_DEADLOCK`. É a mesma armadilha
          // que `.claude/rules/adapters.md` registra para o claim do outbox.
          //
          // Com a linha materializada primeiro, o `ON DUPLICATE KEY UPDATE` vira lock de LINHA na PK:
          // a segunda transação espera a primeira e depois enxerga o valor dela. O `set` é no-op de
          // propósito — quem move o contador é o UPDATE do passo 4, e escrever aqui sobrescreveria o
          // trabalho de quem chegou antes.
          await tx
            .insert(finConvenioNsa)
            .values({ convenio, nextNsa: Nsa.MIN })
            .onDuplicateKeyUpdate({ set: { convenio } });

          // 3. A SEQUÊNCIA — COM lock, e agora sobre uma linha que existe. É aqui que as contas irmãs
          // se serializam.
          const sequenceRows = await tx
            .select()
            .from(finConvenioNsa)
            .where(eq(finConvenioNsa.convenio, convenio))
            .for('update')
            .limit(1);

          const sequenceRow = sequenceRows[0];
          // Inalcançável: o INSERT acima garante a linha. Explícito porque a alternativa seria um
          // não-nulo assumido — e se um dia deixar de valer, o erro aqui é melhor que um NSA inventado.
          if (sequenceRow === undefined) {
            logStore('allocateNsa', 'sequência do convênio ausente após o insert');
            return err('cedente-account-store-unavailable');
          }

          const allocation = NsaSequence.allocate({
            convenio: sequenceRow.convenio,
            nextNsa: sequenceRow.nextNsa,
          });
          if (!allocation.ok) return err('nsa-exhausted');

          // 4. AVANÇA. Só aqui o contador se move, e sob o lock adquirido no passo 3.
          await tx
            .update(finConvenioNsa)
            .set({ nextNsa: allocation.value.sequence.nextNsa })
            .where(eq(finConvenioNsa.convenio, convenio));

          return ok(allocation.value.nsa);
        });
      } catch (cause) {
        logStore('allocateNsa', cause);
        return err('cedente-account-store-unavailable');
      }
    },
  };
};

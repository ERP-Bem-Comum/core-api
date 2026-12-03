---
name: pre-voo-e-emissor-divergentes-queimam-nsa
description: Régua de aptidão com dois consumidores (pré-voo e emissão) — se ela aceita mais que o emissor, ou converte um valor que o emissor não recebe, o título passa no pré-voo e derruba a remessa depois do NSA alocado
metadata:
  type: project
---

`checkPayoutReadiness` (`src/modules/financial/domain/payout/payout-readiness.ts`) é **uma régua com
dois consumidores**: o front pergunta no lançamento, e o reader da remessa
(`toPaymentData`, em `remittance-payment-reader.drizzle.ts`) pergunta antes de montar o arquivo.
Toda vez que a régua ficar **mais permissiva** que o emissor do registro, o título passa no pré-voo,
entra na seleção que o operador confirma, e só é recusado depois de `generate-remittance.ts` ter
consumido o NSA (`allocateNsa`) — que não volta. Como o reader é tudo-ou-nada, um título derruba a
remessa inteira, e o operador lê um erro que **não nomeia campo nem título**. Nenhum byte errado
sai: o prejuízo é operacional, e é pior que não ter pré-voo, porque o operador confirma acreditando
ter conferido.

**Why:** registrado no laudo da #788 (agosto de 2026), em dois caminhos independentes: linha digitável
de 47 dígitos (barrada tarde no `isBarcode` de `segmentJ`, `multipag-segments.ts`) e guia de 48
(barrada tarde em `batch-profile.ts`). A régua passou a **converter** linha digitável em código de
barras via `resolveBarcode`, mas `PayoutReadiness` (`domain/payout/types.ts`) só carrega
`{status, route}` — o valor convertido morre dentro da régua. O reader, que recalculava o código de
barras do dado cru, não convertia, e só não gerou arquivo deslocado porque o `isBarcode` exige
exatamente `44` dígitos por outro motivo: acidente que salva, não controle desenhado.

**How to apply:**

- Antes de afrouxar a régua para aceitar um formato novo, verifique se o **emissor daquela rota existe
  e aceita o mesmo formato**. Sem emissor, afrouxar a régua é regressão — o formato antes era
  corretamente excluído.
- Quando a régua passa a **transformar** X em Y (não só "está no formato?"), pergunte se o valor
  computado, não só o veredito, precisa chegar ao segundo consumidor, e procure com `git grep` os
  outros lugares que leem o mesmo dado cru.
- **Molde para a conversão dupla:** `PayoutReadiness` é predicado, não transportador. O reader chama a
  função do domínio **de novo** depois do veredito — `decomposePayeeAccount` no caso `transfer`,
  `resolveBarcode` no caso `billet`. Uma segunda *chamada* da mesma função é o padrão; uma segunda
  *implementação* não é. Seguir esse molde, não inflar o tipo.

Ver [[g059-fixa-layout-interno-do-codigo-de-barras]].

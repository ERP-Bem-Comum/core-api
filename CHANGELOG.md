# Changelog

Gerado por `pnpm release:notes` a partir de `git log --first-parent`. **Não editar à mão** —
cada geração acrescenta a versão nova no topo e preserva as anteriores; um CHANGELOG divergente
do histórico é registro que mente.

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) ·
versionamento: [SemVer 2.0.0](https://semver.org/lang/pt-BR/).

## [1.0.0-rc.9] — 2026-12-16

### Adicionado

- **financial:** ciclo de vida do rascunho — salvar de novo, concluir e excluir com motivo ([#1151](https://github.com/ERP-Bem-Comum/core-api/pull/1151))

### Corrigido

- **http:** todo código de erro tem status declarado no sendResult (ADR-0082) ([#1149](https://github.com/ERP-Bem-Comum/core-api/pull/1149))
- **financial,partners,kernel:** chave Pix de telefone em E.164 e Telephone no kernel (ADR-0081) ([#1148](https://github.com/ERP-Bem-Comum/core-api/pull/1148))

### Interno

- **adr:** ADR-0081 e ADR-0082 aceitos ([#1150](https://github.com/ERP-Bem-Comum/core-api/pull/1150))

## [1.0.0-rc.8] — 2026-12-09

### Adicionado

- **seguranca:** audit obrigatório e fail-closed, gate de promoção, tag automática e CHANGELOG sem apagar histórico ([#1091](https://github.com/ERP-Bem-Comum/core-api/pull/1091))
- **financial:** extrato por período traz os títulos de cada transação ([#1110](https://github.com/ERP-Bem-Comum/core-api/pull/1110))
- **financial:** filtra títulos por data de emissão em /payable-titles ([#1111](https://github.com/ERP-Bem-Comum/core-api/pull/1111))

### Corrigido

- **shared:** fecha os achados da revisão do #1138 e do #1139 ([#1140](https://github.com/ERP-Bem-Comum/core-api/pull/1140))
- **financial:** fecha os alertas do fast-xml-parser e põe o XML fiscal atrás de uma abstração ([#1136](https://github.com/ERP-Bem-Comum/core-api/pull/1136))
- quatro consertos pequenos pós-#1130 (legacyId, --fix de comentários, permissão do settings, commit-msg) ([#1133](https://github.com/ERP-Bem-Comum/core-api/pull/1133))
- **persistence:** criação por INSERT direto, com create separado de save no port (ADR-0079) ([#1135](https://github.com/ERP-Bem-Comum/core-api/pull/1135))
- **harness:** heredoc.pl deixa de cegar os hooks de bloqueio ([#1134](https://github.com/ERP-Bem-Comum/core-api/pull/1134))
- **financial:** documento fiscal com duplicata legada não trava mais nas transições ([#1132](https://github.com/ERP-Bem-Comum/core-api/pull/1132))
- **toolchain:** Node 24.22.3 — remove a confiança nas CAs eMudhra comprometidas (SGM #110338) ([#1118](https://github.com/ERP-Bem-Comum/core-api/pull/1118))
- **kernel:** PlainDate recusa data inválida e a linha corrompida é pulada com aviso ([#1115](https://github.com/ERP-Bem-Comum/core-api/pull/1115))
- **kernel:** Money.add recusa estouro, PlainDate sem fromParts e NonZeroMoney revalida ([#1112](https://github.com/ERP-Bem-Comum/core-api/pull/1112))
- **notifications:** Mailpit morria no Docker Engine 29 ([#1104](https://github.com/ERP-Bem-Comum/core-api/pull/1104))

### Alterado

- sobe para a dev os merges locais de 02 e 03/12 ([#1130](https://github.com/ERP-Bem-Comum/core-api/pull/1130))
- **toolchain:** Node 26 LTS e pnpm 12.22 (ADR-0076) ([#1122](https://github.com/ERP-Bem-Comum/core-api/pull/1122))
- **comments:** o porquê de um guard se registra com teste, e o @see passa a ser cobrado ([#1113](https://github.com/ERP-Bem-Comum/core-api/pull/1113))

### Interno

- **auth,programs:** melhoria de logs — persistência passa pelo escritor único de eventos ([#1141](https://github.com/ERP-Bem-Comum/core-api/pull/1141))
- **shared:** o log passa por um escritor só, em evento JSON compatível com o Pino ([#1139](https://github.com/ERP-Bem-Comum/core-api/pull/1139))
- **shared:** domínio e aplicação deixam de chamar o runtime do Node ([#1138](https://github.com/ERP-Bem-Comum/core-api/pull/1138))
- **hotfix:** confere que o hotfix nasceu da main e lembra do PR na main ([#1119](https://github.com/ERP-Bem-Comum/core-api/pull/1119))
- **inquiry:** 0041 — bibliotecas e runtime do Node atrás de abstrações nossas ([#1137](https://github.com/ERP-Bem-Comum/core-api/pull/1137))
- **core:** remove o ETL, enxuga comentários e TSDoc e torna o harness mecânico ([#1129](https://github.com/ERP-Bem-Comum/core-api/pull/1129))
- **inquiries:** revisão dos 90 dias de 0031 e 0032 ([#1127](https://github.com/ERP-Bem-Comum/core-api/pull/1127))
- **deadman:** o dead-man's switch sai de vez e a Inquiry-0030 fecha sem substituto ([#1120](https://github.com/ERP-Bem-Comum/core-api/pull/1120))
- mensagem pública de erro única, Money.sum no kernel e remoção de código morto ([#1117](https://github.com/ERP-Bem-Comum/core-api/pull/1117))
- **financial:** centraliza a janela de datas num ponto por camada ([#1116](https://github.com/ERP-Bem-Comum/core-api/pull/1116))
- **ci:** pina o runner de todos os workflows em ubuntu-26.04 ([#1106](https://github.com/ERP-Bem-Comum/core-api/pull/1106))

## [1.0.0-rc.7] — 2026-11-04

### Adicionado

- **budget-plans:** criar plano a partir de outro ano (#1092) e cópia de plano tudo ou nada ([#1095](https://github.com/ERP-Bem-Comum/core-api/pull/1095))

### Corrigido

- **deps:** zera o pnpm audit — zod, fastify, nodemailer e 6ª rodada do fast-uri ([#1090](https://github.com/ERP-Bem-Comum/core-api/pull/1090))

### Interno

- **inquiries:** revisão dos 90 dias das sete inquiries paradas desde 06/08 ([#1100](https://github.com/ERP-Bem-Comum/core-api/pull/1100))

## [1.0.0-rc.6] — 2026-10-23

### Adicionado

- **partners:** Pessoa com Deficiência no formato do cliente (spec 131 do web-app) ([#1086](https://github.com/ERP-Bem-Comum/core-api/pull/1086))
- **partners:** identidade de gênero "Queer" (spec 130 do web-app) ([#1085](https://github.com/ERP-Bem-Comum/core-api/pull/1085))
- **financial:** editar documento Aprovado — forma de pagamento, categorização e descrição ([#1084](https://github.com/ERP-Bem-Comum/core-api/pull/1084))

## [1.0.0-rc.5] — 2026-10-20

### Adicionado

- **financial:** remessa, conciliação e desfazer conciliação na trilha do título (#823, #406) ([#1074](https://github.com/ERP-Bem-Comum/core-api/pull/1074))
- **financial:** desfazer baixa e trava do voltar para edição ([#1073](https://github.com/ERP-Bem-Comum/core-api/pull/1073))
- **partners:** RG, nascimento e raça preenchidos depois do cadastro completo ([#1070](https://github.com/ERP-Bem-Comum/core-api/pull/1070))
- **partners:** leva o genderIdentityDescription (#1067) para a dev — ficou órfão na branch empilhada ([#1068](https://github.com/ERP-Bem-Comum/core-api/pull/1068))
- **contracts:** número do contrato informável na criação ([#1069](https://github.com/ERP-Bem-Comum/core-api/pull/1069))
- **reports:** expõe generation por pessoa no GET /reports/team ([#1066](https://github.com/ERP-Bem-Comum/core-api/pull/1066))
- **partners:** aceita territory no PUT /collaborators/:id ([#1065](https://github.com/ERP-Bem-Comum/core-api/pull/1065))
- **ci:** issue fecha ao entrar na dev, e deixa de depender da branch default ([#1064](https://github.com/ERP-Bem-Comum/core-api/pull/1064))
- **deploy:** o template de env e a doc de variáveis passam a ser GERADOS do manifesto ([#1060](https://github.com/ERP-Bem-Comum/core-api/pull/1060))
- **deploy:** manifesto declara as unidades executáveis e o que exigem ([#1051](https://github.com/ERP-Bem-Comum/core-api/pull/1051))
- **partners:** editar dados bancários e PIX do colaborador, com autor no histórico ([#1041](https://github.com/ERP-Bem-Comum/core-api/pull/1041))

### Corrigido

- **partners:** normaliza o dado pessoal do colaborador e aplica o "preenche uma vez" em todo comando ([#1080](https://github.com/ERP-Bem-Comum/core-api/pull/1080))
- **contracts:** número duplicado só pelo índice de sequential_number, e número gerado que colide é gerado de novo ([#1079](https://github.com/ERP-Bem-Comum/core-api/pull/1079))

### Alterado

- **doc:** o registro deixa de mentir — o que a VAN faz e como o repositório roda ([#1058](https://github.com/ERP-Bem-Comum/core-api/pull/1058))

### Interno

- **harness:** a rule que faltava para `src/deploy/`, e a da suíte deixa de afirmar 82/241 ([#1061](https://github.com/ERP-Bem-Comum/core-api/pull/1061))

### Não classificado

1 merge(s) do range sem linha de mensagem convencional no corpo —
listados aqui para que a ausência seja visível, e não deduzida:

- `55a126fa` — Merge branch 'main' into dev

## [1.0.0-rc.4] — 2026-10-06

### ⚠️ Mudanças incompatíveis

- **api-collections:** Hurl substitui o Bruno (ADR-0074, supersede 0034 e 0038). api-collections/ (266 .bru) e @usebruno/cli removidos: -317 pacotes e as duas excecoes de supply-chain que o Bruno exigia. 241 requests convertidos em 23 arquivos. ([#1037](https://github.com/ERP-Bem-Comum/core-api/pull/1037))

### Adicionado

- **partners:** fornecedor pessoa física (CPF) — SupplierDocument, PF sem Razão Social/Nome Fantasia ([#1025](https://github.com/ERP-Bem-Comum/core-api/pull/1025))

### Corrigido

- **auth:** unicidade de CPF em auth_user (F7). UNIQUE auth_user_cpf_idx na migration 0010; os dois adapters que inserem em auth_user distinguem as TRES unicidades pelo nome do indice no errno 1062 — legacy_id (idempotencia), cpf (409 na borda; a ETL degrada e re-tenta) e email (propaga). Nome do indice em fonte unica (AUTH_USER_UNIQUE_INDEX), com gate que cobra a ausencia do literal nos adapters. ([#1037](https://github.com/ERP-Bem-Comum/core-api/pull/1037))
- **http:** uuidV4 estrito na borda. z.uuid() do Zod v4 aceitava UUID nao-v4 e o dominio rejeitava, caindo no default 500 — violacao da invariante "nunca 500". Schema compartilhado em src/shared/http com teste de paridade contra o VO; 400 uniforme em toda rota :id. ([#1037](https://github.com/ERP-Bem-Comum/core-api/pull/1037))
- **programs:** magic-byte no upload de logo (CWE-434). O default do switch e fail-closed aqui porque a allowlist roda antes; a funcao irma do auth FICA fail-open de proposito — la a ordem e inversa, e fechar trocaria o codigo de erro da API. ([#1037](https://github.com/ERP-Bem-Comum/core-api/pull/1037))
- **deps:** audit de producao zerado. fastify 5.12.1->5.12.5, nodemailer 9.1.1->10.0.15, e os pisos dos overrides de fast-uri e brace-expansion subidos — eles SEGURAVAM a versao vulneravel em vez de exclui-la, exatamente como o comentario do pnpm-workspace.yaml previa. ([#1037](https://github.com/ERP-Bem-Comum/core-api/pull/1037))
- **infra:** S3 de dev/teste passa ao fork Silo — minio/minio sumiu do Docker Hub ([#1028](https://github.com/ERP-Bem-Comum/core-api/pull/1028))

### Alterado

- **toolchain:** lint vira oxlint type-aware e o TypeScript 7 entra sem side-by-side (ADR-0072) ([#1035](https://github.com/ERP-Bem-Comum/core-api/pull/1035))

## [1.0.0-rc.3] — 2026-09-09

### Adicionado

- **financial:** o saldo de abertura passa a ser editável — o caminho que evitava a duplicata ([#999](https://github.com/ERP-Bem-Comum/core-api/pull/999))
- **financial:** reabrir e excluir conta-cedente, e o convênio editável na encerrada (#995 B1/B3/B8) ([#998](https://github.com/ERP-Bem-Comum/core-api/pull/998))

### Corrigido

- **financial:** sob o bypass do RBAC, a alçada deixa de recusar quem o /me acabou de liberar ([#1015](https://github.com/ERP-Bem-Comum/core-api/pull/1015))
- **auth,financial:** papel sem alçada deixa de restringir quem já era irrestrito ([#1011](https://github.com/ERP-Bem-Comum/core-api/pull/1011))
- **financial:** CNPJ alfanumérico deixa de virar outra inscrição em silêncio (#863) — traslado do #983 ([#1010](https://github.com/ERP-Bem-Comum/core-api/pull/1010))
- **financial:** o DV da agência do favorecido passa a ser conferido por cálculo ([#1008](https://github.com/ERP-Bem-Comum/core-api/pull/1008))
- **financial:** o pré-voo do Pix ganha governança, exclusividade de arquivo e a conta que fecha (#948 CA3–CA6) ([#1004](https://github.com/ERP-Bem-Comum/core-api/pull/1004))
- **financial:** a chave natural da conta-cedente ganha forma canônica (#995, bloco A) ([#1001](https://github.com/ERP-Bem-Comum/core-api/pull/1001))
- **financial:** a sequência de NSA passa a ser do convênio — destrava a conta irmã em produção ([#997](https://github.com/ERP-Bem-Comum/core-api/pull/997))
- **financial:** os campos do cedente no header CNAB ganham fonte de dado ([#994](https://github.com/ERP-Bem-Comum/core-api/pull/994))
- **financial:** o pré-voo do Pix passa a checar as duas condições da chave ([#982](https://github.com/ERP-Bem-Comum/core-api/pull/982))
- **financial:** o Pix por chave para de exigir conta, e o ISPB vira zeros (#923, #945) ([#981](https://github.com/ERP-Bem-Comum/core-api/pull/981))
- **etl:** plano-filho não vira raiz órfã quando o pai não migra ([#951](https://github.com/ERP-Bem-Comum/core-api/pull/951))
- **e2e:** os smokes param de destruir o banco e os secrets do dev ([#950](https://github.com/ERP-Bem-Comum/core-api/pull/950))

### Alterado

- integra o fix do convênio migrado (#937) e o bump de segurança do fastify ([#944](https://github.com/ERP-Bem-Comum/core-api/pull/944))

### Interno

- **inquiries:** a inquiry-0037 versiona o laudo do Multipag Pix e o arquivo que o banco aprovou ([#986](https://github.com/ERP-Bem-Comum/core-api/pull/986))
- **deps:** Bump mysql2 from 3.22.3 to 3.23.1 ([#973](https://github.com/ERP-Bem-Comum/core-api/pull/973))
- **harness:** remove instrução morta e mecaniza o que sobrou ([#976](https://github.com/ERP-Bem-Comum/core-api/pull/976))
- **inquiries:** as respostas da P.O. voltam para a 0032 e para o índice ([#959](https://github.com/ERP-Bem-Comum/core-api/pull/959))
- **handbook:** organiza a árvore de documentação — context/ removido com lápide, datado em Discussions, docs/ e llms.txt deixam de ensinar o extinto ([#970](https://github.com/ERP-Bem-Comum/core-api/pull/970))
- **workers:** o grupo `van` entrou e três descrições ficaram em "3 grupos" ([#949](https://github.com/ERP-Bem-Comum/core-api/pull/949))

### Não classificado

1 merge(s) do range sem linha de mensagem convencional no corpo —
listados aqui para que a ausência seja visível, e não deduzida:

- `3d070bad` — Merge branch 'main' into dev

## [1.0.0-rc.2] — 2026-09-01

### Adicionado

- **financial:** emissor de PIX por chave — par A+B na forma 45 ([#936](https://github.com/ERP-Bem-Comum/core-api/pull/936))
- **financial:** ISPB do favorecido por de-para embarcada do Bacen ([#934](https://github.com/ERP-Bem-Comum/core-api/pull/934))
- **financial:** partição multi-arquivo do Pix + G021 no header (#838, CA4) ([#929](https://github.com/ERP-Bem-Comum/core-api/pull/929))
- **financial:** emissor do Segmento J-52 + pré-voo da inscrição do favorecido ([#928](https://github.com/ERP-Bem-Comum/core-api/pull/928))
- **shared:** FAIL-FAST em toda env, em todo ambiente — ADR-0068, fecha #799 ([#917](https://github.com/ERP-Bem-Comum/core-api/pull/917))
- **financial:** M2 — reclassificar a taxonomia (5 níveis) na conciliação, com cascata aos impostos ([#889](https://github.com/ERP-Bem-Comum/core-api/pull/889))

### Corrigido

- **harness:** reancora as páginas das referências do CNAB na Versão 08 + gate ([#932](https://github.com/ERP-Bem-Comum/core-api/pull/932))
- **financial:** unifica as réguas do pré-voo e do emissor da remessa ([#925](https://github.com/ERP-Bem-Comum/core-api/pull/925))
- **financial:** o storage do comprovante passa a fail-fast, sem fallback ([#916](https://github.com/ERP-Bem-Comum/core-api/pull/916))
- **financial:** o storage da VAN passa a fail-fast, sem fallback ([#914](https://github.com/ERP-Bem-Comum/core-api/pull/914))
- **harness:** as skills param de mandar seguir o que foi removido em 2026-08-06 ([#907](https://github.com/ERP-Bem-Comum/core-api/pull/907))
- **financial:** a linha digitável vira código de barras — e a emissão grava os 44 ([#884](https://github.com/ERP-Bem-Comum/core-api/pull/884))
- **security:** remove credencial e endereço interno do .mcp.json versionado ([#883](https://github.com/ERP-Bem-Comum/core-api/pull/883))

### Alterado

- PIX no CNAB (#920 #921), gate de credencial (#887) e workflows do Claude Code ([#922](https://github.com/ERP-Bem-Comum/core-api/pull/922))
- **financial:** remove o slug órfão da guarda de RBAC bypass no mapa de erros ([#908](https://github.com/ERP-Bem-Comum/core-api/pull/908))

### Interno

- **handbook:** debate do parecer externo — errata do CASCADE e a hipótese das fronteiras culturais ([#935](https://github.com/ERP-Bem-Comum/core-api/pull/935))
- **handbook:** mede o ambiente de dados — inquiry 0035, o Drizzle 1.0 na 0026 e o laudo das 8 frentes ([#933](https://github.com/ERP-Bem-Comum/core-api/pull/933))
- **cleanup:** gate impede que valor de env seja ecoado cru em mensagem (CWE-117) — fecha #918 ([#919](https://github.com/ERP-Bem-Comum/core-api/pull/919))

### Não classificado

1 merge(s) do range sem linha de mensagem convencional no corpo —
listados aqui para que a ausência seja visível, e não deduzida:

- `72aad9cd` — Merge branch 'main' into dev

## [1.0.0-rc.1] — 2026-08-25

### ⚠️ Mudanças incompatíveis

- **financial:** baixa manual e reagendamento escrevem o título, não o documento — BREAKING: expectedDueDate obrigatório no PATCH de vencimento ([#825](https://github.com/ERP-Bem-Comum/core-api/pull/825))
- **financial:** o pré-voo devolve a composição dos lotes — BREAKING: cedenteAccountId obrigatório em :preview ([#811](https://github.com/ERP-Bem-Comum/core-api/pull/811))

### Adicionado

- **financial:** agente CNAB 240 ancorado no manual vigente + resolveRbacMode volta a ser fail-secure ([#870](https://github.com/ERP-Bem-Comum/core-api/pull/870))
- **financial:** o descarte devolve o título à fila — ADR-0065 §4 ([#850](https://github.com/ERP-Bem-Comum/core-api/pull/850))
- **financial:** o título vira Transmitido na geração da remessa — ADR-0065 §§2,3,5,6 ([#848](https://github.com/ERP-Bem-Comum/core-api/pull/848))
- **financial:** download do arquivo de remessa, em homologação apenas ([#784](https://github.com/ERP-Bem-Comum/core-api/pull/784))
- **financial:** retorno da VAN — parser CNAB 240, casamento por G064 e distribuição de favorecidos (#690 · #755) ([#779](https://github.com/ERP-Bem-Comum/core-api/pull/779))
- **financial:** retorno da VAN — proveniência, quarentena consultável e fiação ([#776](https://github.com/ERP-Bem-Comum/core-api/pull/776))
- **financial:** yourNumber (G064) derivado e persistido — o retorno ganha chave ([#766](https://github.com/ERP-Bem-Comum/core-api/pull/766))
- **financial:** DV da conta por cálculo — o dígito deixa de ser aceito por parecer certo ([#764](https://github.com/ERP-Bem-Comum/core-api/pull/764))
- **harness:** skill git-local-expert + README que descreve o harness que existe ([#760](https://github.com/ERP-Bem-Comum/core-api/pull/760))
- **financial:** GET /financial/remittances — acompanhamento de remessa ([#731](https://github.com/ERP-Bem-Comum/core-api/pull/731))
- **financial:** a remessa passa a ser disparável — e recusa disparar com o RBAC desligado ([#723](https://github.com/ERP-Bem-Comum/core-api/pull/723))
- **financial:** o pré-voo da remessa chega ao operador — permissões, gate do 403 mudo e rota de leitura ([#721](https://github.com/ERP-Bem-Comum/core-api/pull/721))
- **financial:** o lote deixa de ser constante e vira dimensão do arquivo ([#719](https://github.com/ERP-Bem-Comum/core-api/pull/719))
- **financial:** o código do banco já estava no dado — 85 de 85 fornecedores destravam ([#718](https://github.com/ERP-Bem-Comum/core-api/pull/718))
- **financial:** pré-voo do lote — o operador vê o que não sai antes de gerar ([#717](https://github.com/ERP-Bem-Comum/core-api/pull/717))
- **partners:** o bloco bancário existe nos quatro parceiros — a View parou de negá-lo ([#714](https://github.com/ERP-Bem-Comum/core-api/pull/714))
- **financial:** completude do pagamento por forma — o boleto para de ser recusado por conta bancária ([#710](https://github.com/ERP-Bem-Comum/core-api/pull/710))
- **financial:** uma remessa, um dia — datas misturadas não viram mais arquivo válido ([#713](https://github.com/ERP-Bem-Comum/core-api/pull/713))
- **financial:** eventos da remessa no outbox — o desfecho passa a ser observável ([#707](https://github.com/ERP-Bem-Comum/core-api/pull/707))
- **financial:** worker da varredura do status/ — a confirmação passa a rodar sozinha ([#706](https://github.com/ERP-Bem-Comum/core-api/pull/706))
- **financial:** use case de confirmação — só o status/ resolve uma remessa ([#705](https://github.com/ERP-Bem-Comum/core-api/pull/705))
- **financial:** use case de geração da remessa — registra antes de enfileirar ([#702](https://github.com/ERP-Bem-Comum/core-api/pull/702))
- **financial:** persistência da remessa — o vínculo que impede a segunda inclusão ([#701](https://github.com/ERP-Bem-Comum/core-api/pull/701))
- **financial:** agregado Remittance — o que segura o documento entre gravar e confirmar ([#700](https://github.com/ERP-Bem-Comum/core-api/pull/700))
- **financial:** port de storage da VAN — gravar em saida/ é enfileirar pagamento ([#699](https://github.com/ERP-Bem-Comum/core-api/pull/699))
- **financial:** o nome da remessa, isolado — a incerteza do banco cabe num arquivo ([#698](https://github.com/ERP-Bem-Comum/core-api/pull/698))
- **financial:** inspetor da remessa — validar a forma sem transmitir dinheiro ([#692](https://github.com/ERP-Bem-Comum/core-api/pull/692))
- **financial:** alocação de NSA sob lock de linha — dois pedidos simultâneos nunca repetem o número ([#691](https://github.com/ERP-Bem-Comum/core-api/pull/691))
- **reports:** Fornecedores sem Contrato aceita filtros e quebra por Plano Orçamentário ([#695](https://github.com/ERP-Bem-Comum/core-api/pull/695))
- **financial:** o NSA ganha faixa e alocação — o teto vem do layout, não de gosto ([#687](https://github.com/ERP-Bem-Comum/core-api/pull/687))
- **financial:** o parser do status/ — a única forma de saber se a remessa saiu ([#688](https://github.com/ERP-Bem-Comum/core-api/pull/688))
- **financial:** o montador da remessa — trailer derivado das linhas, não informado ([#686](https://github.com/ERP-Bem-Comum/core-api/pull/686))
- **financial:** Segmentos A e B do Multipag — o pagamento é o par, nunca o A sozinho ([#685](https://github.com/ERP-Bem-Comum/core-api/pull/685))
- **reports:** Análise de Pagamentos aceita categoria/subcategoria/conta/programa ([#684](https://github.com/ERP-Bem-Comum/core-api/pull/684))
- **financial:** o envelope do CNAB 240 Multipag, com campo numérico que recusa em vez de truncar ([#683](https://github.com/ERP-Bem-Comum/core-api/pull/683))
- **financial:** coluna Conta do export Nibo mostra os dados da conta, não o apelido ([#676](https://github.com/ERP-Bem-Comum/core-api/pull/676))
- **financial:** export Nibo inclui transações não conciliadas (linha crua do extrato) ([#673](https://github.com/ERP-Bem-Comum/core-api/pull/673))
- **financial:** export Nibo preenche referência/tipo de contato do lançamento manual ([#672](https://github.com/ERP-Bem-Comum/core-api/pull/672))
- **financial:** classificação obrigatória ao conciliar lançamento manual ([#671](https://github.com/ERP-Bem-Comum/core-api/pull/671))
- **scripts:** diagnóstico de saúde das projeções, em vez de olhar o widget ([#667](https://github.com/ERP-Bem-Comum/core-api/pull/667))
- **handbook:** integridade referencial — 137 links mortos para 0, com gate (spec 041) ([#656](https://github.com/ERP-Bem-Comum/core-api/pull/656))
- **financial:** export da conciliação por conta + intervalo ([#653](https://github.com/ERP-Bem-Comum/core-api/pull/653))
- **reports:** dashboard — Realizado × Previsto mensal (#112 DASH-F4) ([#615](https://github.com/ERP-Bem-Comum/core-api/pull/615))
- **financial:** dashboard — KPI Despesas + Top Centro + Distribuição ([#614](https://github.com/ERP-Bem-Comum/core-api/pull/614))
- **financial:** dashboard — Fornecedores sem contrato top-5 ([#613](https://github.com/ERP-Bem-Comum/core-api/pull/613))
- **reports:** Fluxo de Caixa (Slice B) — GET /reports/cashflow/chart ([#598](https://github.com/ERP-Bem-Comum/core-api/pull/598))
- **reports:** Fluxo de Caixa (Slice A) — GET /reports/cashflow ([#597](https://github.com/ERP-Bem-Comum/core-api/pull/597))
- **reports:** Relatório Geral (REP-6 Slice D) — Número do Contrato ([#596](https://github.com/ERP-Bem-Comum/core-api/pull/596))
- **reports:** Relatório Geral (REP-6 Slice C) — PIX e Dados Bancários com gate RBAC ([#595](https://github.com/ERP-Bem-Comum/core-api/pull/595))
- **reports:** Relatório Geral (REP-6 Slice B) — Financiador e Colaborador ([#593](https://github.com/ERP-Bem-Comum/core-api/pull/593))
- **reports:** Relatório Geral (REP-6 Slice A) — a-pagar paginado com filtros ([#591](https://github.com/ERP-Bem-Comum/core-api/pull/591))
- **reports:** Posição de Pagamentos aceita filtros ([#589](https://github.com/ERP-Bem-Comum/core-api/pull/589))
- **reports:** Análise de Pagamentos por Plano Orçamentário — REP-3 Slice C+D ([#587](https://github.com/ERP-Bem-Comum/core-api/pull/587))
- **financial:** budget_plan_ref no fin_payable_view — REP-3 Slice B ([#586](https://github.com/ERP-Bem-Comum/core-api/pull/586))
- **reports:** série mensal por Centro de Custo no DTO da Análise — REP-3 Gap 3 ([#585](https://github.com/ERP-Bem-Comum/core-api/pull/585))
- **financial:** submit promove rascunho no lugar com campos revisados ([#582](https://github.com/ERP-Bem-Comum/core-api/pull/582))
- **financial:** endpoint parse-only — auto-preenche fornecedor/campos sem criar rascunho ([#581](https://github.com/ERP-Bem-Comum/core-api/pull/581))
- **financial:** anexar comprovante no create atômico — POST /documents/with-source-file ([#578](https://github.com/ERP-Bem-Comum/core-api/pull/578))
- **reports:** 3 colunas demográficas na tabela Equipe ABC (contrato 10 → 13 campos) ([#498](https://github.com/ERP-Bem-Comum/core-api/pull/498))
- **financial:** comprovante-fonte visível na edição — badge + servir inline (#62/Feature 2) ([#567](https://github.com/ERP-Bem-Comum/core-api/pull/567))
- **financial:** auto-preenche fornecedor pelo CNPJ do emitente no OCR ([#560](https://github.com/ERP-Bem-Comum/core-api/pull/560))
- **financial:** exclui extrato importado (guarda, sem cascata) ([#558](https://github.com/ERP-Bem-Comum/core-api/pull/558))
- **financial:** importa extrato bancário em PDF (gabarito Bradesco) ([#557](https://github.com/ERP-Bem-Comum/core-api/pull/557))
- **financial:** categoria do título no detalhe da conciliação (fatia 2) ([#555](https://github.com/ERP-Bem-Comum/core-api/pull/555))
- **financial:** categoria do lançamento manual no detalhe da conciliação (fatia 1) ([#554](https://github.com/ERP-Bem-Comum/core-api/pull/554))
- **financial:** campos de documento no lançamento manual da conciliação ([#552](https://github.com/ERP-Bem-Comum/core-api/pull/552))
- **financial:** grid de Contas a Pagar ordena por mais recente (createdAt desc) ([#540](https://github.com/ERP-Bem-Comum/core-api/pull/540))
- **financial:** endpoint de contagem agregada por status ([#539](https://github.com/ERP-Bem-Comum/core-api/pull/539))

### Corrigido

- **cnab:** P013 (225-226) sai da forma do lote — e o arquivo passa no validador ([#872](https://github.com/ERP-Bem-Comum/core-api/pull/872))
- **cnab:** o que o Bradesco exige, medido em 18 remessas — e as referências que mandavam o contrário ([#869](https://github.com/ERP-Bem-Comum/core-api/pull/869))
- **financial:** alpha() translitera o não-ASCII que o NFD não decompõe ([#867](https://github.com/ERP-Bem-Comum/core-api/pull/867))
- **financial:** a razão social do cedente deixa de vir do nome do banco ([#857](https://github.com/ERP-Bem-Comum/core-api/pull/857))
- **financial:** o boleto entra bloqueado como a transferência — fecha a porta lateral do Segmento J ([#849](https://github.com/ERP-Bem-Comum/core-api/pull/849))
- **infra:** compose.yaml declara as envs que o boot de produção exige — o PBE caiu por elas ([#847](https://github.com/ERP-Bem-Comum/core-api/pull/847))
- **financial:** finalidade da TED sai 00005 por constante do emissor — o campo deixa de ter caminho morto ([#843](https://github.com/ERP-Bem-Comum/core-api/pull/843))
- **contracts,shared:** collation binária vem do tipo — ctr_documents, chaves de object storage e o docblock que mentia ([#834](https://github.com/ERP-Bem-Comum/core-api/pull/834))
- **shared:** o outbox entrega a N consumidores, em vez de dividir entre eles ([#831](https://github.com/ERP-Bem-Comum/core-api/pull/831))
- **financial:** separa os dois conflitos de título — a mensagem volta a falar da operação certa ([#827](https://github.com/ERP-Bem-Comum/core-api/pull/827))
- **financial:** elimina o gap lock do hard replace — save concorrente com retenção deixa de dar 503 ([#809](https://github.com/ERP-Bem-Comum/core-api/pull/809))
- **financial:** o emissor recusa convênio que o banco truncaria, e o arquivo termina como ele lê ([#806](https://github.com/ERP-Bem-Comum/core-api/pull/806))
- **financial:** o adapter da VAN aceita forcePathStyle configurado, e recusa palpite ([#797](https://github.com/ERP-Bem-Comum/core-api/pull/797))
- **financial:** remessa por título — o título mantém a identidade, e nota com título em remessa não se ajusta ([#794](https://github.com/ERP-Bem-Comum/core-api/pull/794))
- **financial:** "arquivo antigo" e "prefixo mudou" deixam de sair pela mesma porta ([#786](https://github.com/ERP-Bem-Comum/core-api/pull/786))
- **financial:** o `detalhe` não derruba mais o desfecho, e uma chave ruim não trava a varredura (#781, #782) ([#783](https://github.com/ERP-Bem-Comum/core-api/pull/783))
- **email:** ativação e autocadastro derivam a origem do reset ([#777](https://github.com/ERP-Bem-Comum/core-api/pull/777))
- **financial:** remessa não gravava em MySQL real — ISO 8601 na coluna datetime (1292) ([#767](https://github.com/ERP-Bem-Comum/core-api/pull/767))
- **financial:** G012 sai do tipo — a coluna 043 deixa de ser preenchível ([#762](https://github.com/ERP-Bem-Comum/core-api/pull/762))
- **financial:** crédito em conta + câmara derivada — o par que o Bradesco recusa ([#758](https://github.com/ERP-Bem-Comum/core-api/pull/758))
- **financial:** next_nsa deixa de ser reescrito na edição da conta-cedente ([#746](https://github.com/ERP-Bem-Comum/core-api/pull/746))
- **programs:** storage de logo falha o boot em produção em vez de cair para memória ([#743](https://github.com/ERP-Bem-Comum/core-api/pull/743))
- **financial:** remessa recusa título não aprovado — document-not-approved ([#740](https://github.com/ERP-Bem-Comum/core-api/pull/740))
- **financial:** conta sem convênio para de falhar mudo — e ganha como ser corrigida ([#724](https://github.com/ERP-Bem-Comum/core-api/pull/724))
- **financial:** status de duplicado era ilegível — `exitCode` pode ser nulo ([#697](https://github.com/ERP-Bem-Comum/core-api/pull/697))
- **reports:** Fornecedores sem Contrato volta a ser por LANÇAMENTO e valor BRUTO ([#693](https://github.com/ERP-Bem-Comum/core-api/pull/693))
- **financial:** Nome do contato nunca vazio nas linhas conciliadas do export Nibo ([#675](https://github.com/ERP-Bem-Comum/core-api/pull/675))
- **financial:** linha Pending do export Nibo põe favorecido em Nome do contato ([#674](https://github.com/ERP-Bem-Comum/core-api/pull/674))
- **shared:** `NODE_ENV=Production` deixa de degradar em silêncio ([#666](https://github.com/ERP-Bem-Comum/core-api/pull/666))
- **handbook:** o inventário mede referência, não só link — e quase enterrou material vivo ([#660](https://github.com/ERP-Bem-Comum/core-api/pull/660))
- **handbook:** gates perguntam ao git + inventário que precede a higienização ([#658](https://github.com/ERP-Bem-Comum/core-api/pull/658))
- **harness:** o log do gate para de confundir "passou" com "nem rodou"
- **harness:** o agente Drizzle proibia o upsert que o ADR-0020 liberou
- **harness:** o harness parava de citar decisão revogada como norma viva
- **financial:** undo na perna B (destino) reabre a contrapartida ([#630](https://github.com/ERP-Bem-Comum/core-api/pull/630))
- **reports:** Relatório Geral filtra e exibe pelo displayStatus ([#628](https://github.com/ERP-Bem-Comum/core-api/pull/628))
- **contracts:** numeração pelo ano de vigência inicial ([#620](https://github.com/ERP-Bem-Comum/core-api/pull/620))
- **financial:** enforce a alçada do aprovador no ato de aprovar ([#610](https://github.com/ERP-Bem-Comum/core-api/pull/610))
- **auth:** falha o boot em produção quando a chave de assinatura do JWT falta ([#608](https://github.com/ERP-Bem-Comum/core-api/pull/608))
- **ci:** isenta merge commit da exigência de trailer Assisted-by ([#618](https://github.com/ERP-Bem-Comum/core-api/pull/618))
- **financial:** conciliação traz todo título pago — paridade com o grid ([#601](https://github.com/ERP-Bem-Comum/core-api/pull/601))
- **reports:** gráficos demográficos sob collaborator:read — mesmo gate da tabela ([#499](https://github.com/ERP-Bem-Comum/core-api/pull/499))
- **security:** override find-my-way@9.7.0 + @fastify/static@10.1.2 — audit prod verde (#573) ([#574](https://github.com/ERP-Bem-Comum/core-api/pull/574))
- **ci:** runner de integração para de destruir o banco/secrets de dev — Parte A da #500 ([#518](https://github.com/ERP-Bem-Comum/core-api/pull/518))
- **financial:** OCR lê CNPJ completo + descrição do serviço (não o fornecedor) ([#570](https://github.com/ERP-Bem-Comum/core-api/pull/570))
- **financial:** leitor de PDF extrai CNPJ do emitente no DANFSe (destrava auto-fill do fornecedor) ([#563](https://github.com/ERP-Bem-Comum/core-api/pull/563))
- **financial:** read-mapper toFormat aceita 'PDF' — excluir/ler extrato PDF ([#565](https://github.com/ERP-Bem-Comum/core-api/pull/565))
- **financial:** CHECK de fin_bank_statements.file_format inclui 'PDF' ([#561](https://github.com/ERP-Bem-Comum/core-api/pull/561))
- **shared:** guarda de boot da configuração de persistência — #456 ([#526](https://github.com/ERP-Bem-Comum/core-api/pull/526))
- **financial:** status varchar(16)→24 — #519 (bug de produção: conciliação parcial) ([#541](https://github.com/ERP-Bem-Comum/core-api/pull/541))
- **financial:** afrouxa createDocumentBodySchema para rascunho parcial ([#538](https://github.com/ERP-Bem-Comum/core-api/pull/538))
- **financial:** parser aceita vírgula decimal no OFX/CSV (Bradesco) ([#533](https://github.com/ERP-Bem-Comum/core-api/pull/533))
- **contracts:** objective vira TEXT — objeto longo não estoura mais ([#532](https://github.com/ERP-Bem-Comum/core-api/pull/532))
- **partners:** leitura de geografia degrada por linha em vez de abortar a lista ([#529](https://github.com/ERP-Bem-Comum/core-api/pull/529))

### Alterado

- **financial:** a rota de download da remessa passa a existir em todo ambiente ([#855](https://github.com/ERP-Bem-Comum/core-api/pull/855))
- **auth:** fixa resolveRbacMode em bypass e desativa a guarda da remessa ([#854](https://github.com/ERP-Bem-Comum/core-api/pull/854))
- **auth:** libera acesso total TEMPORÁRIO — AUTH_RBAC_MODE=bypass (ADR-0052) ([#635](https://github.com/ERP-Bem-Comum/core-api/pull/635))

### Interno

- **adr:** ADR-0067 — TypeScript 7 nativo side-by-side, e o `@typescript/native-preview` sai ([#875](https://github.com/ERP-Bem-Comum/core-api/pull/875))
- **release:** máquina de release — gerador de CHANGELOG, ADR-0066 e revisão do manifesto ([#874](https://github.com/ERP-Bem-Comum/core-api/pull/874))
- **adr:** ADR-0065 — a responsabilidade pela remessa termina no bucket (supersede parcial de 0060/0061) ([#840](https://github.com/ERP-Bem-Comum/core-api/pull/840))
- **adr:** registra o desligamento do dead-man (0062) e a escrita por título (0063) ([#828](https://github.com/ERP-Bem-Comum/core-api/pull/828))
- **ci:** renomeia `deploy-qa.yml` para `qa-image.yml` — o nome do arquivo é o que se lê ([#780](https://github.com/ERP-Bem-Comum/core-api/pull/780))
- **financial:** golden do status/ replicado — a proveniência da recepção ([#763](https://github.com/ERP-Bem-Comum/core-api/pull/763))
- **cleanup:** gate do isolamento de fixture git ([#761](https://github.com/ERP-Bem-Comum/core-api/pull/761))
- **ci:** o job de deploy do QA sai — a imagem segue sendo publicada ([#748](https://github.com/ERP-Bem-Comum/core-api/pull/748))
- **financial:** o contrato do status/ da VAN passa a ser cobrado dos dois lados ([#744](https://github.com/ERP-Bem-Comum/core-api/pull/744))
- **harness:** ler código por shell opera sem as rules — barra isso e registra a queda ([#742](https://github.com/ERP-Bem-Comum/core-api/pull/742))
- **deadman:** arranca o switch que nunca vigiou — e diz por que o ADR-0042 fica de pé ([#732](https://github.com/ERP-Bem-Comum/core-api/pull/732))
- **harness:** o gotcha do pre-commit vira mecanismo — e o registro para de mentir sobre o harness ([#730](https://github.com/ERP-Bem-Comum/core-api/pull/730))
- **spec:** marca specs/016 http-remittances.md como superada pelo #728 ([#729](https://github.com/ERP-Bem-Comum/core-api/pull/729))
- **harness:** dois gates para dois deslizes que o CI não pegava ([#716](https://github.com/ERP-Bem-Comum/core-api/pull/716))
- **financial:** fixa o teto do lote — sequencial estourado recusa, não trunca ([#715](https://github.com/ERP-Bem-Comum/core-api/pull/715))
- **adr:** o contrato do bucket da VAN, e duas afirmações minhas que estavam erradas ([#689](https://github.com/ERP-Bem-Comum/core-api/pull/689))
- **financial:** a spec mandava montar a remessa com segmento de cobrança ([#680](https://github.com/ERP-Bem-Comum/core-api/pull/680))
- **adr:** o transporte da VAN vira bucket, e o 0008 para de mandar construir SSH ([#679](https://github.com/ERP-Bem-Comum/core-api/pull/679))
- **ts:** o `enum` que passava no gate e matava o worker agora é barrado ([#650](https://github.com/ERP-Bem-Comum/core-api/pull/650))
- **infra:** o catálogo prometia ler um alias que o código ignora ([#668](https://github.com/ERP-Bem-Comum/core-api/pull/668))
- **harness:** o CLAUDE.md para de mandar o handbook vencer o código, e o gate para de cobrar redação ([#665](https://github.com/ERP-Bem-Comum/core-api/pull/665))
- **handbook:** api_documentations declara que é contrato do LEGADO, não do core-api ([#663](https://github.com/ERP-Bem-Comum/core-api/pull/663))
- **handbook:** tickets/todo era fotografia de junho — 14 cards, 14 entregues ([#662](https://github.com/ERP-Bem-Comum/core-api/pull/662))
- **handbook:** ia_tooling sai de research/ e vira reference/ia-tooling ([#661](https://github.com/ERP-Bem-Comum/core-api/pull/661))
- **rules:** gate estrutural pergunta ao git, não ao disco ([#657](https://github.com/ERP-Bem-Comum/core-api/pull/657))
- **lint:** a Inquiry-0029 fecha — o ganho que a migração prometia sai de uma flag ([#651](https://github.com/ERP-Bem-Comum/core-api/pull/651))
- **cleanup:** gate de links reconhece diretório local-only sem barra final ([#652](https://github.com/ERP-Bem-Comum/core-api/pull/652))
- **cleanup:** o gate de links passa a enxergar as rules, não só o CLAUDE.md ([#648](https://github.com/ERP-Bem-Comum/core-api/pull/648))
- **adr:** o port `Authenticator` nunca existiu — e a premissa já tinha ido adiante ([#647](https://github.com/ERP-Bem-Comum/core-api/pull/647))
- **harness:** as 4 últimas rules param de prometer o que o código nunca teve ([#644](https://github.com/ERP-Bem-Comum/core-api/pull/644))
- **deploy:** o QA aponta para o dono (ERP-INFRA), com o drift registrado ([#640](https://github.com/ERP-Bem-Comum/core-api/pull/640))
- **incidents:** o `denied` do GHCR era transitório — as duas hipóteses, testadas ([#639](https://github.com/ERP-Bem-Comum/core-api/pull/639))
- **inquiries:** o acervo ganha estado consultável e chega ao harness
- **harness:** agent-memory passa a ser versionada
- **harness:** as instruções param de ensinar o mecanismo que não existe mais
- **harness:** expurga a pipeline W0→W3 e o spec-kit do repositório
- **handbook:** specs/ passa a viver no handbook, com o resto da documentação
- **cleanup:** wave `done` passa a provar que o relatório existe
- **inquiries:** trocar de linter sob TS 7 é migrar enforcement, não ferramenta
- **inquiries:** o EDD da P.O. cita 13 linhas de código, e as 13 conferem
- **inquiries:** as teses de 7 branches órfãs sobrevivem sem o código delas
- **harness:** integra a reconstrução do harness, o inventário dos 57 ADRs e o CNPJ alfanumérico ([#629](https://github.com/ERP-Bem-Comum/core-api/pull/629))
- **pipeline:** registra STATE do ticket FIN-UNDO-RECON-DESTINATION (closed-green)
- **pipeline:** registra STATE do ticket REP6-STATUS-DISPLAYSTATUS (closed-green)
- **pipeline:** registra STATE do ticket CTR-RENUMBER-VIGENCIA-YEAR (closed-green)
- **harness:** reconstrói as rules a partir dos ADRs e abre as specs 038-040 ([#619](https://github.com/ERP-Bem-Comum/core-api/pull/619))
- **adr:** ADR-0055 — Amazon Cognito como autoridade de authN (supersede parcial do 0024) ([#605](https://github.com/ERP-Bem-Comum/core-api/pull/605))
- **pipeline:** registra STATE do ticket DASH-F4-REALIZED-VS-PLANNED (closed-green)
- **pipeline:** registra STATE do ticket DASH-F1-KPI-COST-CENTERS (closed-green)
- **pipeline:** registra STATE do ticket DASH-F5-NO-CONTRACT-TOP5 (closed-green)
- **pipeline:** registra STATE do ticket FIN-RECON-PAID-PARITY (closed-green)
- **pipeline:** registra STATE do ticket REP-CASHFLOW-B (closed-green)
- **pipeline:** registra STATE do ticket REP-CASHFLOW-A (closed-green)
- **pipeline:** registra STATE do ticket REP6-GENERAL-REPORT-D (Slice D closed-green)
- **pipeline:** registra STATE do ticket REP6-GENERAL-REPORT-A (Slice A closed-green)
- **infra:** trava a matriz de drivers do compose.yaml — guard do #456 um nível acima ([#575](https://github.com/ERP-Bem-Comum/core-api/pull/575))
- **ci:** porta do MySQL de teste configurável por MYSQL_PORT — Parte B da #500 (sucede #528) ([#572](https://github.com/ERP-Bem-Comum/core-api/pull/572))
- **commit-policy:** check do trailer Assisted-by, label-gated — #549 ([#571](https://github.com/ERP-Bem-Comum/core-api/pull/571))
- **semgrep:** gate de enforcement de ADR-0020 (mysqlEnum/json) — #548 ([#551](https://github.com/ERP-Bem-Comum/core-api/pull/551))
- **governance:** adota política de contribuição assistida por IA — ADR-0054 ([#547](https://github.com/ERP-Bem-Comum/core-api/pull/547))
- **testing:** contrato de isolamento de testes de integração — #535 ([#546](https://github.com/ERP-Bem-Comum/core-api/pull/546))
- **integration:** remove continue-on-error — gate acurado (Fase 2 do #523) ([#545](https://github.com/ERP-Bem-Comum/core-api/pull/545))
- **etl:** asserção collaborators 2→3 (fixture tem 3 desde 2026-07-02) — #522 ([#544](https://github.com/ERP-Bem-Comum/core-api/pull/544))
- **partners:** suppliers-batch-reader limpa por tabela, não por id — #521 ([#543](https://github.com/ERP-Bem-Comum/core-api/pull/543))
- **budget-plans:** CA3 legacy-id assere cause.errno=1062, não /duplicate/i — #520 ([#542](https://github.com/ERP-Bem-Comum/core-api/pull/542))
- **integration:** workflow matricial de integração MySQL/MinIO — #523 (report-only) ([#537](https://github.com/ERP-Bem-Comum/core-api/pull/537))

### Não classificado

1 merge(s) do range sem linha de mensagem convencional no corpo —
listados aqui para que a ausência seja visível, e não deduzida:

- `b0c63e6f` — Merge pull request #835 from ERP-Bem-Comum/chore/integra-frentes-abertas

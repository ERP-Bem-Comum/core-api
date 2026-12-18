---
paths:
  - 'api-collections-hurl/**'
  - 'tests/fixtures/http-edge/**'
---

Suíte da borda HTTP em **Hurl** — normativo: **[ADR-0074](../../handbook/architecture/adr/0074-hurl-replaces-bruno-http-edge-suite.md)**. O resultado do runner é a fonte de verdade, nunca a leitura do arquivo.

- **Bruno não é norma.** Os ADRs do Bruno estão substituídos pelo ADR-0074 (a skill `estado-do-repo` lista); o que eles estabeleceram e continua valendo está reafirmado no próprio ADR-0074. Registro histórico em `handbook/` ainda descreve o Bruno e não se reescreve.

- **A suíte é gitignored de propósito.** `api-collections-hurl/` e `api-collections-http/` são uso interno enquanto o seed E2E não for gate. O `.hurl` nasce sem segredo (variável vem de `--variables-file`) e é versionável no dia em que virar gate; o `.http` não é, porque só funciona com o token colado no arquivo. Por ser gitignored, a suíte existe só no checkout principal: de uma worktree, resolva o caminho com `git rev-parse --path-format=absolute --git-common-dir`, nunca contando níveis de `..`.

- **Não há gate E2E da borda.** Não cite um `.hurl` como prova de que uma rota funciona sem ter rodado. O seed e o banco limpo se reproduzem com `swift scripts/debug/macos/local-e2e.swift --reset`.

- **Com `AUTH_RBAC_MODE` em bypass, os asserts de `403` ficam vermelhos, e isso não é defeito da suíte.** Eles verificam "autenticado sem permissão → 403", e sob bypass todo autenticado é super-usuário; o modo vem de `AUTH_RBAC_MODE`, no ambiente do servidor que a suíte alcança. Não conserte esses casos na suíte: eles voltam ao verde quando o RBAC for religado.

- **Invocação:**
  - `--file-root .` é obrigatório: sem ele, os uploads de foto morrem com `unauthorized access to file`;
  - o access token expira em minutos: gere-o imediatamente antes de rodar;
  - `--jobs 1` é obrigatório: `--test` paraleliza e o rate limit de login é compartilhado, então dois arquivos logando se envenenam com `429`;
  - `--continue-on-error` em CI, porque o Hurl para no primeiro assert que falha dentro do arquivo.

- **`[Captures]` não cruzam arquivos.** Ou o arquivo é autocontido (login → ações), ou o valor vem de `--variables-file`.

- **`hurlfmt --check` antes de commitar** — é o único gate de sintaxe. Ele pega `{{process.env.X}}` (sintaxe do Bruno, truncada para `{{process}}` sem erro) e body de texto sem cerca ```` ``` ````, cuja primeira palavra vira método HTTP.

- **Asserção tolerante ao código real, invariante forte.** Validação de querystring pode responder `400` (Zod) onde se esperaria `422`: aceite o real em vez de afrouxar a rota. O que nunca se aceita é `500`; sem status conhecido, o request afirma `[Asserts] status < 500`.

- **Dado de cadastro é sintético, e CPF é único por criação.** O índice único de CPF em `auth_user` recusa documento repetido. CPF/CNPJ válidos por módulo 11, UUID v4 real (o nil UUID devolve `400`, não `404`) e `{{newUuid}}` para valor único por execução. CPF inválido de propósito se preserva onde há teste do `422`.

- **Fixture binário de upload vive em [`tests/fixtures/http-edge/`](../../tests/fixtures/http-edge/)**, versionado, nunca dentro das pastas gitignored. Os caminhos nos `.hurl`/`.http` são relativos ao arquivo e variam com a profundidade.

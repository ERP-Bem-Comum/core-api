---
name: project-consistent-type-definitions-vs-readonly
description: O oxlint deste repo PREFERE `interface` (consistent-type-definitions sem opção), e o `type X = Readonly<{...}>` do src/ só passa porque a regra não vê type-alias com type-reference no RHS
metadata:
  type: project
---

O `.oxlintrc.json` liga `typescript/consistent-type-definitions` como `"error"`, **sem opção**. O default
dessa regra é `interface`: provado com probe — `oxlint -A all -D typescript/consistent-type-definitions`
sobre um arquivo com os três casos acusa só `type A = { a: number }` ("Use `interface` instead of
`type`") e deixa passar `type B = Readonly<{ b: number }>` e `interface C {}`. Ou seja: **o lint deste
repo prefere `interface`, não `type`.**

O `src/` usa `type` mesmo assim porque a regra só flagra type-alias cujo RHS é um **object literal type
puro**. O idioma do projeto — `type X = Readonly<{ ... }>` — tem um **type reference** no RHS e é
invisível para ela. Union de object literals (`type R = { ok: true } | { ok: false }`) também passa. Os
`export interface` que existem estão em `scripts/`.

**Why:** a proibição de `interface` que é norma do repositório é estreita: em **port** de
`application/`, cobrada por `tests/cleanup/application-depends-inward.test.ts` (ver
`.claude/rules/application.md`). Fora disso, preferir `type` é convenção do agente, não regra do repo
— tratar `interface` num script como violação é citar a convenção como se fosse norma.

**How to apply:** ao revisar `interface` fora de port de `application/`, classificar como **nit de
consistência**, não como Major/violação — e dizer explicitamente que o lint, se opinasse, opinaria a
favor do `interface`. Em todo `src/`, `type X = Readonly<{...}>` continua sendo o idioma. Antes de
afirmar o que a regra aceita, refaça o probe: a configuração pode ter ganhado opção.

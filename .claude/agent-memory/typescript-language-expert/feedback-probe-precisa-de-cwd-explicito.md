---
name: feedback-probe-precisa-de-cwd-explicito
description: Em revisão de worktree, todo comando de shell (gate, grep, git) usa caminho absoluto; o cwd do Bash cai noutra worktree entre chamadas e responde sobre o commit errado em silêncio
metadata:
  type: feedback
---

Em revisão dentro de uma worktree, **todo** comando de shell roda com caminho absoluto explícito —
`pnpm --dir "$W" run typecheck`, `git -C "$W" …`, `grep -r … "$W/src"` — nunca com caminho relativo.

**Why:** o cwd do Bash de sub-agente **reseta entre chamadas e pode cair noutra worktree do mesmo
repositório**, inclusive a última tocada por outro agente do time. Já aconteceu duas vezes, em
agentes diferentes:

- o `Edit` (caminho absoluto) escreveu na worktree sob revisão, e o `pnpm run typecheck` seguinte rodou
  na vizinha — devolveu `EXIT=0` e quase virou o achado "a tese do autor é falsa"; com `--dir` correto
  o mesmo probe deu `TS2366`;
- um `grep` relativo leu o arquivo da worktree vizinha, que já tinha os campos de outra branch, e quase
  virou o falso achado "o reader não popula campo obrigatório".

As worktrees têm a mesma árvore relativa, então `cp src/…`, `grep src/…` e `git status` **funcionam** —
só respondem sobre o commit errado. O sintoma que denuncia: `git log --oneline -1` não bate com o
commit sob revisão. `Read`/`Write`/`Edit` são sempre absolutos e confiáveis; quem quebra é o Bash
relativo. Um `cd "$W" && cmd1 && cmd2` dentro da MESMA chamada é seguro.

**How to apply:** a primeira chamada de Bash da sessão define `W=<path absoluto>` e confere
`git -C "$W" log --oneline -1`. Nenhum resultado de gate entra no laudo sem ter sido produzido com
`--dir`/`-C`/caminho absoluto. Achado "estranho" (campo ausente óbvio demais) se reconfere com `pwd` e
caminho absoluto antes de reportar. Vale também para o revert: `git -C "$W" checkout -- <path>`.

Corolário para o revert de probe: se o arquivo a alterar já está **modificado e não commitado**,
`git checkout --` destrói trabalho alheio — desfazer com `Edit` inverso, não com git.

Ver também [[feedback-prove-green-by-merit]].

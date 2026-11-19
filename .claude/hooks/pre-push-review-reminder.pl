#!/usr/bin/env perl
# Claude Code hook — PreToolUse(Bash), registrado SEM `if:` (ver abaixo).
#
# Barra o push e diz QUAL revisão rodar, dimensionada pelo tamanho do que está sendo publicado.
#
# ─── Por que um lembrete e não a revisão ────────────────────────────────────────────────────────
# Hook executa COMANDO. `/code-review`, `/security-review` e `/code-review ultra` são slash
# commands do loop conversacional do Claude Code — não existe binário que os dispare, e o ultra é
# explicitamente user-triggered e faturado. Um hook que tentasse invocá-los falharia em silêncio, que
# é a pior forma de gate: a que promete cobertura e não entrega.
#
# O que um hook PODE fazer com honestidade é o que este faz — medir o diff (isso é mensurável, ao
# contrário de "tamanho do contexto", que o hook não enxerga) e recusar o push até que a revisão
# proporcional tenha sido feita. Quem aperta o botão continua sendo o humano.
#
# ─── Por que este arquivo é curto ───────────────────────────────────────────────────────────────
# Três rodadas de revisão acharam nove furos, TODOS no mesmo lugar: a tentativa de parsear shell para
# descobrir em que repositório o push aconteceria. Corrigir `&&` deixou a quebra de linha passar;
# corrigir `-C` deixou `--git-dir` passar; um `head -1` fazia o segundo push de um comando composto
# nunca ser medido. Não é azar — a gramática de shell é infinita e uma enumeração de casos é finita.
#
# A superfície foi então reduzida ao que o gate realmente precisa saber: **isto é um push?** Não há
# exceção nenhuma — nem para a wiki, cuja exceção por substring virou um bypass (ver abaixo). Tudo
# barra, e quem precisa passar usa o sentinela. Falha fechada, que é o lado certo de errar num gate.
#
# ⚠️ E o hook NÃO usa `if:` no settings.json. `Bash(git push*)` é match de PREFIXO: `git -C … push`,
# `git --git-dir=… push`, `sudo git push` e `FOO=1 git push` não começam com `git push` e nunca
# invocariam este arquivo. Três rodadas de revisão "provaram" que o script barra esses casos —
# rodando o script à mão, contornando o matcher que, na vida real, filtra antes. O filtro barato
# custava a cobertura inteira; agora o hook roda em todo Bash e decide aqui.
#
# ─── Escape ────────────────────────────────────────────────────────────────────────────────────
# `touch .claude/.skip-push-review` e faça o push. O arquivo é CONSUMIDO no uso: vale uma vez.
#
# ⚠️ O `touch` tem de ser um comando SEPARADO, executado ANTES. Este hook é `PreToolUse`: dispara
# antes do comando inteiro, então `touch … && git push` numa linha só é barrado — o arquivo ainda não
# existe quando o hook olha. Medido no primeiro uso real.
#
# ⚠️ Não é variável de ambiente, e a tentativa anterior de fazê-lo assim estava quebrada em silêncio.
# Este hook roda num processo à parte, disparado ANTES do comando: `export SKIP_PUSH_REVIEW=1` no
# shell do push nunca chega aqui, e o estado de shell não persiste entre comandos da ferramenta Bash.
# O hook documentava — inclusive na mensagem que o usuário lê — uma saída que não existia. Um gate
# sem escape não é rigoroso, é quebrado: a única saída vira `--no-verify` ou desligar o hook, que é
# exatamente o hábito que ele deveria evitar.
#
# O sentinela é um arquivo: o hook enxerga, o `ls` mostra, o gitignore o mantém fora do repo, e
# consumi-lo impede que vire estado permanente esquecido.

use strict;
use warnings;
use utf8;
use FindBin ();
require "$FindBin::Bin/lib/hook.pl";
require "$FindBin::Bin/lib/heredoc.pl";

my $command = field(decode_payload(read_payload()), 'tool_input.command');

# Teste deliberadamente FROUXO: qualquer menção a `git … push` em posição de comando faz o hook
# opinar. Um deny espúrio é visível e recuperável; um furo é silencioso.
#
# ⚠️ Heredoc é CONTEÚDO, não comando. Sem remover o corpo do heredoc, um `git commit -F - <<'EOF'`
# cuja mensagem menciona um push é barrado — o gate impediria documentar o próprio defeito que
# corrige. Aconteceu no primeiro uso, com a mensagem do commit que o introduziu. Só o corpo sai; o
# `git … push` fora do heredoc continua visível, então os bypasses reais seguem fechados.
my @lines = split /\n/, strip_heredoc_bodies($command);
exit 0 unless grep { /git\s+(\S+\s+)*push\b/ } @lines;

my $project = $ENV{CLAUDE_PROJECT_DIR} // '.';
$project = '.' unless length $project;

# Sentinela de uso único: se existe, some e o push passa desta vez.
my $sentinel = "$project/.claude/.skip-push-review";
if (-f $sentinel) {
  unlink $sentinel;
  exit 0;
}

# ⚠️ NÃO há exceção automática para a wiki, e a tentativa de criar uma foi um furo de segurança.
#
# A versão anterior liberava quando o comando continha a substring `.wiki`. Substring casa o comando
# INTEIRO, não o destino: `git push origin dev  # .wiki` — um COMENTÁRIO de shell — desligava o gate.
# O mesmo com `git push origin dev:dev.wiki` e com uma branch `feature/x.wiki`. Os três foram
# medidos, e os três liberavam: um bypass repetível e invisível, ao contrário do sentinela, que some
# no uso e aparece no `ls`.
#
# Saber o destino real exigiria resolver o remote, o que exige interpretar a sintaxe do comando — a
# corrida que este arquivo já perdeu três vezes. Então não há exceção: push de wiki usa o sentinela
# como qualquer outro. Um `touch` a mais numa operação rara, contra um furo permanente.

chdir $project or die "chdir $project: $!\n";

# Contra o upstream quando ele existe; contra a base de integração quando o branch é novo.
(my $upstream = capture('git', 'rev-parse', '--abbrev-ref', '@{upstream}')) =~ s/\s+\z//;
my $base = length $upstream ? $upstream : 'origin/dev';

# ⚠️ Sem base, NEGA. Uma versão antiga fazia `exit 0` aqui — allow — com o comentário "um número
# inventado é pior que nenhum". O raciocínio estava certo e a conclusão invertida: não medir não é
# motivo para liberar, é motivo para não deixar passar sem revisão. Num clone raso, com remote de
# outro nome, ou sem `origin/dev` buscado, o gate desligava sozinho e em silêncio.
unless (quiet_ok('git', 'rev-parse', '--verify', '--quiet', $base)) {
  deny_pretooluse("Push barrado: não consegui medir o diff — a base `$base` não resolve neste clone.\n\n"
      . '  Sem medição não há porte, e sem porte não há revisão dimensionada. Busque a base (`git fetch origin dev`) ou, se a revisão já foi feita, use `touch .claude/.skip-push-review` como comando separado.');
}

my ($files, $insertions) = (0, 0);
my $shortstat = capture('git', 'diff', '--shortstat', "$base...HEAD");
$files      = $1 if $shortstat =~ /(\d+)\s+files?\b/;
$insertions = $1 if $shortstat =~ /(\d+)\s+insertions?\b/;

# Faixas por tamanho do que está sendo PUBLICADO — não por esforço de quem escreveu.
my ($review, $porte);
if ($files <= 3 && $insertions <= 100) {
  ($review, $porte) = ('/code-review', "pequeno (${files} arquivos, ${insertions} linhas)");
}
elsif ($files <= 20 && $insertions <= 800) {
  ($review, $porte) = ('/code-review high', "médio (${files} arquivos, ${insertions} linhas)");
}
else {
  ($review, $porte) = ('/code-review ultra', "grande (${files} arquivos, ${insertions} linhas)");
}

# Segurança não é faixa de tamanho: é faixa de SUPERFÍCIE. Um diff de 5 linhas em auth vale mais
# revisão de segurança que 500 linhas de relatório.
#
# A saída do `git diff` é lida INTEIRA antes de casar. A versão em shell já perdeu esta nota uma vez
# por usar `git diff … | grep -q …` sob `pipefail`: o `grep -q` saía no primeiro acerto, o `git`
# levava SIGPIPE, e o `if` ficava falso apesar de ter casado — justamente nos diffs grandes.
my $sensitive = '';
my @changed   = split /\n/, capture('git', 'diff', '--name-only', "$base...HEAD");
if (grep {
  m{^(src/modules/auth/|src/modules/[a-z-]+/adapters/http/|src/shared/http/|\.github/workflows/|compose|Dockerfile|src/modules/financial/adapters/cnab/)}
} @changed)
{
  $sensitive = "\n  • Tocou auth, borda HTTP, workflow de CI, imagem ou CNAB → rode TAMBÉM `/security-review`.";
}

my $reason = "Push barrado até a revisão do diff.";
$reason .= "\n\n  Porte ${porte} → rode `${review}`.${sensitive}";
$reason .= "\n\n  Depois de revisar (e tratar os achados): rode `touch .claude/.skip-push-review` COMO COMANDO SEPARADO, e então o push. O arquivo vale uma vez e some no uso; na mesma linha do push ele não existe ainda quando este hook olha.";
$reason .= "\n\n  Hook não consegue chamar slash command: quem roda a revisão é você, na sessão. O hook só impede que a etapa seja pulada.";

deny_pretooluse($reason);

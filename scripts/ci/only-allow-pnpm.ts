import process from 'node:process';

const userAgent = process.env['npm_config_user_agent'] ?? '';
const execBase = (process.env['npm_execpath'] ?? '').split(/[\\/]/).pop() ?? '';

const isPnpm = userAgent.startsWith('pnpm/') || (userAgent === '' && execBase.startsWith('pnpm'));

if (!isPnpm) {
  process.stderr.write(
    'Este repositório exige pnpm (ADR-0076). Rode `pnpm install` — o pnpm troca sozinho\n' +
      'para a versão fixada em package.json#packageManager. npm/yarn divergem o lockfile.\n',
  );
  process.exit(1);
}

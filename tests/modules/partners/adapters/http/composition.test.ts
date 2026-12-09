import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildPartnersHttpDeps } from '#src/modules/partners/adapters/http/composition.ts';

describe('partners/adapters/http/composition — base do link de autocadastro', () => {
  it('recusa na montagem a base de autocadastro sem esquema, antes do primeiro convite', async () => {
    await assert.rejects(
      buildPartnersHttpDeps({ driver: 'memory', autocadastroBaseUrl: 'autocadastro.example.org' }),
      /autocadastroBaseUrl deve ser URL absoluta http\(s\)/,
    );
  });

  it('recusa na montagem a base de autocadastro com esquema que não é http(s)', async () => {
    await assert.rejects(
      buildPartnersHttpDeps({ driver: 'memory', autocadastroBaseUrl: 'ftp://example.org/x' }),
      /autocadastroBaseUrl deve ser URL absoluta http\(s\)/,
    );
  });

  it('aceita a base http(s) absoluta e monta as deps', async () => {
    const deps = await buildPartnersHttpDeps({
      driver: 'memory',
      autocadastroBaseUrl: 'https://app.example.org/autocadastro',
    });
    assert.equal(typeof deps.issueCollaboratorInvite, 'function');
  });
});

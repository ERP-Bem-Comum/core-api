import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { withQueryParam } from '#src/shared/utils/url.ts';

describe('shared/utils/url — withQueryParam', () => {
  it('acrescenta o parâmetro a uma URL sem query', () => {
    assert.equal(
      withQueryParam('https://erp.example.org/autocadastro', 'token', 'abc'),
      'https://erp.example.org/autocadastro?token=abc',
    );
  });

  it('preserva os parâmetros que a URL já tinha', () => {
    assert.equal(
      withQueryParam('https://erp.example.org/autocadastro?origem=email', 'token', 'abc'),
      'https://erp.example.org/autocadastro?origem=email&token=abc',
    );
  });

  it('substitui o parâmetro de mesmo nome em vez de duplicar', () => {
    assert.equal(
      withQueryParam('https://erp.example.org/a?token=velho', 'token', 'novo'),
      'https://erp.example.org/a?token=novo',
    );
  });

  it('codifica o valor que tem caractere reservado', () => {
    assert.equal(
      withQueryParam('https://erp.example.org/a', 'token', 'a+b/c=d&e'),
      'https://erp.example.org/a?token=a%2Bb%2Fc%3Dd%26e',
    );
  });
});

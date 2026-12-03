import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

import { structureText } from '#src/modules/financial/adapters/document-reader/native-pdf.ts';

const FIXTURE = readFileSync(new URL('./fixtures/danfse-fortaleza.txt', import.meta.url), 'utf8');

const LINE_BREAK = `EMITENTE DA NFS-e
Prestador do Serviço CNPJ / CPF / NIF 64.894.238/0001
-90
Inscrição Municipal - Telefone (85) 9725-2001
Nome / Nome Empresarial 64.894.238 ALESSANDRA CASTRO DE OLIVEIRA E-mail x@y.com
TOMADOR DO SERVIÇO CNPJ / CPF / NIF 35.400.736/0001-31`;

describe('structureText — DANFSe #566: CNPJ completo + descrição do serviço', () => {
  it('Bug 1 — CNPJ do emitente com quebra de linha → 14 dígitos (não trunca em 12)', () => {
    const r = structureText(LINE_BREAK, 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '64894238000190');
    assert.equal(r.value.supplier?.taxId?.length, 14);
  });

  it('Bug 2 — extrai a "Descrição do Serviço" para `description` (sem "Fornecedor lido")', () => {
    const r = structureText(FIXTURE, 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.match(r.value.description ?? '', /Servi[çc]os de Manuten[çc][ãa]o/);
    assert.doesNotMatch(r.value.description ?? '', /Fornecedor lido/);
    assert.ok((r.value.description ?? '').length <= 500, 'description cabe em varchar(500)');
  });
});

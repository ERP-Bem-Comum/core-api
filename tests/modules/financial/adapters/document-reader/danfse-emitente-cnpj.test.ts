import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

import { structureText } from '#src/modules/financial/adapters/document-reader/native-pdf.ts';

const TEXT = readFileSync(new URL('./fixtures/danfse-fortaleza.txt', import.meta.url), 'utf8');

describe('structureText — DANFSe Fortaleza: CNPJ do emitente', () => {
  it('extrai o CNPJ do EMITENTE (normalizado, 14 dígitos), não o do TOMADOR', () => {
    const r = structureText(TEXT, 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '64894238000190');
    assert.notEqual(r.value.supplier?.taxId, '35400736000131');
  });

  it('extrai o nome do emitente (sem o número de Inscrição Municipal à esquerda)', () => {
    const r = structureText(TEXT, 'unpdf');
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.match(r.value.supplier?.legalName ?? '', /ALESSANDRA CASTRO DE OLIVEIRA/);
  });
});

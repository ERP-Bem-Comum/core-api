import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { structureText } from '#src/modules/financial/adapters/document-reader/native-pdf.ts';

const ALPHANUMERIC = `EMITENTE DA NFS-e
Prestador do Serviço CNPJ / CPF / NIF 12.ABC.345/01DE-35
Inscrição Municipal - Telefone (85) 9725-2001
Nome / Nome Empresarial ACME SERVICOS DIGITAIS LTDA E-mail contato@acme.com
TOMADOR DO SERVIÇO CNPJ / CPF / NIF 35.400.736/0001-31`;

const CPF_BARE_THEN_IM = `EMITENTE DA NFS-e
Prestador do Serviço CNPJ / CPF / NIF 52998224725 IM 0012345 Telefone (85) 9725-2001
Nome / Nome Empresarial MARIA DE SOUZA E-mail maria@exemplo.com
TOMADOR DO SERVIÇO CNPJ / CPF / NIF 35.400.736/0001-31`;

const CPF_MASKED_THEN_IM = `EMITENTE DA NFS-e
Prestador do Serviço CNPJ / CPF / NIF 529.982.247-25 IM 0012345 Telefone (85) 9725-2001
Nome / Nome Empresarial MARIA DE SOUZA E-mail maria@exemplo.com
TOMADOR DO SERVIÇO CNPJ / CPF / NIF 35.400.736/0001-31`;

const GARBAGE_LABEL_THEN_VALID = `NOTA FISCAL DE SERVICO
CNPJ / CPF / NIF NAO INFORMADO 123
CNPJ / CPF / NIF 64.894.238/0001-90`;

describe('structureText — DANFSe: CNPJ alfanumérico sem corromper o CPF', () => {
  it('extrai o CNPJ alfanumérico do emitente (ADR-0044), mascarado e seguido de texto', () => {
    const r = structureText(ALPHANUMERIC, 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '12ABC34501DE35');
  });

  it('CPF bare seguido de "IM 0012345" sai íntegro (11), nunca 14 montados', () => {
    const r = structureText(CPF_BARE_THEN_IM, 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '52998224725');
    assert.equal(r.value.supplier?.taxId?.length, 11);
  });

  it('CPF mascarado seguido de "IM 0012345" sai íntegro (11)', () => {
    const r = structureText(CPF_MASKED_THEN_IM, 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '52998224725');
    assert.equal(r.value.supplier?.taxId?.length, 11);
  });

  it('rótulo preenchido com texto não apaga o identificador válido da ocorrência seguinte', () => {
    const r = structureText(GARBAGE_LABEL_THEN_VALID, 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '64894238000190');
  });
});

import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { structureText } from '#src/modules/financial/adapters/document-reader/native-pdf.ts';

const HEAD = 'NOTA FISCAL DE SERVICO\nEMITENTE DA NFS-e\n';
const TAIL = '\nTOMADOR DO SERVICO';
const withLabel = (line: string): string => `${HEAD}${line}${TAIL}`;

describe('#627 structureText — braço `CNPJ:` lê alfanumérico sem corromper o CPF', () => {
  it('CA1: `CNPJ: 12.345.678/000A-08` sai íntegro (14), não truncado em 11', () => {
    const r = structureText(withLabel('CNPJ: 12.345.678/000A-08'), 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '12345678000A08');
    assert.equal(r.value.supplier?.taxId?.length, 14);
  });

  it('CA2: `CNPJ:` numérico com checksum válido preserva o comportamento de hoje', () => {
    const r = structureText(withLabel('CNPJ: 12.345.678/0001-95'), 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '12345678000195');
  });

  it('CA3: `CPF:` seguido de texto com dígitos sai íntegro (11), nunca 14 montados', () => {
    const r = structureText(withLabel('CPF: 529.982.247-25 IM 0012345'), 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier?.taxId, '52998224725');
    assert.equal(r.value.supplier?.taxId?.length, 11);
  });

  it('CA4: `CNPJ: NAO INFORMADO` degrada para ausência explícita, nunca valor parcial', () => {
    const r = structureText(withLabel('CNPJ: NAO INFORMADO'), 'unpdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.value.supplier, undefined);
  });
});

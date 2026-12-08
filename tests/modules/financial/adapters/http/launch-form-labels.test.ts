import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { LAUNCH_FORMS } from '#src/modules/financial/adapters/cnab/batch-profile.ts';
import { remittancePreviewToDto } from '#src/modules/financial/adapters/http/dto.ts';
import type { RemittancePreview } from '#src/modules/financial/application/use-cases/preview-remittance.ts';

const previewWith = (launchForm: string): RemittancePreview => ({
  lines: [],
  readyCount: 0,
  blockedCount: 0,
  noIssuerCount: 0,
  outOfVanCount: 0,
  notFoundCount: 0,
  notApprovedCount: 0,
  transmittedCount: 0,
  readyTotalCents: 0,
  blockedTotalCents: 0,
  batches: [{ launchForm, payeeBankCode: null, count: 1, totalCents: 100 }],
  unplannedCount: 0,
  unplannedTotalCents: 0,
});

describe('rótulo da forma de lançamento — a tela não mostra código cru', () => {
  it('toda forma que o emissor pode escrever tem rótulo legível', () => {
    for (const form of LAUNCH_FORMS) {
      const dto = remittancePreviewToDto(previewWith(form));
      const label = dto.batches[0]?.launchFormLabel;

      assert.ok(label !== undefined, `forma ${form} não produziu rótulo`);
      assert.notEqual(
        label,
        form,
        `forma ${form} caiu no fallback e sairia como código cru na tela`,
      );
    }
  });

  it('o código cru continua na resposta, ao lado do rótulo', () => {
    for (const form of LAUNCH_FORMS) {
      const dto = remittancePreviewToDto(previewWith(form));
      assert.equal(dto.batches[0]?.launchForm, form);
    }
  });

  it('forma desconhecida continua caindo no próprio código, não num traço', () => {
    const dto = remittancePreviewToDto(previewWith('99'));
    assert.equal(dto.batches[0]?.launchFormLabel, '99');
  });
});

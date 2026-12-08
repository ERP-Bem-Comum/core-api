import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { isCnabEmittableInscription, normalizeInscription } from '../payout/inscription.ts';

export type CedenteConvenioGap =
  | 'cedente-convenio-missing'
  | 'cedente-convenio-malformed'
  | 'cedente-convenio-too-long';

export type CedenteAgencyGap =
  | 'cedente-agency-missing'
  | 'cedente-agency-malformed'
  | 'cedente-agency-digit-malformed';

export type CedenteInscriptionGap =
  | 'cedente-inscription-missing'
  | 'cedente-inscription-alphanumeric';

export type CedenteRemittanceGap = CedenteConvenioGap | CedenteAgencyGap | CedenteInscriptionGap;

const NUMERIC_ONLY = /^\d+$/;

const CONVENIO_MAX_LENGTH = 6;

export const checkCedenteConvenio = (
  account: Readonly<{ convenio: string }>,
): Result<void, CedenteConvenioGap> => {
  const convenio = account.convenio.trim();

  if (convenio === '') return err('cedente-convenio-missing');
  if (!NUMERIC_ONLY.test(convenio)) return err('cedente-convenio-malformed');
  if (convenio.length > CONVENIO_MAX_LENGTH) return err('cedente-convenio-too-long');

  return ok(undefined);
};

const AGENCY_WIDTH = 5;

const AGENCY_CHECK_DIGIT_RE = /^[0-9XP]$/;

export const checkCedenteAgency = (
  account: Readonly<{ agency: string; agencyDigit?: string }>,
): Result<void, CedenteAgencyGap> => {
  const agency = account.agency.trim();

  if (agency === '') return err('cedente-agency-missing');
  if (!NUMERIC_ONLY.test(agency)) return err('cedente-agency-malformed');
  if (agency.length > AGENCY_WIDTH) return err('cedente-agency-malformed');

  const agencyDigit = account.agencyDigit?.trim() ?? '';
  if (agencyDigit !== '' && !AGENCY_CHECK_DIGIT_RE.test(agencyDigit.toUpperCase())) {
    return err('cedente-agency-digit-malformed');
  }

  return ok(undefined);
};

export const checkCedenteInscription = (
  account: Readonly<{ document: string }>,
): Result<void, CedenteInscriptionGap> => {
  if (normalizeInscription(account.document) === '') return err('cedente-inscription-missing');
  if (!isCnabEmittableInscription(account.document)) {
    return err('cedente-inscription-alphanumeric');
  }

  return ok(undefined);
};

export const checkCedenteRemittanceReadiness = (
  account: Readonly<{ convenio: string; agency: string; document: string }>,
): Result<void, CedenteRemittanceGap> => {
  const convenio = checkCedenteConvenio(account);
  if (!convenio.ok) return convenio;

  const agency = checkCedenteAgency(account);
  if (!agency.ok) return agency;

  return checkCedenteInscription(account);
};

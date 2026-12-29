import type { DatabaseError } from './database-error.ts';

/** O que o kit conta sobre si mesmo; só `cause`, a exceção do listener, pode trazer dados do usuário. */
export type Observation =
  | Readonly<{ event: 'statement-slow'; ms: number; sql: string }>
  | Readonly<{ event: 'statement-failed'; error: DatabaseError; sql: string }>
  | Readonly<{ event: 'connection-slow'; ms: number }>
  | Readonly<{
      event: 'transaction-retry' | 'transaction-retry-exhausted';
      label: string;
      error: DatabaseError;
      attempt: number;
      maxAttempts: number;
    }>
  | Readonly<{ event: 'event-delivered'; eventId: string; consumer: string }>
  | Readonly<{
      event: 'event-failed';
      eventId: string;
      consumer: string;
      reason: string;
      attempt: number;
    }>
  | Readonly<{ event: 'event-dead-lettered'; eventId: string; consumer: string; reason: string }>
  | Readonly<{ event: 'listener-threw'; eventId: string; consumer: string; cause: unknown }>
  | Readonly<{
      event: 'delivery-unavailable';
      eventId: string;
      consumer: string;
      error: DatabaseError;
    }>
  | Readonly<{ event: 'queue-full'; eventId: string }>;

export type Observer = (observation: Observation) => void;

export const silent: Observer = () => undefined;

/** Isola o observador: exceção dele não chega a quem usa o banco. */
export const guarded =
  (observe: Observer): Observer =>
  (observation) => {
    try {
      observe(observation);
    } catch {
      return;
    }
  };

import type { UserId } from '../user-id.ts';
import type { Email } from '../email.ts';
import type { RoleId } from '../../authorization/role-id.ts';

export type UserRegistered = Readonly<{
  type: 'UserRegistered';
  userId: UserId;
  email: Email;
  occurredAt: Date;
}>;

export type PasswordChanged = Readonly<{
  type: 'PasswordChanged';
  userId: UserId;
  occurredAt: Date;
}>;

export type RoleAssigned = Readonly<{
  type: 'RoleAssigned';
  userId: UserId;
  roleId: RoleId;
  occurredAt: Date;
}>;

export type RoleRevoked = Readonly<{
  type: 'RoleRevoked';
  userId: UserId;
  roleId: RoleId;
  occurredAt: Date;
}>;

export type UserDisabled = Readonly<{
  type: 'UserDisabled';
  userId: UserId;
  occurredAt: Date;
}>;

export type UserEnabled = Readonly<{
  type: 'UserEnabled';
  userId: UserId;
  occurredAt: Date;
}>;

export type UserProfileUpdated = Readonly<{
  type: 'UserProfileUpdated';
  userId: UserId;
  occurredAt: Date;
}>;

export type UserCreated = Readonly<{
  type: 'UserCreated';
  userId: UserId;
  email: Email;
  createdByAdminId: UserId;
  occurredAt: Date;
}>;

export type UserEvent =
  | UserRegistered
  | UserCreated
  | PasswordChanged
  | RoleAssigned
  | RoleRevoked
  | UserDisabled
  | UserEnabled
  | UserProfileUpdated;

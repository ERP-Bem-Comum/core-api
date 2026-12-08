export type CollaboratorInviteSecret = Readonly<{ token: string; tokenHash: string }>;

export type CollaboratorInviteTokenMinter = Readonly<{
  mint: () => CollaboratorInviteSecret;
  hash: (rawToken: string) => string;
}>;

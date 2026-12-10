export type PasswordResetSecret = Readonly<{ token: string; tokenHash: string }>;

export type PasswordResetTokenMinter = Readonly<{
  mint: () => PasswordResetSecret;
  hash: (rawToken: string) => string;
}>;

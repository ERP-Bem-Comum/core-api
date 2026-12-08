export type RefreshTokenSecret = Readonly<{ token: string; tokenHash: string }>;

export type RefreshTokenMinter = Readonly<{
  mint: () => RefreshTokenSecret;
  hash: (rawToken: string) => string;
}>;

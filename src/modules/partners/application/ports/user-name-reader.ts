export type UserNameReader = Readonly<{
  getUserName: (userId: string) => Promise<string | null>;
}>;

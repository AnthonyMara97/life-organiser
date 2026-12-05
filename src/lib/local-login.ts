import { timingSafeEqual } from "node:crypto";

export const localUsername = "tester";
export const localEmail = "tester@life-organiser.invalid";

export function isLocalTestDatabase(connection: string | undefined): boolean {
  if (!connection || !URL.canParse(connection)) return false;
  const url = new URL(connection);
  return ["postgres:", "postgresql:"].includes(url.protocol) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && !url.search;
}

export function localLoginEnabled(): boolean {
  return process.env.NODE_ENV === "development" &&
    isLocalTestDatabase(process.env.DATABASE_URL) && Boolean(process.env.LOCAL_TEST_PASSWORD);
}

export function matchesLocalLogin(username: string, password: string): boolean {
  if (!localLoginEnabled() || username !== localUsername) return false;
  const expected = Buffer.from(process.env.LOCAL_TEST_PASSWORD!);
  const actual = Buffer.from(password);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

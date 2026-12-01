import { timingSafeEqual } from "node:crypto";

export function isValidBearer(header: string, expectedToken: string): boolean {
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) {
    return false;
  }

  const supplied = Buffer.from(header.slice(prefix.length), "utf8");
  const expected = Buffer.from(expectedToken, "utf8");
  if (supplied.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(supplied, expected);
}

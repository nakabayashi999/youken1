import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const authCookieName = "restaurant_session";

export function isAuthConfigured() {
  return Boolean(process.env.APP_PASSWORD);
}

export function verifyPassword(password: string) {
  const expectedPassword = process.env.APP_PASSWORD;
  if (!expectedPassword) return false;

  const receivedHash = createHash("sha256").update(password).digest();
  const expectedHash = createHash("sha256").update(expectedPassword).digest();
  return timingSafeEqual(receivedHash, expectedHash);
}

export function createSessionToken() {
  const password = process.env.APP_PASSWORD;
  if (!password) throw new Error("APP_PASSWORD is not configured");

  const nonce = randomBytes(32).toString("base64url");
  const signature = createHmac("sha256", password).update(nonce).digest("base64url");
  return `${nonce}.${signature}`;
}

export function verifySessionToken(token?: string) {
  const password = process.env.APP_PASSWORD;
  if (!password || !token) return false;

  const [nonce, signature, ...extra] = token.split(".");
  if (!nonce || !signature || extra.length > 0) return false;

  const receivedSignature = Buffer.from(signature, "base64url");
  const expectedSignature = createHmac("sha256", password).update(nonce).digest();
  return (
    receivedSignature.length === expectedSignature.length &&
    timingSafeEqual(receivedSignature, expectedSignature)
  );
}

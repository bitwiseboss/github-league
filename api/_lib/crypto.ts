import crypto from "node:crypto";

const isProd = () =>
  process.env.NODE_ENV === "production" || process.env.VERCEL === "1";

export function getSessionSecret(): string {
  const val = process.env.SESSION_SECRET?.trim();
  if (val && val.length >= 16) return val;
  if (isProd()) {
    throw new Error("SESSION_SECRET environment variable must be configured (>= 16 chars) in production");
  }
  return "development-session-secret-change-me";
}

function getEncryptionSecret(): string {
  const val = (process.env.TOKEN_ENCRYPTION_KEY || process.env.SESSION_SECRET)?.trim();
  if (val && val.length >= 16) return val;
  if (isProd()) {
    throw new Error("TOKEN_ENCRYPTION_KEY environment variable must be configured (>= 16 chars) in production");
  }
  return "development-fallback-key-change-me";
}

const key = () => crypto.createHash("sha256").update(getEncryptionSecret()).digest();

export const encrypt = (value: string) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `${iv.toString("hex")}.${cipher.getAuthTag().toString("hex")}.${data.toString("hex")}`;
};

export const decrypt = (value: string) => {
  const [iv, tag, data] = value.split(".");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "hex"));
  decipher.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "hex")),
    decipher.final(),
  ]).toString("utf8");
};

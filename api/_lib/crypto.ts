import crypto from "node:crypto";

const secret = () =>
  process.env.TOKEN_ENCRYPTION_KEY ||
  process.env.SESSION_SECRET ||
  "development-fallback-key-change-me";

const key = () => crypto.createHash("sha256").update(secret()).digest();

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

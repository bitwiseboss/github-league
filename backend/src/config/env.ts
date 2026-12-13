import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: z
    .string()
    .default("file:./dev.db"),
  PORT: z.coerce.number().default(4000),
  FRONTEND_ORIGIN: z.string().default("http://localhost:5173"),
  GITHUB_CLIENT_ID: z.string().default(""),
  GITHUB_CLIENT_SECRET: z.string().default(""),
  GITHUB_CALLBACK_URL: z
    .string()
    .default("http://localhost:4000/auth/github/callback"),
  SESSION_SECRET: z
    .string()
    .min(16)
    .default("development-session-secret-change-me"),
  TOKEN_ENCRYPTION_KEY: z.string().default(""),
  CRON_ENABLED: z.enum(["true", "false"]).default("false"),
});
export const env = schema.parse(process.env);

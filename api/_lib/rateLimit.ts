import type express from "express";
import { prisma } from "./prisma.js";

export type RateLimitStore = {
  consume(key: string, max: number, windowMs: number): Promise<{ allowed: boolean; remaining: number; resetAt: Date }>;
};

export const prismaRateLimitStore: RateLimitStore = {
  async consume(key, max, windowMs) {
    const now = new Date();
    const nextReset = new Date(now.getTime() + windowMs);

    const client = prisma as typeof prisma & {
      $queryRaw?: <T = unknown>(strings: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
    };

    if (typeof client.$queryRaw === "function") {
      const rows = await client.$queryRaw<Array<{ count: number; resetAt: Date }>>`
        INSERT INTO "RateLimit" ("key", "count", "resetAt")
        VALUES (${key}, 1, ${nextReset})
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN 1 ELSE "RateLimit"."count" + 1 END,
          "resetAt" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN ${nextReset} ELSE "RateLimit"."resetAt" END
        RETURNING "count", "resetAt"
      `;
      const row = rows[0];
      return {
        allowed: row.count <= max,
        remaining: Math.max(0, max - row.count),
        resetAt: new Date(row.resetAt),
      };
    }

    const record = await prisma.$transaction(async (tx) => {
      const existing = await tx.rateLimit.findUnique({ where: { key } });
      if (!existing || existing.resetAt <= now) {
        return tx.rateLimit.upsert({
          where: { key },
          update: { count: 1, resetAt: nextReset },
          create: { key, count: 1, resetAt: nextReset },
        });
      }
      return tx.rateLimit.update({
        where: { key },
        data: { count: { increment: 1 } },
      });
    });

    return {
      allowed: record.count <= max,
      remaining: Math.max(0, max - record.count),
      resetAt: record.resetAt,
    };
  },
};

export function createPersistentRateLimiter(opts: {
  prefix: string;
  windowMs: number;
  max: number;
  keyGenerator?: (req: express.Request) => string;
  store?: RateLimitStore;
}): express.RequestHandler {
  const store = opts.store ?? prismaRateLimitStore;

  return async (req, res, next) => {
    try {
      const subject =
        opts.keyGenerator?.(req) ||
        req.user?.id ||
        req.ip ||
        "anonymous";
      const key = `${opts.prefix}:${subject}`;
      const result = await store.consume(key, opts.max, opts.windowMs);

      res.setHeader("X-RateLimit-Limit", String(opts.max));
      res.setHeader("X-RateLimit-Remaining", String(result.remaining));
      res.setHeader("X-RateLimit-Reset", String(Math.ceil(result.resetAt.getTime() / 1000)));

      if (!result.allowed) {
        return res.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Please try again later.",
          },
        });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

// Express's permissive query-string typings are narrowed at each Zod boundary.
// @ts-nocheck
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import rateLimit from "express-rate-limit";
import axios from "axios";
import crypto from "node:crypto";
import { z } from "zod";
import { env } from "./config/env.js";
import { prisma } from "./db/prisma.js";
import { encrypt } from "./utils/crypto.js";
import {
  errors,
  envelope,
  page,
  requireAdmin,
  requireAuth,
  validate,
  ApiError,
} from "./middleware/core.js";
import { syncUser } from "./modules/contributions/sync.js";
const app = express();
app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true }));
app.use(express.json());
app.use(cookieParser(env.SESSION_SECRET));
const authLimit = rateLimit({
  windowMs: 15 * 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
});
const syncLimit = rateLimit({
  windowMs: 10 * 60_000,
  max: 1,
  keyGenerator: (r) => r.user?.id || r.ip,
  standardHeaders: true,
  legacyHeaders: false,
});
const query = z.object({
  query: z
    .object({ page: z.string().optional(), pageSize: z.string().optional() })
    .passthrough(),
  body: z.unknown(),
  params: z.unknown(),
});
const publicUser = (u: any) => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
  githubUrl: `https://github.com/${u.username}`,
  communityId: u.communityId,
  communityName: u.community?.name || null,
  score: u.score,
  rank: u.rank,
  joinedAt: u.createdAt,
  isAdmin: u.isAdmin,
  isBlocked: u.isBlocked,
  visibility: u.visibility,
  bio: u.bio,
});
app.get("/health", (_q, r) => r.json({ data: { status: "ok" } }));
app.get("/auth/github", authLimit, (_q, r) => {
  if (!env.GITHUB_CLIENT_ID)
    throw new ApiError(
      503,
      "OAUTH_NOT_CONFIGURED",
      "GitHub OAuth is not configured",
    );
  const state = crypto.randomBytes(24).toString("hex");
  r.cookie("oauth_state", state, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    signed: true,
    maxAge: 10 * 60_000,
  });
  r.redirect(
    `https://github.com/login/oauth/authorize?client_id=${env.GITHUB_CLIENT_ID}&redirect_uri=${encodeURIComponent(env.GITHUB_CALLBACK_URL)}&state=${state}&scope=${encodeURIComponent("read:user user:email repo")}`,
  );
});
app.get("/auth/github/callback", authLimit, async (req, res, next) => {
  try {
    const code = z.string().parse(req.query.code);
    const state = z.string().parse(req.query.state);
    if (!req.signedCookies?.oauth_state || state !== req.signedCookies.oauth_state)
      throw new ApiError(401, "OAUTH_FAILED", "GitHub sign-in could not be verified");
    res.clearCookie("oauth_state");
    const token = await axios.post(
      "https://github.com/login/oauth/access_token",
      {
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
      },
      { headers: { accept: "application/json" } },
    );
    if (!token.data.access_token)
      throw new ApiError(
        401,
        "OAUTH_FAILED",
        "GitHub did not issue an access token",
      );
    const gh = await axios.get("https://api.github.com/user", {
      headers: { authorization: `Bearer ${token.data.access_token}` },
    });
    const email = gh.data.email || (await axios.get("https://api.github.com/user/emails", {
      headers: { authorization: `Bearer ${token.data.access_token}` },
    })).data.find((item: { primary?: boolean; verified?: boolean }) => item.primary && item.verified)?.email || null;
    const user = await prisma.user.upsert({
      where: { githubId: String(gh.data.id) },
      update: {
        username: gh.data.login,
        displayName: gh.data.name || gh.data.login,
        avatarUrl: gh.data.avatar_url,
        email,
        accessToken: encrypt(token.data.access_token),
      },
      create: {
        githubId: String(gh.data.id),
        username: gh.data.login,
        displayName: gh.data.name || gh.data.login,
        avatarUrl: gh.data.avatar_url,
        email,
        accessToken: encrypt(token.data.access_token),
      },
    });
    res.cookie("session", user.id, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      signed: true,
      maxAge: 7 * 86400_000,
    });
    // Import contribution data in the background. The callback stays fast and
    // the dashboard can immediately load the signed-in profile.
    void syncUser(user.id).catch((error) => console.error("Initial GitHub sync failed", error));
    res.redirect(`${env.FRONTEND_ORIGIN}/auth/callback`);
  } catch (e) {
    const message = e instanceof ApiError ? e.message : "GitHub sign-in failed";
    res.redirect(`${env.FRONTEND_ORIGIN}/auth/callback?error=${encodeURIComponent(message)}`);
  }
});
app.get("/auth/me", requireAuth, async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.id },
    include: { community: true },
  });
  res.json({ data: publicUser(u) });
});
app.post("/auth/logout", requireAuth, (req, res) => {
  res.clearCookie("session");
  res.status(204).end();
});
app.post("/sync/me", requireAuth, syncLimit, async (req, res, next) => {
  try {
    await syncUser(req.user!.id);
    res.status(202).json({ data: { status: "PENDING" } });
  } catch (e) {
    next(e);
  }
});
app.get("/sync/status", requireAuth, async (req, res) =>
  res.json({
    data: await prisma.syncLog.findFirst({
      where: { userId: req.user!.id },
      orderBy: { startedAt: "desc" },
    }),
  }),
);
app.get("/users/:id", async (req, res, next) => {
  try {
    const u = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { community: true },
    });
    if (!u || u.visibility === "private")
      throw new ApiError(404, "NOT_FOUND", "User not found");
    const rank =
      (await prisma.user.count({ where: { score: { gt: u.score } } })) + 1;
    res.json({ data: publicUser({ ...u, rank }) });
  } catch (e) {
    next(e);
  }
});
app.get("/users/:id/contributions", validate(query), async (req, res, next) => {
  try {
    const { page: pn, pageSize } = page(req.query);
    const where = { userId: req.params.id };
    const [data, total] = await Promise.all([
      prisma.contribution.findMany({
        where,
        include: { repository: true },
        skip: (pn - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: "desc" },
      }),
      prisma.contribution.count({ where }),
    ]);
    res.json(envelope(data, total, { page: pn, pageSize }));
  } catch (e) {
    next(e);
  }
});
app.get("/me/contributions", requireAuth, validate(query), async (req, res) => {
  const { page: pn, pageSize } = page(req.query);
  const where = { userId: req.user!.id };
  const [data, total] = await Promise.all([
    prisma.contribution.findMany({
      where,
      include: { repository: true },
      skip: (pn - 1) * pageSize,
      take: pageSize,
      orderBy: { createdAt: "desc" },
    }),
    prisma.contribution.count({ where }),
  ]);
  res.json(envelope(data, total, { page: pn, pageSize }));
});
app.get("/users/by-username/:username", async (req, res, next) => {
  try {
    const u = await prisma.user.findUnique({
      where: { username: req.params.username },
      include: { community: true },
    });
    if (!u || u.visibility === "private")
      throw new ApiError(404, "NOT_FOUND", "User not found");
    const rank = (await prisma.user.count({ where: { score: { gt: u.score } } })) + 1;
    res.json({ data: publicUser({ ...u, rank }) });
  } catch (e) {
    next(e);
  }
});
app.patch("/users/me", requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        displayName: z.string().min(1).optional(),
        bio: z.string().max(500).optional(),
        visibility: z.enum(["public", "private"]).optional(),
      })
      .parse(req.body);
    res.json({
      data: await prisma.user.update({
        where: { id: req.user!.id },
        data: body,
      }),
    });
  } catch (e) {
    next(e);
  }
});
app.delete("/users/me", requireAuth, async (req, res, next) => {
  try {
    await prisma.user.delete({ where: { id: req.user!.id } });
    res.clearCookie("session");
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});
app.get("/leaderboard", validate(query), async (req, res, next) => {
  try {
    const { page: pn, pageSize } = page(req.query);
    const scope =
      req.query.scope === "community" && req.query.communityId
        ? { communityId: String(req.query.communityId) }
        : {};
    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where: { ...scope, isBlocked: false, visibility: "public" },
        include: { community: true },
        orderBy: { score: "desc" },
        skip: (pn - 1) * pageSize,
        take: pageSize,
      }),
      prisma.user.count({
        where: { ...scope, isBlocked: false, visibility: "public" },
      }),
    ]);
    res.json(
      envelope(
        data.map((u, i) =>
          publicUser({ ...u, rank: (pn - 1) * pageSize + i + 1 }),
        ),
        total,
        { page: pn, pageSize },
      ),
    );
  } catch (e) {
    next(e);
  }
});
app.get("/communities", validate(query), async (req, res) => {
  const p = page(req.query);
  const [data, total] = await Promise.all([
    prisma.community.findMany({
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
    }),
    prisma.community.count(),
  ]);
  res.json(envelope(data, total, p));
});
app.get("/communities/:id", async (req, res, next) => {
  try {
    const c = await prisma.community.findUnique({
      where: { id: req.params.id },
    });
    if (!c) throw new ApiError(404, "NOT_FOUND", "Community not found");
    res.json({ data: c });
  } catch (e) {
    next(e);
  }
});
const communityBody = z.object({
  body: z.object({
    name: z.string().min(2),
    description: z.string().max(500).optional(),
  }),
  query: z.unknown(),
  params: z.unknown(),
});
app.post(
  "/communities",
  requireAuth,
  requireAdmin,
  validate(communityBody),
  async (req, res, next) => {
    try {
      res
        .status(201)
        .json({ data: await prisma.community.create({ data: req.body }) });
    } catch (e) {
      next(e);
    }
  },
);
app.patch(
  "/communities/:id",
  requireAuth,
  requireAdmin,
  validate(communityBody),
  async (req, res, next) => {
    try {
      res.json({
        data: await prisma.community.update({
          where: { id: req.params.id },
          data: req.body,
        }),
      });
    } catch (e) {
      next(e);
    }
  },
);
app.delete(
  "/communities/:id",
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      await prisma.community.delete({ where: { id: req.params.id } });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  },
);
app.get("/notifications", requireAuth, validate(query), async (req, res) => {
  const p = page(req.query);
  const where = { userId: req.user!.id };
  const [data, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
      orderBy: { createdAt: "desc" },
    }),
    prisma.notification.count({ where }),
  ]);
  res.json(envelope(data, total, p));
});
app.patch("/notifications/:id/read", requireAuth, async (req, res, next) => {
  try {
    const n = await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user!.id },
      data: { isRead: true },
    });
    if (!n.count)
      throw new ApiError(404, "NOT_FOUND", "Notification not found");
    res.json({ data: { isRead: true } });
  } catch (e) {
    next(e);
  }
});
app.patch("/notifications/read-all", requireAuth, async (req, res) => {
  await prisma.notification.updateMany({
    where: { userId: req.user!.id },
    data: { isRead: true },
  });
  res.status(204).end();
});
app.get("/admin/stats", requireAuth, requireAdmin, async (_q, res) => {
  const [users, contributions, communities, failed] = await Promise.all([
    prisma.user.count(),
    prisma.contribution.count(),
    prisma.community.count(),
    prisma.syncLog.count({ where: { status: "FAILED" } }),
  ]);
  res.json({ data: { users, contributions, communities, sync: { failed } } });
});
app.get(
  "/admin/users",
  requireAuth,
  requireAdmin,
  validate(query),
  async (req, res) => {
    const p = page(req.query);
    const q = String(req.query.search || "");
    const where = { username: { contains: q } };
    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        include: { community: true },
        skip: (p.page - 1) * p.pageSize,
        take: p.pageSize,
      }),
      prisma.user.count({ where }),
    ]);
    res.json(envelope(data.map(publicUser), total, p));
  },
);
for (const [path, isBlocked] of [
  ["/admin/users/:id/block", true],
  ["/admin/users/:id/unblock", false],
] as const)
  app.patch(path, requireAuth, requireAdmin, async (req, res, next) => {
    try {
      res.json({
        data: await prisma.user.update({
          where: { id: req.params.id },
          data: { isBlocked },
        }),
      });
    } catch (e) {
      next(e);
    }
  });
app.get("/admin/scoring-rules", requireAuth, requireAdmin, async (_q, res) =>
  res.json({ data: await prisma.scoringRule.findMany() }),
);
app.put(
  "/admin/scoring-rules",
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const rules = z
        .array(
          z.object({
            contributionType: z.enum(["PULL_REQUEST", "ISSUE", "REVIEW"]),
            status: z.enum(["OPEN", "MERGED", "CLOSED"]),
            points: z.number().int().min(0),
          }),
        )
        .parse(req.body);
      await prisma.$transaction(
        rules.map((r) =>
          prisma.scoringRule.upsert({
            where: {
              contributionType_status: {
                contributionType: r.contributionType,
                status: r.status,
              },
            },
            update: { points: r.points },
            create: r,
          }),
        ),
      );
      res.json({ data: await prisma.scoringRule.findMany() });
    } catch (e) {
      next(e);
    }
  },
);
app.get("/admin/reports", requireAuth, requireAdmin, (_q, res) =>
  res.json(envelope([], 0, { page: 1, pageSize: 20 })),
);
app.patch("/admin/reports/:id/:action", requireAuth, requireAdmin, (_q, res) =>
  res.status(204).end(),
);
app.use(errors);
app.listen(env.PORT, () =>
  console.log(`GitHub League API listening on :${env.PORT}`),
);
export default app;

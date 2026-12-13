// @ts-nocheck
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import rateLimit from "express-rate-limit";
import axios from "axios";
import crypto from "node:crypto";
import { z, ZodError, type ZodTypeAny } from "zod";
import { ensureSeeded, prisma } from "./_lib/prisma.js";
import { encrypt } from "./_lib/crypto.js";
import { fetchUserRepos, syncUser } from "./_lib/sync.js";

const SESSION_SECRET =
  process.env.SESSION_SECRET || "development-session-secret-change-me";
const FRONTEND_ORIGIN =
  process.env.FRONTEND_ORIGIN || "https://github-league-delta.vercel.app";
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || "";
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || "";
const GITHUB_CALLBACK_URL =
  process.env.GITHUB_CALLBACK_URL ||
  `${FRONTEND_ORIGIN}/api/auth/github/callback`;

class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const validate =
  (schema: ZodTypeAny) => (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      req.body = parsed.body;
      req.query = parsed.query;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid request",
            fields: error.flatten().fieldErrors,
          },
        });
      }
      next(error);
    }
  };

const requireAuth = async (req: express.Request, _res: express.Response, next: express.NextFunction) => {
  try {
    const id = req.signedCookies?.session;
    if (!id) throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required");
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user || user.isBlocked) {
      throw new ApiError(401, "UNAUTHENTICATED", "Your session is invalid");
    }
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
};

const requireAdmin = (req: express.Request, _res: express.Response, next: express.NextFunction) =>
  req.user?.isAdmin
    ? next()
    : next(new ApiError(403, "FORBIDDEN", "Administrator access is required"));

const page = (q: unknown) => {
  const obj = q as Record<string, string>;
  return {
    page: Math.max(1, Number(obj.page) || 1),
    pageSize: Math.min(100, Math.max(1, Number(obj.pageSize) || 20)),
  };
};

const envelope = (
  data: unknown,
  total: number,
  { page: p, pageSize }: { page: number; pageSize: number },
) => ({ data, meta: { total, page: p, pageSize } });

const publicUser = (u: any) => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
  githubUrl: `https://github.com/${u.username}`,
  communityId: u.communityId,
  communityName: u.community?.name || null,
  score: u.score,
  rank: u.rank ?? 1,
  joinedAt: u.createdAt,
  isAdmin: u.isAdmin,
  isBlocked: u.isBlocked,
  visibility: u.visibility,
  bio: u.bio,
});

const app = express();
app.set("trust proxy", 1);

// Strip leading /api prefix when routed through Vercel rewrites
app.use((req, _res, next) => {
  if (req.url === "/api") req.url = "/";
  else if (req.url.startsWith("/api/")) req.url = req.url.slice(4);
  next();
});

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(cookieParser(SESSION_SECRET));

app.use(async (_req, _res, next) => {
  try {
    await ensureSeeded();
    next();
  } catch (e) {
    next(e);
  }
});

const authLimit = rateLimit({
  windowMs: 15 * 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

const syncLimit = rateLimit({
  windowMs: 60_000,
  max: 3,
  keyGenerator: (r) => r.user?.id || r.ip,
  standardHeaders: true,
  legacyHeaders: false,
});

const querySchema = z.object({
  query: z
    .object({ page: z.string().optional(), pageSize: z.string().optional() })
    .passthrough(),
  body: z.unknown(),
  params: z.unknown(),
});

const isSecureCookie = (req: express.Request) =>
  req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";

app.get("/health", (_q, r) => r.json({ data: { status: "ok" } }));

app.get("/auth/github", authLimit, (req, res) => {
  if (!GITHUB_CLIENT_ID) {
    throw new ApiError(503, "OAUTH_NOT_CONFIGURED", "GitHub OAuth is not configured");
  }
  const state = crypto.randomBytes(24).toString("hex");
  res.cookie("oauth_state", state, {
    httpOnly: true,
    secure: isSecureCookie(req),
    sameSite: "lax",
    signed: true,
    maxAge: 10 * 60_000,
  });
  res.redirect(
    `https://github.com/login/oauth/authorize?client_id=${GITHUB_CLIENT_ID}&redirect_uri=${encodeURIComponent(GITHUB_CALLBACK_URL)}&state=${state}&scope=${encodeURIComponent("read:user user:email")}`,
  );
});

app.get("/auth/github/callback", authLimit, async (req, res) => {
  try {
    const code = z.string().parse(req.query.code);
    const state = z.string().parse(req.query.state);
    if (!req.signedCookies?.oauth_state || state !== req.signedCookies.oauth_state) {
      throw new ApiError(401, "OAUTH_FAILED", "GitHub sign-in could not be verified");
    }
    res.clearCookie("oauth_state");

    const tokenRes = await axios.post(
      "https://github.com/login/oauth/access_token",
      {
        client_id: GITHUB_CLIENT_ID,
        client_secret: GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: GITHUB_CALLBACK_URL,
      },
      { headers: { accept: "application/json" } },
    );

    if (!tokenRes.data.access_token) {
      throw new ApiError(401, "OAUTH_FAILED", "GitHub did not issue an access token");
    }

    const accessToken = tokenRes.data.access_token as string;
    const gh = await axios.get("https://api.github.com/user", {
      headers: { authorization: `Bearer ${accessToken}` },
    });

    let email: string | null = gh.data.email || null;
    if (!email) {
      try {
        const emails = await axios.get("https://api.github.com/user/emails", {
          headers: { authorization: `Bearer ${accessToken}` },
        });
        email =
          emails.data.find((item: { primary?: boolean; verified?: boolean }) => item.primary && item.verified)?.email ||
          null;
      } catch {
        email = null;
      }
    }

    const isOwnerAdmin = String(gh.data.login).toLowerCase() === "bitwiseboss";
    const existing = await prisma.user.findUnique({ where: { githubId: String(gh.data.id) } });

    const user = await prisma.user.upsert({
      where: { githubId: String(gh.data.id) },
      update: {
        username: gh.data.login,
        displayName: gh.data.name || gh.data.login,
        avatarUrl: gh.data.avatar_url,
        email,
        accessToken: encrypt(accessToken),
        ...(existing?.bio ? {} : { bio: gh.data.bio || null }),
        ...(isOwnerAdmin ? { isAdmin: true } : {}),
      },
      create: {
        githubId: String(gh.data.id),
        username: gh.data.login,
        displayName: gh.data.name || gh.data.login,
        avatarUrl: gh.data.avatar_url,
        email,
        bio: gh.data.bio || null,
        accessToken: encrypt(accessToken),
        isAdmin: isOwnerAdmin,
      },
    });

    if (!existing) {
      await prisma.notification.create({
        data: {
          userId: user.id,
          type: "WELCOME",
          message: `Welcome to GitHub League, @${user.username}! Click "Sync now" on your dashboard to import your external PRs, issues, and reviews.`,
        },
      });
    }

    res.cookie("session", user.id, {
      httpOnly: true,
      secure: isSecureCookie(req),
      sameSite: "lax",
      signed: true,
      maxAge: 7 * 86400_000,
    });

    res.redirect("/auth/callback");
  } catch (e) {
    const message = e instanceof ApiError ? e.message : "GitHub sign-in failed";
    res.redirect(`/auth/callback?error=${encodeURIComponent(message)}`);
  }
});

app.get("/auth/me", requireAuth, async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.id },
    include: { community: true },
  });
  const rank = (await prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } })) + 1;
  res.json({ data: publicUser({ ...u, rank }) });
});

app.post("/auth/logout", (_req, res) => {
  res.clearCookie("session");
  res.status(204).end();
});

app.post("/sync/me", requireAuth, syncLimit, async (req, res, next) => {
  try {
    const result = await syncUser(req.user!.id);
    res.json({
      data: {
        status: "SUCCESS",
        syncedCount: result.syncedCount,
        score: result.score,
      },
    });
  } catch (e) {
    next(e);
  }
});

app.get("/sync/status", requireAuth, async (req, res) => {
  res.json({
    data: await prisma.syncLog.findFirst({
      where: { userId: req.user!.id },
      orderBy: { startedAt: "desc" },
    }),
  });
});

app.get("/github/repos", requireAuth, async (req, res, next) => {
  try {
    const repos = await fetchUserRepos(req.user!.accessToken);
    res.json({ data: repos });
  } catch (e) {
    next(e);
  }
});

app.get("/me/summary", requireAuth, async (req, res, next) => {
  try {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86400_000);
    const eightyFourDaysAgo = new Date(now.getTime() - 84 * 86400_000);

    const [rank, allContribs, mergedPrs, lastSync, unreadNotifications] = await Promise.all([
      prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } }).then((c) => c + 1),
      prisma.contribution.findMany({
        where: { userId: u.id },
        orderBy: { createdAt: "asc" },
      }),
      prisma.contribution.count({
        where: { userId: u.id, type: "PULL_REQUEST", status: "MERGED" },
      }),
      prisma.syncLog.findFirst({
        where: { userId: u.id, status: "SUCCESS" },
        orderBy: { finishedAt: "desc" },
      }),
      prisma.notification.count({
        where: { userId: u.id, isRead: false },
      }),
    ]);

    const weeklyPoints = allContribs
      .filter((c) => c.createdAt >= sevenDaysAgo)
      .reduce((acc, c) => acc + c.points, 0);

    // Build 84-day heatmap buckets (0-4 intensity)
    const dayCounts = new Map<string, number>();
    for (const c of allContribs) {
      if (c.createdAt >= eightyFourDaysAgo) {
        const key = c.createdAt.toISOString().slice(0, 10);
        dayCounts.set(key, (dayCounts.get(key) || 0) + 1);
      }
    }
    const heatmap: number[] = [];
    for (let d = 83; d >= 0; d -= 1) {
      const date = new Date(now.getTime() - d * 86400_000).toISOString().slice(0, 10);
      const count = dayCounts.get(date) || 0;
      heatmap.push(count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4);
    }

    // Build 8-week cumulative score trend
    const trend: Array<{ week: string; score: number }> = [];
    for (let w = 7; w >= 0; w -= 1) {
      const end = new Date(now.getTime() - w * 7 * 86400_000);
      const label = end.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const cumulative = allContribs
        .filter((c) => c.createdAt <= end)
        .reduce((acc, c) => acc + c.points, 0);
      trend.push({ week: label, score: cumulative });
    }

    res.json({
      data: {
        score: u.score,
        rank,
        weeklyPoints,
        mergedPrs,
        totalContributions: allContribs.length,
        lastSyncedAt: lastSync?.finishedAt || null,
        unreadNotifications,
        heatmap,
        trend,
      },
    });
  } catch (e) {
    next(e);
  }
});

app.get("/me/contributions", requireAuth, validate(querySchema), async (req, res) => {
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

app.post("/users/me/community", requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        communityId: z.string().optional(),
        name: z.string().min(2).max(80).optional(),
        description: z.string().max(300).optional(),
      })
      .parse(req.body);

    let community;
    if (body.communityId) {
      community = await prisma.community.findUnique({ where: { id: body.communityId } });
      if (!community) throw new ApiError(404, "NOT_FOUND", "Community not found");
    } else if (body.name) {
      const trimmed = body.name.trim();
      community = await prisma.community.upsert({
        where: { name: trimmed },
        update: {},
        create: { name: trimmed, description: body.description?.trim() || "Developer community" },
      });
    } else {
      throw new ApiError(400, "VALIDATION_ERROR", "Select or enter a community");
    }

    const prevCommunityId = req.user!.communityId;
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { communityId: community.id },
    });

    if (prevCommunityId && prevCommunityId !== community.id) {
      const prevCount = await prisma.user.count({ where: { communityId: prevCommunityId } });
      await prisma.community.update({
        where: { id: prevCommunityId },
        data: { memberCount: prevCount },
      });
    }

    const newCount = await prisma.user.count({ where: { communityId: community.id } });
    const updatedCommunity = await prisma.community.update({
      where: { id: community.id },
      data: { memberCount: newCount },
    });

    res.json({ data: updatedCommunity });
  } catch (e) {
    next(e);
  }
});

app.get("/users/by-username/:username", async (req, res, next) => {
  try {
    const viewerId = req.signedCookies?.session;
    const u = await prisma.user.findUnique({
      where: { username: req.params.username },
      include: { community: true },
    });
    if (!u || (u.visibility === "private" && u.id !== viewerId)) {
      throw new ApiError(404, "NOT_FOUND", "User not found");
    }
    const [rank, mergedPrs, allContribs] = await Promise.all([
      prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } }).then((c) => c + 1),
      prisma.contribution.count({
        where: { userId: u.id, type: "PULL_REQUEST", status: "MERGED" },
      }),
      prisma.contribution.findMany({
        where: { userId: u.id },
        select: { createdAt: true },
      }),
    ]);

    const now = new Date();
    const eightyFourDaysAgo = new Date(now.getTime() - 84 * 86400_000);
    const dayCounts = new Map<string, number>();
    for (const c of allContribs) {
      if (c.createdAt >= eightyFourDaysAgo) {
        const key = c.createdAt.toISOString().slice(0, 10);
        dayCounts.set(key, (dayCounts.get(key) || 0) + 1);
      }
    }
    const heatmap: number[] = [];
    for (let d = 83; d >= 0; d -= 1) {
      const date = new Date(now.getTime() - d * 86400_000).toISOString().slice(0, 10);
      const count = dayCounts.get(date) || 0;
      heatmap.push(count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4);
    }

    res.json({
      data: {
        ...publicUser({ ...u, rank }),
        mergedPrs,
        totalContributions: allContribs.length,
        heatmap,
      },
    });
  } catch (e) {
    next(e);
  }
});

app.get("/users/:id", async (req, res, next) => {
  try {
    const u = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { community: true },
    });
    if (!u || u.visibility === "private") {
      throw new ApiError(404, "NOT_FOUND", "User not found");
    }
    const rank = (await prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } })) + 1;
    res.json({ data: publicUser({ ...u, rank }) });
  } catch (e) {
    next(e);
  }
});

app.get("/users/:id/contributions", validate(querySchema), async (req, res, next) => {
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

app.patch("/users/me", requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        displayName: z.string().min(1).max(80).optional(),
        bio: z.string().max(500).optional(),
        avatarUrl: z.string().url().optional(),
        visibility: z.enum(["public", "private"]).optional(),
      })
      .parse(req.body);
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: body,
      include: { community: true },
    });
    res.json({ data: publicUser(updated) });
  } catch (e) {
    next(e);
  }
});

app.delete("/users/me", requireAuth, async (req, res, next) => {
  try {
    const prevCommunityId = req.user!.communityId;
    await prisma.user.delete({ where: { id: req.user!.id } });
    if (prevCommunityId) {
      const cnt = await prisma.user.count({ where: { communityId: prevCommunityId } });
      await prisma.community.update({ where: { id: prevCommunityId }, data: { memberCount: cnt } });
    }
    res.clearCookie("session");
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

app.get("/leaderboard", validate(querySchema), async (req, res, next) => {
  try {
    const { page: pn, pageSize } = page(req.query);
    const search = String(req.query.search || "").trim();
    const scope =
      req.query.scope === "community" && req.query.communityId
        ? { communityId: String(req.query.communityId) }
        : {};
    const where = {
      ...scope,
      isBlocked: false,
      visibility: "public" as const,
      ...(search ? { username: { contains: search, mode: "insensitive" as const } } : {}),
    };
    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        include: { community: true },
        orderBy: [{ score: "desc" }, { createdAt: "asc" }],
        skip: (pn - 1) * pageSize,
        take: pageSize,
      }),
      prisma.user.count({ where }),
    ]);
    res.json(
      envelope(
        data.map((u, i) => publicUser({ ...u, rank: (pn - 1) * pageSize + i + 1 })),
        total,
        { page: pn, pageSize },
      ),
    );
  } catch (e) {
    next(e);
  }
});

app.get("/communities", validate(querySchema), async (req, res) => {
  const p = page(req.query);
  const [communities, total] = await Promise.all([
    prisma.community.findMany({
      include: {
        users: {
          where: { isBlocked: false },
          select: { score: true },
        },
      },
      orderBy: { memberCount: "desc" },
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
    }),
    prisma.community.count(),
  ]);
  const enriched = communities.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    memberCount: c.users.length,
    totalScore: c.users.reduce((sum, u) => sum + u.score, 0),
    createdAt: c.createdAt,
  }));
  res.json(envelope(enriched, total, p));
});

app.get("/communities/my/messages", requireAuth, async (req, res, next) => {
  try {
    const communityId = req.user!.communityId;
    if (!communityId) return res.json({ data: [] });
    const channel = String(req.query.channel || "general");
    const messages = await prisma.communityMessage.findMany({
      where: { communityId, channel },
      include: { user: { select: { username: true, displayName: true, avatarUrl: true } } },
      orderBy: { createdAt: "asc" },
      take: 100,
    });
    res.json({ data: messages });
  } catch (e) {
    next(e);
  }
});

app.post("/communities/my/messages", requireAuth, async (req, res, next) => {
  try {
    const communityId = req.user!.communityId;
    if (!communityId) throw new ApiError(400, "NO_COMMUNITY", "Join a community first");
    const body = z
      .object({
        channel: z.string().min(1).max(40).default("general"),
        text: z.string().min(1).max(1000),
      })
      .parse(req.body);
    const created = await prisma.communityMessage.create({
      data: {
        communityId,
        userId: req.user!.id,
        channel: body.channel,
        text: body.text.trim(),
      },
      include: { user: { select: { username: true, displayName: true, avatarUrl: true } } },
    });
    res.status(201).json({ data: created });
  } catch (e) {
    next(e);
  }
});

app.post("/communities/messages/:id/react", requireAuth, async (req, res, next) => {
  try {
    const updated = await prisma.communityMessage.update({
      where: { id: req.params.id },
      data: { reactions: { increment: 1 } },
    });
    res.json({ data: updated });
  } catch (e) {
    next(e);
  }
});

app.get("/communities/:id", async (req, res, next) => {
  try {
    const c = await prisma.community.findUnique({ where: { id: req.params.id } });
    if (!c) throw new ApiError(404, "NOT_FOUND", "Community not found");
    res.json({ data: c });
  } catch (e) {
    next(e);
  }
});

app.get("/communities/:id/members", async (req, res, next) => {
  try {
    const members = await prisma.user.findMany({
      where: { communityId: req.params.id, isBlocked: false, visibility: "public" },
      include: { community: true },
      orderBy: { score: "desc" },
      take: 100,
    });
    res.json({ data: members.map((u, i) => publicUser({ ...u, rank: i + 1 })) });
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

app.post("/communities", requireAuth, requireAdmin, validate(communityBody), async (req, res, next) => {
  try {
    res.status(201).json({ data: await prisma.community.create({ data: req.body }) });
  } catch (e) {
    next(e);
  }
});

app.patch("/communities/:id", requireAuth, requireAdmin, validate(communityBody), async (req, res, next) => {
  try {
    res.json({
      data: await prisma.community.update({ where: { id: req.params.id }, data: req.body }),
    });
  } catch (e) {
    next(e);
  }
});

app.delete("/communities/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    await prisma.community.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

app.get("/notifications", requireAuth, validate(querySchema), async (req, res) => {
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
    if (!n.count) throw new ApiError(404, "NOT_FOUND", "Notification not found");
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

app.get("/stats", async (_req, res) => {
  const [users, contributions, communities] = await Promise.all([
    prisma.user.count({ where: { isBlocked: false } }),
    prisma.contribution.count(),
    prisma.community.count(),
  ]);
  res.json({ data: { users, contributions, communities } });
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

app.get("/admin/users", requireAuth, requireAdmin, validate(querySchema), async (req, res) => {
  const p = page(req.query);
  const q = String(req.query.search || "");
  const where = q ? { username: { contains: q, mode: "insensitive" as const } } : {};
  const [data, total] = await Promise.all([
    prisma.user.findMany({
      where,
      include: { community: true },
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
      orderBy: { score: "desc" },
    }),
    prisma.user.count({ where }),
  ]);
  res.json(envelope(data.map(publicUser), total, p));
});

for (const [path, isBlocked] of [
  ["/admin/users/:id/block", true],
  ["/admin/users/:id/unblock", false],
] as const) {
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
}

app.get("/admin/scoring-rules", requireAuth, requireAdmin, async (_q, res) =>
  res.json({ data: await prisma.scoringRule.findMany() }),
);

app.put("/admin/scoring-rules", requireAuth, requireAdmin, async (req, res, next) => {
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
});

app.get("/admin/reports", requireAuth, requireAdmin, (_q, res) =>
  res.json(envelope([], 0, { page: 1, pageSize: 20 })),
);

app.patch("/admin/reports/:id/:action", requireAuth, requireAdmin, (_q, res) =>
  res.status(204).end(),
);

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof ApiError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message } });
  }
  console.error(error);
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message:
        process.env.NODE_ENV === "production"
          ? "Unexpected server error"
          : error instanceof Error
            ? error.message
            : "Unexpected server error",
    },
  });
});

export default app;

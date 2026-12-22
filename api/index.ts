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
import { fetchUserRepos, searchGoodFirstIssues, syncUser } from "./_lib/sync.js";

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
  headline: u.headline || null,
  skills: u.skills || [],
  openToWork: Boolean(u.openToWork),
  sponsorUrl: u.sponsorUrl || null,
  plan: u.plan || "free",
  profileViews: u.profileViews ?? 0,
});

const escXml = (v: string) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function buildWeeklyStreak(dates: Date[]): number {
  if (!dates.length) return 0;
  const weekBuckets = new Set(
    dates.map((d) => {
      const start = new Date(d);
      start.setUTCHours(0, 0, 0, 0);
      start.setUTCDate(start.getUTCDate() - start.getUTCDay());
      return start.toISOString().slice(0, 10);
    }),
  );
  let streak = 0;
  const cursor = new Date();
  cursor.setUTCHours(0, 0, 0, 0);
  cursor.setUTCDate(cursor.getUTCDate() - cursor.getUTCDay());
  // Allow current week or previous week to start active streak
  if (!weekBuckets.has(cursor.toISOString().slice(0, 10))) {
    cursor.setUTCDate(cursor.getUTCDate() - 7);
  }
  while (weekBuckets.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 7);
  }
  return streak;
}

const app = express();
app.set("trust proxy", 1);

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

// Embeddable SVG Proof-of-Work Badge for GitHub Profile READMEs
app.get("/badge/:username.svg", async (req, res) => {
  const username = String(req.params.username || "").trim();
  const u = await prisma.user.findUnique({
    where: { username },
    include: { community: true },
  });

  if (!u || u.visibility === "private") {
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=120");
    return res.send(
      `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="108" viewBox="0 0 420 108" role="img" aria-label="GitHub League Badge">
        <rect width="420" height="108" rx="14" fill="#101828"/>
        <text x="24" y="46" fill="#d7f266" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700">GITHUB LEAGUE</text>
        <text x="24" y="72" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="600">@${escXml(username)} — Profile not public yet</text>
      </svg>`,
    );
  }

  const [rank, mergedPrs, totalContribs] = await Promise.all([
    prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } }).then((c) => c + 1),
    prisma.contribution.count({ where: { userId: u.id, type: "PULL_REQUEST", status: "MERGED" } }),
    prisma.contribution.count({ where: { userId: u.id } }),
  ]);

  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
  res.send(
    `<svg xmlns="http://www.w3.org/2000/svg" width="490" height="132" viewBox="0 0 490 132" role="img" aria-label="GitHub League Proof of Work">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#101828"/>
          <stop offset="100%" stop-color="#163b32"/>
        </linearGradient>
      </defs>
      <rect width="490" height="132" rx="16" fill="url(#bg)"/>
      <rect x="1" y="1" width="488" height="130" rx="15" fill="none" stroke="#1d9a6c" stroke-opacity="0.45"/>
      <rect x="20" y="18" width="122" height="22" rx="11" fill="#d7f266"/>
      <text x="32" y="33" fill="#101828" font-family="Segoe UI, Arial, sans-serif" font-size="10" font-weight="800" letter-spacing="0.8">GITHUB LEAGUE</text>
      <text x="470" y="34" text-anchor="end" fill="#98a2b3" font-family="Segoe UI, Arial, sans-serif" font-size="11">${escXml(u.community?.name || "Open Source Global")}</text>
      <text x="20" y="68" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="700">@${escXml(u.username)}</text>
      <text x="20" y="88" fill="#98a2b3" font-family="Segoe UI, Arial, sans-serif" font-size="12">${escXml(u.headline || u.displayName)}${u.openToWork ? "  •  Open to work" : ""}</text>
      <g transform="translate(20, 102)">
        <text x="0" y="12" fill="#d7f266" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700">#${rank} Global</text>
        <text x="115" y="12" fill="#76d6a9" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700">${u.score.toLocaleString()} pts</text>
        <text x="225" y="12" fill="#e4e7ec" font-family="Segoe UI, Arial, sans-serif" font-size="13">${mergedPrs} merged PRs</text>
        <text x="345" y="12" fill="#98a2b3" font-family="Segoe UI, Arial, sans-serif" font-size="13">${totalContribs} synced</text>
      </g>
    </svg>`,
  );
});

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

// Live Good First Issues Explorer (powered by GitHub Search API)
app.get("/discover/issues", async (req, res, next) => {
  try {
    const language = typeof req.query.language === "string" ? req.query.language : undefined;
    const viewerId = req.signedCookies?.session;
    const viewer = viewerId ? await prisma.user.findUnique({ where: { id: viewerId } }) : null;
    const issues = await searchGoodFirstIssues(language, viewer?.accessToken);
    res.json({ data: issues });
  } catch (e: any) {
    if (e?.status === 403 || e?.status === 429) {
      return res.json({ data: [], rateLimited: true });
    }
    next(e);
  }
});

// Active Quests tied to real user metrics
app.get("/quests", requireAuth, async (req, res, next) => {
  try {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const [totalContribs, mergedPrs, reviews, claimsCount] = await Promise.all([
      prisma.contribution.count({ where: { userId: u.id } }),
      prisma.contribution.count({ where: { userId: u.id, type: "PULL_REQUEST", status: "MERGED" } }),
      prisma.contribution.count({ where: { userId: u.id, type: "REVIEW" } }),
      prisma.bountyClaim.count({ where: { claimantId: u.id } }),
    ]);

    const quests = [
      {
        id: "q-sync",
        title: "Verify your GitHub identity",
        description: "Connect your GitHub account and join a developer community.",
        category: "Onboarding",
        progress: u.communityId ? 1 : 0,
        target: 1,
        rewardLabel: "Profile Live",
        completed: Boolean(u.communityId),
      },
      {
        id: "q-portfolio",
        title: "Complete your Proof-of-Work card",
        description: "Add at least 2 skills and a developer headline so recruiters can find you.",
        category: "Career",
        progress: Math.min(2, (u.skills?.length || 0) >= 2 ? 1 : 0) + (u.headline ? 1 : 0),
        target: 2,
        rewardLabel: "Talent Pool Ready",
        completed: (u.skills?.length || 0) >= 2 && Boolean(u.headline),
      },
      {
        id: "q-first-pr",
        title: "Ship external open source",
        description: "Have at least 1 external PR, issue, or review synced from GitHub.",
        category: "Open Source",
        progress: Math.min(1, totalContribs),
        target: 1,
        rewardLabel: "First Impact",
        completed: totalContribs >= 1,
      },
      {
        id: "q-merger",
        title: "Merge 3 external Pull Requests",
        description: "Land 3 merged PRs in repositories owned by other maintainers or orgs.",
        category: "Builder",
        progress: Math.min(3, mergedPrs),
        target: 3,
        rewardLabel: "+30 League Pts",
        completed: mergedPrs >= 3,
      },
      {
        id: "q-reviewer",
        title: "Mentor through Code Reviews",
        description: "Submit 2 constructive PR reviews on external repositories.",
        category: "Community",
        progress: Math.min(2, reviews),
        target: 2,
        rewardLabel: "Reviewer Badge",
        completed: reviews >= 2,
      },
      {
        id: "q-bounty",
        title: "Tackle a Bounty Issue",
        description: "Submit a PR claim against an open-source bounty on the Bounties board.",
        category: "Bounties",
        progress: Math.min(1, claimsCount),
        target: 1,
        rewardLabel: "Earn Rewards",
        completed: claimsCount >= 1,
      },
    ];
    res.json({ data: quests });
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

    const [rank, allContribs, mergedPrs, lastSync, unreadNotifications, unreadOutreach] =
      await Promise.all([
        prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } }).then((c) => c + 1),
        prisma.contribution.findMany({
          where: { userId: u.id },
          include: { repository: true },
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
        prisma.outreachMessage.count({
          where: { recipientId: u.id },
        }),
      ]);

    const weeklyPoints = allContribs
      .filter((c) => c.createdAt >= sevenDaysAgo)
      .reduce((acc, c) => acc + c.points, 0);

    const weeklyStreak = buildWeeklyStreak(allContribs.map((c) => c.createdAt));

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

    const trend: Array<{ week: string; score: number }> = [];
    for (let w = 7; w >= 0; w -= 1) {
      const end = new Date(now.getTime() - w * 7 * 86400_000);
      const label = end.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const cumulative = allContribs
        .filter((c) => c.createdAt <= end)
        .reduce((acc, c) => acc + c.points, 0);
      trend.push({ week: label, score: cumulative });
    }

    // Top external repos contributed to
    const repoMap = new Map<string, number>();
    for (const c of allContribs) {
      const name = c.repository?.fullName || "external/repo";
      repoMap.set(name, (repoMap.get(name) || 0) + c.points);
    }
    const topRepos = [...repoMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, points]) => ({ name, points }));

    res.json({
      data: {
        score: u.score,
        rank,
        weeklyPoints,
        weeklyStreak,
        mergedPrs,
        totalContributions: allContribs.length,
        lastSyncedAt: lastSync?.finishedAt || null,
        unreadNotifications,
        outreachCount: unreadOutreach,
        profileViews: u.profileViews,
        topRepos,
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

    if (viewerId !== u.id) {
      await prisma.user.update({
        where: { id: u.id },
        data: { profileViews: { increment: 1 } },
      });
      u.profileViews += 1;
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
        weeklyStreak: buildWeeklyStreak(allContribs.map((c) => c.createdAt)),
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
        headline: z.string().max(120).optional(),
        skills: z.array(z.string().min(1).max(30)).max(12).optional(),
        openToWork: z.boolean().optional(),
        sponsorUrl: z
          .union([z.string().url(), z.literal("")])
          .optional()
          .transform((v) => (v === "" ? null : v)),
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

// Talent Pool Discovery for Recruiters & Collaborators
app.get("/talent", async (req, res, next) => {
  try {
    const search = String(req.query.search || "").trim();
    const skill = String(req.query.skill || "").trim();
    const openOnly = req.query.openToWork === "true";
    const minScore = Number(req.query.minScore || 0) || 0;

    const users = await prisma.user.findMany({
      where: {
        isBlocked: false,
        visibility: "public",
        ...(openOnly ? { openToWork: true } : {}),
        ...(minScore > 0 ? { score: { gte: minScore } } : {}),
        ...(skill ? { skills: { has: skill } } : {}),
        ...(search
          ? {
              OR: [
                { username: { contains: search, mode: "insensitive" } },
                { displayName: { contains: search, mode: "insensitive" } },
                { headline: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        community: true,
        _count: { select: { contributions: true } },
      },
      orderBy: [{ openToWork: "desc" }, { score: "desc" }],
      take: 60,
    });

    res.json({
      data: users.map((u, i) => ({
        ...publicUser({ ...u, rank: i + 1 }),
        totalContributions: u._count.contributions,
      })),
    });
  } catch (e) {
    next(e);
  }
});

app.post("/talent/:username/contact", requireAuth, async (req, res, next) => {
  try {
    const recipient = await prisma.user.findUnique({ where: { username: req.params.username } });
    if (!recipient || recipient.isBlocked || recipient.visibility === "private") {
      throw new ApiError(404, "NOT_FOUND", "Developer not found");
    }
    if (recipient.id === req.user!.id) {
      throw new ApiError(400, "INVALID_ACTION", "You cannot send outreach to yourself");
    }
    const body = z
      .object({
        company: z.string().min(2).max(100),
        roleTitle: z.string().min(2).max(100),
        compensation: z.string().max(80).optional(),
        message: z.string().min(10).max(1000),
      })
      .parse(req.body);

    const created = await prisma.outreachMessage.create({
      data: {
        senderId: req.user!.id,
        recipientId: recipient.id,
        company: body.company.trim(),
        roleTitle: body.roleTitle.trim(),
        compensation: body.compensation?.trim() || null,
        message: body.message.trim(),
      },
    });

    await prisma.notification.create({
      data: {
        userId: recipient.id,
        type: "OUTREACH",
        message: `New opportunity from ${body.company.trim()} (${body.roleTitle.trim()}) sent by @${req.user!.username}. Check your Inbox in Notifications!`,
      },
    });

    res.status(201).json({ data: created });
  } catch (e) {
    next(e);
  }
});

app.get("/outreach/inbox", requireAuth, async (req, res, next) => {
  try {
    const items = await prisma.outreachMessage.findMany({
      where: { recipientId: req.user!.id },
      include: { sender: { select: { username: true, displayName: true, avatarUrl: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ data: items });
  } catch (e) {
    next(e);
  }
});

// Sponsored Bounties Marketplace
app.get("/bounties", async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" && req.query.status !== "ALL"
      ? req.query.status
      : undefined;
    const difficulty = typeof req.query.difficulty === "string" && req.query.difficulty !== "ALL"
      ? req.query.difficulty
      : undefined;

    const bounties = await prisma.bounty.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(difficulty ? { difficulty } : {}),
      },
      include: {
        creator: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
        claims: {
          include: {
            claimant: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
      take: 50,
    });
    res.json({ data: bounties });
  } catch (e) {
    next(e);
  }
});

app.post("/bounties", requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        repoFullName: z.string().min(3).max(120),
        issueUrl: z.string().url(),
        title: z.string().min(4).max(160),
        description: z.string().min(10).max(1500),
        rewardAmount: z.coerce.number().int().min(5).max(50000),
        currency: z.enum(["USD", "INR"]).default("USD"),
        difficulty: z.enum(["Easy", "Medium", "Hard"]).default("Medium"),
        tags: z.array(z.string().min(1).max(30)).max(6).default([]),
        featured: z.boolean().default(false),
      })
      .parse(req.body);

    const created = await prisma.bounty.create({
      data: {
        creatorId: req.user!.id,
        repoFullName: body.repoFullName.trim(),
        issueUrl: body.issueUrl.trim(),
        title: body.title.trim(),
        description: body.description.trim(),
        rewardAmount: body.rewardAmount,
        currency: body.currency,
        difficulty: body.difficulty,
        tags: body.tags,
        featured: body.featured,
      },
      include: {
        creator: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
        claims: true,
      },
    });
    res.status(201).json({ data: created });
  } catch (e) {
    next(e);
  }
});

app.post("/bounties/:id/claim", requireAuth, async (req, res, next) => {
  try {
    const bounty = await prisma.bounty.findUnique({ where: { id: req.params.id } });
    if (!bounty) throw new ApiError(404, "NOT_FOUND", "Bounty not found");
    if (bounty.status === "PAID" || bounty.status === "CLOSED") {
      throw new ApiError(400, "BOUNTY_CLOSED", "This bounty is no longer open for claims");
    }

    const body = z
      .object({
        prUrl: z.string().url(),
        note: z.string().max(600).optional(),
      })
      .parse(req.body);

    const claim = await prisma.bountyClaim.create({
      data: {
        bountyId: bounty.id,
        claimantId: req.user!.id,
        prUrl: body.prUrl.trim(),
        note: body.note?.trim() || null,
      },
      include: {
        claimant: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      },
    });

    await prisma.bounty.update({
      where: { id: bounty.id },
      data: { status: "IN_REVIEW" },
    });

    await prisma.notification.create({
      data: {
        userId: bounty.creatorId,
        type: "BOUNTY_CLAIM",
        message: `@${req.user!.username} submitted a PR claim for bounty "${bounty.title}". Review it on the Bounties page!`,
      },
    });

    res.status(201).json({ data: claim });
  } catch (e) {
    next(e);
  }
});

app.patch("/bounties/claims/:claimId", requireAuth, async (req, res, next) => {
  try {
    const claim = await prisma.bountyClaim.findUnique({
      where: { id: req.params.claimId },
      include: { bounty: true },
    });
    if (!claim) throw new ApiError(404, "NOT_FOUND", "Claim not found");
    if (claim.bounty.creatorId !== req.user!.id && !req.user!.isAdmin) {
      throw new ApiError(403, "FORBIDDEN", "Only the bounty sponsor or admin can review this claim");
    }

    const body = z.object({ status: z.enum(["APPROVED", "REJECTED"]) }).parse(req.body);

    const updated = await prisma.bountyClaim.update({
      where: { id: claim.id },
      data: { status: body.status },
    });

    await prisma.bounty.update({
      where: { id: claim.bountyId },
      data: { status: body.status === "APPROVED" ? "PAID" : "OPEN" },
    });

    await prisma.notification.create({
      data: {
        userId: claim.claimantId,
        type: "BOUNTY_REVIEW",
        message:
          body.status === "APPROVED"
            ? `Your PR claim for "${claim.bounty.title}" (${claim.bounty.currency} ${claim.bounty.rewardAmount}) was approved!`
            : `Your PR claim for "${claim.bounty.title}" needs updates and was returned to OPEN.`,
      },
    });

    res.json({ data: updated });
  } catch (e) {
    next(e);
  }
});

// Monetization Plans & Sponsor Inquiries
app.post("/monetization/request", async (req, res, next) => {
  try {
    const viewerId = req.signedCookies?.session || null;
    const body = z
      .object({
        email: z.string().email(),
        plan: z.enum(["pro", "recruiter", "sponsor"]),
        orgName: z.string().max(120).optional(),
        notes: z.string().max(600).optional(),
      })
      .parse(req.body);

    const created = await prisma.planRequest.create({
      data: {
        userId: viewerId,
        email: body.email.trim(),
        plan: body.plan,
        orgName: body.orgName?.trim() || null,
        notes: body.notes?.trim() || null,
      },
    });

    const admins = await prisma.user.findMany({ where: { isAdmin: true }, select: { id: true } });
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          type: "MONETIZATION",
          message: `New ${body.plan.toUpperCase()} request from ${body.email}${body.orgName ? ` (${body.orgName})` : ""}.`,
        })),
      });
    }

    res.status(201).json({ data: created });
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
  const [users, contributions, communities, openBounties] = await Promise.all([
    prisma.user.count({ where: { isBlocked: false } }),
    prisma.contribution.count(),
    prisma.community.count(),
    prisma.bounty.count({ where: { status: "OPEN" } }),
  ]);
  res.json({ data: { users, contributions, communities, openBounties } });
});

app.get("/admin/stats", requireAuth, requireAdmin, async (_q, res) => {
  const [users, contributions, communities, failed, openBounties, planRequests] = await Promise.all([
    prisma.user.count(),
    prisma.contribution.count(),
    prisma.community.count(),
    prisma.syncLog.count({ where: { status: "FAILED" } }),
    prisma.bounty.count({ where: { status: "OPEN" } }),
    prisma.planRequest.count({ where: { status: "PENDING" } }),
  ]);
  res.json({ data: { users, contributions, communities, openBounties, planRequests, sync: { failed } } });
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

app.patch("/admin/users/:id/plan", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const body = z.object({ plan: z.enum(["free", "pro", "recruiter"]) }).parse(req.body);
    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: { plan: body.plan },
    });
    res.json({ data: publicUser(updated) });
  } catch (e) {
    next(e);
  }
});

app.get("/admin/plan-requests", requireAuth, requireAdmin, async (_req, res) => {
  const list = await prisma.planRequest.findMany({
    include: { user: { select: { username: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json({ data: list });
});

app.patch("/admin/plan-requests/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const body = z.object({ status: z.enum(["APPROVED", "DISMISSED"]) }).parse(req.body);
    const reqRecord = await prisma.planRequest.update({
      where: { id: req.params.id },
      data: { status: body.status },
    });
    if (body.status === "APPROVED" && reqRecord.userId && (reqRecord.plan === "pro" || reqRecord.plan === "recruiter")) {
      await prisma.user.update({
        where: { id: reqRecord.userId },
        data: { plan: reqRecord.plan },
      });
    }
    res.json({ data: reqRecord });
  } catch (e) {
    next(e);
  }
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

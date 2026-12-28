import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import axios from "axios";
import crypto from "node:crypto";
import type { CampusLeague, CampusRoleType, User } from "@prisma/client";
import { z, ZodError, type ZodTypeAny } from "zod";
import { ensureSeeded, prisma } from "./_lib/prisma.js";
import { encrypt, getSessionSecret } from "./_lib/crypto.js";
import { createPersistentRateLimiter } from "./_lib/rateLimit.js";
import {
  fetchUserRepos,
  recomputeUserScore,
  searchGoodFirstIssues,
  syncUser,
} from "./_lib/sync.js";
import { computeLeagueAnalytics } from "./_lib/campusScoring.js";
import {
  SCORING_METHODOLOGY_NOTE,
  buildLeagueReportCsv,
  buildReportStandings,
  buildReportSummary,
  classifySyncFreshness,
  safeCsvFilename,
  type LeagueReportPayload,
  type LeagueReportSummary,
  type ReportStudentRow,
} from "./_lib/campusReport.js";
import {
  escXml,
  isAllowedOrigin,
  isBotUserAgent,
  isSafeHttpsUrl,
  isValidRepoFullName,
  isValidSlug,
  normalizeDiscoverLanguage,
  normalizeEmailDomain,
  normalizeSlug,
  parseGitHubIssueUrl,
  parseGitHubPrUrl,
  truncateText,
} from "./_lib/validators.js";

declare global {
  namespace Express {
    interface Request {
      user?: User;
      campusRole?: CampusRoleType | "GLOBAL_ADMIN";
      campusLeague?: CampusLeague;
    }
  }
}

const FRONTEND_ORIGIN =
  process.env.FRONTEND_ORIGIN || "https://github-league-delta.vercel.app";
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || "";
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || "";
const GITHUB_CALLBACK_URL =
  process.env.GITHUB_CALLBACK_URL ||
  `${FRONTEND_ORIGIN.split(",")[0].trim()}/api/auth/github/callback`;

class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const paramStr = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? value[0] || "" : value || "";

const asyncHandler =
  (
    fn: (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => Promise<unknown>,
  ): express.RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

const validate =
  (schema: ZodTypeAny) =>
  (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      }) as { body: unknown; query: express.Request["query"] };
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

const requireAuth = async (
  req: express.Request,
  _res: express.Response,
  next: express.NextFunction,
) => {
  try {
    const id = req.signedCookies?.session;
    if (!id) throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required");
    const user = await prisma.user.findUnique({ where: { id: String(id) } });
    if (!user || user.isBlocked) {
      throw new ApiError(401, "UNAUTHENTICATED", "Your session is invalid");
    }
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
};

const requireAdmin = (
  req: express.Request,
  _res: express.Response,
  next: express.NextFunction,
) =>
  req.user?.isAdmin
    ? next()
    : next(new ApiError(403, "FORBIDDEN", "Administrator access is required"));

const requireCollegeRole =
  (allowed: CampusRoleType[]): express.RequestHandler =>
  async (req, _res, next) => {
    try {
      if (!req.user) {
        throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required");
      }
      if (req.user.isAdmin) {
        req.campusRole = "GLOBAL_ADMIN";
        return next();
      }
      const collegeId = paramStr(req.params.collegeId);
      if (!collegeId) {
        throw new ApiError(400, "INVALID_COLLEGE", "College ID is required");
      }
      const assignment = await prisma.campusRole.findUnique({
        where: { collegeId_userId: { collegeId, userId: req.user.id } },
      });
      if (!assignment || !allowed.includes(assignment.role)) {
        throw new ApiError(403, "FORBIDDEN", "Campus role access is required for this college");
      }
      req.campusRole = assignment.role;
      next();
    } catch (e) {
      next(e);
    }
  };

const requireLeagueRole =
  (allowed: CampusRoleType[]): express.RequestHandler =>
  async (req, _res, next) => {
    try {
      if (!req.user) {
        throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required");
      }
      const leagueId = paramStr(req.params.leagueId);
      if (!leagueId) {
        throw new ApiError(400, "INVALID_LEAGUE", "League ID is required");
      }
      const league = await prisma.campusLeague.findUnique({ where: { id: leagueId } });
      if (!league) {
        if (req.user.isAdmin) {
          throw new ApiError(404, "NOT_FOUND", "Campus league not found");
        }
        // Return 403 for non-global-admins to avoid leaking whether other leagues exist
        throw new ApiError(403, "FORBIDDEN", "Campus role access is required for this league");
      }
      if (req.user.isAdmin) {
        req.campusRole = "GLOBAL_ADMIN";
        req.campusLeague = league;
        return next();
      }
      const assignment = await prisma.campusRole.findUnique({
        where: { collegeId_userId: { collegeId: league.collegeId, userId: req.user.id } },
      });
      if (!assignment || !allowed.includes(assignment.role)) {
        throw new ApiError(403, "FORBIDDEN", "Campus role access is required for this league");
      }
      req.campusRole = assignment.role;
      req.campusLeague = league;
      next();
    } catch (e) {
      next(e);
    }
  };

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

const hasProAnalytics = (plan?: string | null, isAdmin?: boolean) =>
  Boolean(isAdmin || plan === "pro" || plan === "recruiter");

const publicUser = (u: User & { community?: { name: string } | null; rank?: number }) => ({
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
  profileViews: hasProAnalytics(u.plan, u.isAdmin) ? u.profileViews ?? 0 : null,
});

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
  if (!weekBuckets.has(cursor.toISOString().slice(0, 10))) {
    cursor.setUTCDate(cursor.getUTCDate() - 7);
  }
  while (weekBuckets.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 7);
  }
  return streak;
}

const httpsUrlSchema = z
  .string()
  .refine(isSafeHttpsUrl, "Must be a valid HTTPS URL");

const app = express();
app.set("trust proxy", 1);

app.use((req, _res, next) => {
  if (req.url === "/api") req.url = "/";
  else if (req.url.startsWith("/api/")) req.url = req.url.slice(4);
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      if (isAllowedOrigin(origin, FRONTEND_ORIGIN)) {
        return callback(null, true);
      }
      return callback(new ApiError(403, "FORBIDDEN_ORIGIN", "Origin is not allowed by CORS"));
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: "256kb" }));
app.use(cookieParser(getSessionSecret()));

app.use(async (_req, _res, next) => {
  try {
    await ensureSeeded();
    next();
  } catch (e) {
    next(e);
  }
});

const authLimit = createPersistentRateLimiter({
  prefix: "auth",
  windowMs: 15 * 60_000,
  max: 30,
  keyGenerator: (r) => r.ip || "unknown",
});

const syncLimit = createPersistentRateLimiter({
  prefix: "sync",
  windowMs: 60_000,
  max: 3,
});

const bountyCreateLimit = createPersistentRateLimiter({
  prefix: "bounty_create",
  windowMs: 60 * 60_000,
  max: 10,
});

const bountyClaimLimit = createPersistentRateLimiter({
  prefix: "bounty_claim",
  windowMs: 60 * 60_000,
  max: 15,
});

const outreachLimit = createPersistentRateLimiter({
  prefix: "outreach",
  windowMs: 60 * 60_000,
  max: 10,
});

const monetizationLimit = createPersistentRateLimiter({
  prefix: "monetization",
  windowMs: 60 * 60_000,
  max: 5,
});

const messageLimit = createPersistentRateLimiter({
  prefix: "community_msg",
  windowMs: 60_000,
  max: 30,
});

const invitePreviewLimit = createPersistentRateLimiter({
  prefix: "campus_invite_preview",
  windowMs: 60_000,
  max: 30,
  keyGenerator: (r) => r.ip || "unknown",
});

const inviteJoinLimit = createPersistentRateLimiter({
  prefix: "campus_invite_join",
  windowMs: 15 * 60_000,
  max: 15,
});

const reportExportLimit = createPersistentRateLimiter({
  prefix: "campus_report_export",
  windowMs: 60_000,
  max: 20,
});

const SAFE_JOIN_RETURN_RE = /^\/join\/[A-Za-z0-9_-]{6,64}$/;
const getSafeJoinReturn = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return SAFE_JOIN_RETURN_RE.test(trimmed) ? trimmed : null;
};

const querySchema = z.object({
  query: z
    .object({ page: z.string().optional(), pageSize: z.string().optional() })
    .passthrough(),
  body: z.unknown(),
  params: z.unknown(),
});

const isSecureCookie = (req: express.Request) =>
  req.secure ||
  req.headers["x-forwarded-proto"] === "https" ||
  process.env.NODE_ENV === "production";

app.get("/health", (_q, r) => r.json({ data: { status: "ok" } }));

// Embeddable SVG Proof-of-Work Badge for GitHub Profile READMEs
app.get("/badge/:username.svg", asyncHandler(async (req, res) => {
  const username = paramStr(req.params.username).trim();
  const u = await prisma.user.findUnique({
    where: { username },
    include: { community: true },
  });

  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (!u || u.visibility === "private" || u.isBlocked) {
    res.setHeader("Cache-Control", "public, max-age=120");
    return res.send(
      `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="108" viewBox="0 0 420 108" role="img" aria-label="GitHub League Badge">
        <rect width="420" height="108" rx="14" fill="#101828"/>
        <text x="24" y="46" fill="#d7f266" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700">GITHUB LEAGUE</text>
        <text x="24" y="72" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="600">@${escXml(truncateText(username, 24))} — Profile unavailable</text>
      </svg>`,
    );
  }

  const [rank, mergedPrs, totalContribs] = await Promise.all([
    prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } }).then((c) => c + 1),
    prisma.contribution.count({ where: { userId: u.id, type: "PULL_REQUEST", status: "MERGED" } }),
    prisma.contribution.count({ where: { userId: u.id } }),
  ]);

  const safeCommunity = escXml(truncateText(u.community?.name || "Open Source Global", 28));
  const safeUsername = escXml(truncateText(u.username, 26));
  const safeSubtitle = escXml(
    truncateText(u.headline || u.displayName, 44) + (u.openToWork ? "  •  Open to work" : ""),
  );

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
      <text x="470" y="34" text-anchor="end" fill="#98a2b3" font-family="Segoe UI, Arial, sans-serif" font-size="11">${safeCommunity}</text>
      <text x="20" y="68" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="700">@${safeUsername}</text>
      <text x="20" y="88" fill="#98a2b3" font-family="Segoe UI, Arial, sans-serif" font-size="12">${safeSubtitle}</text>
      <g transform="translate(20, 102)">
        <text x="0" y="12" fill="#d7f266" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700">#${rank} Global</text>
        <text x="115" y="12" fill="#76d6a9" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700">${u.score.toLocaleString()} pts</text>
        <text x="225" y="12" fill="#e4e7ec" font-family="Segoe UI, Arial, sans-serif" font-size="13">${mergedPrs} merged PRs</text>
        <text x="345" y="12" fill="#98a2b3" font-family="Segoe UI, Arial, sans-serif" font-size="13">${totalContribs} synced</text>
      </g>
    </svg>`,
  );
}));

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
  const safeReturnTo = getSafeJoinReturn(req.query.returnTo);
  if (safeReturnTo) {
    res.cookie("oauth_return_to", safeReturnTo, {
      httpOnly: true,
      secure: isSecureCookie(req),
      sameSite: "lax",
      signed: true,
      maxAge: 10 * 60_000,
    });
  } else {
    res.clearCookie("oauth_return_to");
  }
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

    const returnTo = getSafeJoinReturn(req.signedCookies?.oauth_return_to);
    res.clearCookie("oauth_return_to");
    res.redirect(
      returnTo ? `/auth/callback?next=${encodeURIComponent(returnTo)}` : "/auth/callback",
    );
  } catch (e) {
    const message = e instanceof ApiError ? e.message : "GitHub sign-in failed";
    res.redirect(`/auth/callback?error=${encodeURIComponent(message)}`);
  }
});

app.get("/auth/me", requireAuth, asyncHandler(async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.id },
    include: { community: true },
  });
  const rank = (await prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } })) + 1;
  res.json({ data: publicUser({ ...u, rank }) });
}));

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

app.get("/sync/status", requireAuth, asyncHandler(async (req, res) => {
  res.json({
    data: await prisma.syncLog.findFirst({
      where: { userId: req.user!.id },
      orderBy: { startedAt: "desc" },
    }),
  });
}));

app.get("/github/repos", requireAuth, async (req, res, next) => {
  try {
    const repos = await fetchUserRepos(req.user!.accessToken);
    res.json({ data: repos });
  } catch (e) {
    next(e);
  }
});

// Live Good First Issues Explorer (allowlisted language, pagination, caching, safe fallback)
app.get("/discover/issues", async (req, res, next) => {
  try {
    const rawLang = typeof req.query.language === "string" ? req.query.language : "All";
    let safeLang: string;
    try {
      safeLang = normalizeDiscoverLanguage(rawLang);
    } catch {
      throw new ApiError(400, "INVALID_LANGUAGE", "Unsupported language filter");
    }
    const pageNum = Math.max(1, Math.min(10, Number(req.query.page) || 1));
    const viewerId = req.signedCookies?.session;
    const viewer = viewerId ? await prisma.user.findUnique({ where: { id: String(viewerId) } }) : null;
    const result = await searchGoodFirstIssues(safeLang, pageNum, viewer?.accessToken);
    res.setHeader("Cache-Control", "public, max-age=180");
    res.json({
      data: result.items,
      meta: {
        page: result.page,
        totalCount: result.totalCount,
        hasMore: result.hasMore,
      },
    });
  } catch (e: unknown) {
    const status = (e as { status?: number })?.status;
    if (status === 403 || status === 429) {
      return res.json({ data: [], rateLimited: true, meta: { page: 1, totalCount: 0, hasMore: false } });
    }
    next(e);
  }
});

// Active Quests tied to real, auditable DB state
app.get("/quests", requireAuth, async (req, res, next) => {
  try {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const [totalContribs, mergedPrs, reviews, approvedClaims] = await Promise.all([
      prisma.contribution.count({ where: { userId: u.id } }),
      prisma.contribution.count({ where: { userId: u.id, type: "PULL_REQUEST", status: "MERGED" } }),
      prisma.contribution.count({ where: { userId: u.id, type: "REVIEW" } }),
      prisma.bountyClaim.count({ where: { claimantId: u.id, status: "APPROVED" } }),
    ]);

    // Ensure one-time auditable bonus credit when 3+ merged PRs reached
    if (mergedPrs >= 3) {
      const created = await prisma.questCompletion.createMany({
        data: [{ userId: u.id, questId: "q-merger", pointsAwarded: 30 }],
        skipDuplicates: true,
      });
      if (created.count > 0) {
        await recomputeUserScore(u.id);
      }
    }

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
        progress: Math.min(2, ((u.skills?.length || 0) >= 2 ? 1 : 0) + (u.headline ? 1 : 0)),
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
        rewardLabel: "+30 League Pts (Audited)",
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
        title: "Complete an Approved Bounty",
        description: "Have a PR claim approved by a bounty sponsor on the Bounties board.",
        category: "Bounties",
        progress: Math.min(1, approvedClaims),
        target: 1,
        rewardLabel: "Verified Bounty Solver",
        completed: approvedClaims >= 1,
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
        profileViews: hasProAnalytics(u.plan, u.isAdmin) ? u.profileViews : null,
        topRepos,
        heatmap,
        trend,
      },
    });
  } catch (e) {
    next(e);
  }
});

app.get("/me/contributions", requireAuth, validate(querySchema), asyncHandler(async (req, res) => {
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
}));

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
    const username = paramStr(req.params.username);
    const u = await prisma.user.findUnique({
      where: { username },
      include: { community: true },
    });
    if (!u || u.isBlocked || (u.visibility === "private" && u.id !== viewerId)) {
      throw new ApiError(404, "NOT_FOUND", "User not found");
    }

    // Deduplicated, bot-resistant profile view counting via 1h signed cookie
    const ua = req.headers["user-agent"];
    let viewedList: string[] = [];
    try {
      const rawCookie = req.signedCookies?.viewed_profiles;
      if (typeof rawCookie === "string") {
        const parsed = JSON.parse(rawCookie);
        if (Array.isArray(parsed)) viewedList = parsed.filter((x) => typeof x === "string");
      }
    } catch {
      viewedList = [];
    }

    if (viewerId !== u.id && !isBotUserAgent(ua) && !viewedList.includes(u.username)) {
      await prisma.user.update({
        where: { id: u.id },
        data: { profileViews: { increment: 1 } },
      });
      u.profileViews += 1;
      const updatedViewed = [...viewedList.slice(-19), u.username];
      res.cookie("viewed_profiles", JSON.stringify(updatedViewed), {
        httpOnly: true,
        secure: isSecureCookie(req),
        sameSite: "lax",
        signed: true,
        maxAge: 60 * 60_000,
      });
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

app.get("/users/:id", asyncHandler(async (req, res) => {
  const viewerId = req.signedCookies?.session ? String(req.signedCookies.session) : undefined;
  const u = await prisma.user.findUnique({
    where: { id: paramStr(req.params.id) },
    include: { community: true },
  });
  if (!u || u.isBlocked || (u.visibility === "private" && u.id !== viewerId)) {
    throw new ApiError(404, "NOT_FOUND", "User not found");
  }
  const rank = (await prisma.user.count({ where: { score: { gt: u.score }, isBlocked: false } })) + 1;
  res.json({ data: publicUser({ ...u, rank }) });
}));

app.get("/users/:id/contributions", validate(querySchema), asyncHandler(async (req, res) => {
  const viewerId = req.signedCookies?.session ? String(req.signedCookies.session) : undefined;
  const targetId = paramStr(req.params.id);
  const targetUser = await prisma.user.findUnique({ where: { id: targetId } });
  if (!targetUser || targetUser.isBlocked || (targetUser.visibility === "private" && targetUser.id !== viewerId)) {
    throw new ApiError(404, "NOT_FOUND", "User not found");
  }
  const { page: pn, pageSize } = page(req.query);
  const where = { userId: targetId };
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
}));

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
          .union([httpsUrlSchema, z.literal("")])
          .optional()
          .transform((v) => (v === "" ? null : v)),
        avatarUrl: httpsUrlSchema.optional(),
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

// Talent Pool Discovery (enforces Pro priority & case-insensitive skill matching)
app.get("/talent", async (req, res, next) => {
  try {
    const search = String(req.query.search || "").trim();
    const skill = String(req.query.skill || "").trim().toLowerCase();
    const openOnly = req.query.openToWork === "true";
    const minScore = Number(req.query.minScore || 0) || 0;

    const users = await prisma.user.findMany({
      where: {
        isBlocked: false,
        visibility: "public",
        ...(openOnly ? { openToWork: true } : {}),
        ...(minScore > 0 ? { score: { gte: minScore } } : {}),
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
      take: 120,
    });

    const filtered = skill
      ? users.filter((u) => u.skills.some((s) => s.toLowerCase() === skill))
      : users;

    // Prioritize Pro / Recruiter profiles in Talent Pool ordering
    const prioritized = [...filtered].sort((a, b) => {
      if (a.openToWork !== b.openToWork) return a.openToWork ? -1 : 1;
      const aPro = hasProAnalytics(a.plan, a.isAdmin) ? 1 : 0;
      const bPro = hasProAnalytics(b.plan, b.isAdmin) ? 1 : 0;
      if (aPro !== bPro) return bPro - aPro;
      return b.score - a.score;
    });

    res.json({
      data: prioritized.slice(0, 60).map((u, i) => ({
        ...publicUser({ ...u, rank: i + 1 }),
        totalContributions: u._count.contributions,
      })),
    });
  } catch (e) {
    next(e);
  }
});

// Recruiter outreach: requires Recruiter/Admin plan + recipient openToWork consent + persistent rate limit
app.post("/talent/:username/contact", requireAuth, outreachLimit, async (req, res, next) => {
  try {
    if (req.user!.plan !== "recruiter" && !req.user!.isAdmin) {
      throw new ApiError(
        403,
        "RECRUITER_PLAN_REQUIRED",
        "An active Recruiter plan is required to send direct developer outreach.",
      );
    }
    const recipient = await prisma.user.findUnique({
      where: { username: paramStr(req.params.username) },
    });
    if (!recipient || recipient.isBlocked || recipient.visibility === "private") {
      throw new ApiError(404, "NOT_FOUND", "Developer not found");
    }
    if (!recipient.openToWork) {
      throw new ApiError(
        403,
        "NOT_OPEN_TO_WORK",
        "This developer has not opted in to recruiter outreach.",
      );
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

// Sponsored Bounties Marketplace (manual/off-platform settlement)
app.get("/bounties", async (req, res, next) => {
  try {
    const status =
      typeof req.query.status === "string" && req.query.status !== "ALL"
        ? req.query.status
        : undefined;
    const difficulty =
      typeof req.query.difficulty === "string" && req.query.difficulty !== "ALL"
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

app.post("/bounties", requireAuth, bountyCreateLimit, async (req, res, next) => {
  try {
    const body = z
      .object({
        repoFullName: z.string().min(3).max(120).refine(isValidRepoFullName, "Use owner/repo format"),
        issueUrl: httpsUrlSchema,
        title: z.string().min(4).max(160),
        description: z.string().min(10).max(1500),
        rewardAmount: z.coerce.number().int().min(5).max(50000),
        currency: z.enum(["USD", "INR"]).default("USD"),
        difficulty: z.enum(["Easy", "Medium", "Hard"]).default("Medium"),
        tags: z.array(z.string().min(1).max(30)).max(6).default([]),
        featured: z.boolean().default(false),
      })
      .parse(req.body);

    const parsedIssue = parseGitHubIssueUrl(body.issueUrl);
    if (!parsedIssue) {
      throw new ApiError(
        400,
        "INVALID_ISSUE_URL",
        "Issue URL must be a valid https://github.com/owner/repo/issues/<number> URL",
      );
    }
    if (parsedIssue.repoFullName.toLowerCase() !== body.repoFullName.trim().toLowerCase()) {
      throw new ApiError(
        400,
        "REPO_MISMATCH",
        "Issue URL repository does not match Repository (owner/repo)",
      );
    }
    if (body.featured && !req.user!.isAdmin) {
      throw new ApiError(403, "FORBIDDEN", "Only administrators can feature bounties");
    }

    const created = await prisma.bounty.create({
      data: {
        creatorId: req.user!.id,
        repoFullName: parsedIssue.repoFullName,
        issueUrl: parsedIssue.normalizedUrl,
        title: body.title.trim(),
        description: body.description.trim(),
        rewardAmount: body.rewardAmount,
        currency: body.currency,
        difficulty: body.difficulty,
        tags: body.tags,
        featured: req.user!.isAdmin ? body.featured : false,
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

app.post("/bounties/:id/claim", requireAuth, bountyClaimLimit, async (req, res, next) => {
  try {
    const bounty = await prisma.bounty.findUnique({ where: { id: paramStr(req.params.id) } });
    if (!bounty) throw new ApiError(404, "NOT_FOUND", "Bounty not found");
    if (bounty.status !== "OPEN" && bounty.status !== "IN_REVIEW") {
      throw new ApiError(400, "BOUNTY_CLOSED", "This bounty is no longer open for claims");
    }
    if (bounty.creatorId === req.user!.id) {
      throw new ApiError(400, "SELF_CLAIM_NOT_ALLOWED", "You cannot claim your own bounty");
    }

    const body = z
      .object({
        prUrl: httpsUrlSchema,
        note: z.string().max(600).optional(),
      })
      .parse(req.body);

    const parsedPr = parseGitHubPrUrl(body.prUrl);
    if (!parsedPr) {
      throw new ApiError(
        400,
        "INVALID_PR_URL",
        "PR URL must be a valid https://github.com/owner/repo/pull/<number> URL",
      );
    }
    if (parsedPr.repoFullName.toLowerCase() !== bounty.repoFullName.toLowerCase()) {
      throw new ApiError(
        400,
        "REPO_MISMATCH",
        `Pull Request must belong to ${bounty.repoFullName}`,
      );
    }

    const existing = await prisma.bountyClaim.findUnique({
      where: {
        bountyId_claimantId: {
          bountyId: bounty.id,
          claimantId: req.user!.id,
        },
      },
    });
    if (existing) {
      throw new ApiError(409, "DUPLICATE_CLAIM", "You have already submitted a claim for this bounty");
    }

    const claim = await prisma.$transaction(async (tx) => {
      const bountyLock = await tx.bounty.updateMany({
        where: { id: bounty.id, status: { in: ["OPEN", "IN_REVIEW"] } },
        data: { status: "IN_REVIEW" },
      });
      if (bountyLock.count !== 1) {
        throw new ApiError(409, "BOUNTY_CLOSED", "This bounty is no longer open for claims");
      }
      return tx.bountyClaim.create({
        data: {
          bountyId: bounty.id,
          claimantId: req.user!.id,
          prUrl: parsedPr.normalizedUrl,
          note: body.note?.trim() || null,
        },
        include: {
          claimant: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
        },
      });
    });

    await prisma.notification.create({
      data: {
        userId: bounty.creatorId,
        type: "BOUNTY_CLAIM",
        message: `@${req.user!.username} submitted a PR claim for bounty "${bounty.title}". Review it on the Bounties page!`,
      },
    });

    res.status(201).json({ data: claim });
  } catch (e: unknown) {
    if ((e as { code?: string })?.code === "P2002") {
      return next(new ApiError(409, "DUPLICATE_CLAIM", "You have already submitted a claim for this bounty"));
    }
    next(e);
  }
});

app.patch("/bounties/claims/:claimId", requireAuth, asyncHandler(async (req, res) => {
  const claimId = paramStr(req.params.claimId);
  const body = z.object({ status: z.enum(["APPROVED", "REJECTED"]) }).parse(req.body);

  const claim = await prisma.bountyClaim.findUnique({
    where: { id: claimId },
    include: { bounty: true },
  });
  if (!claim) throw new ApiError(404, "NOT_FOUND", "Claim not found");
  if (claim.bounty.creatorId !== req.user!.id && !req.user!.isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Only the bounty sponsor or admin can review this claim");
  }
  if (claim.bounty.status === "PAID" || claim.bounty.status === "CLOSED") {
    throw new ApiError(409, "BOUNTY_FINALIZED", "This bounty has already been settled or closed");
  }
  if (claim.status !== "PENDING") {
    throw new ApiError(409, "CLAIM_ALREADY_REVIEWED", "This claim has already been reviewed");
  }

  const updated = await prisma.$transaction(async (tx) => {
    // Acquire parent Bounty row lock before child BountyClaim to prevent deadlocks and races
    if (body.status === "APPROVED") {
      const bountyLock = await tx.bounty.updateMany({
        where: { id: claim.bountyId, status: { in: ["OPEN", "IN_REVIEW"] } },
        data: { status: "PAID" },
      });
      if (bountyLock.count !== 1) {
        throw new ApiError(409, "BOUNTY_FINALIZED", "This bounty has already been settled or closed");
      }

      const claimLock = await tx.bountyClaim.updateMany({
        where: { id: claim.id, status: "PENDING" },
        data: { status: "APPROVED" },
      });
      if (claimLock.count !== 1) {
        throw new ApiError(409, "CLAIM_ALREADY_REVIEWED", "This claim has already been reviewed");
      }

      await tx.bountyClaim.updateMany({
        where: {
          bountyId: claim.bountyId,
          id: { not: claim.id },
          status: "PENDING",
        },
        data: { status: "REJECTED" },
      });
    } else {
      const bountyLock = await tx.bounty.updateMany({
        where: { id: claim.bountyId, status: { in: ["OPEN", "IN_REVIEW"] } },
        data: { updatedAt: new Date() },
      });
      if (bountyLock.count !== 1) {
        throw new ApiError(409, "BOUNTY_FINALIZED", "This bounty has already been settled or closed");
      }

      const claimLock = await tx.bountyClaim.updateMany({
        where: { id: claim.id, status: "PENDING" },
        data: { status: "REJECTED" },
      });
      if (claimLock.count !== 1) {
        throw new ApiError(409, "CLAIM_ALREADY_REVIEWED", "This claim has already been reviewed");
      }

      const remainingPending = await tx.bountyClaim.count({
        where: { bountyId: claim.bountyId, status: "PENDING" },
      });
      await tx.bounty.update({
        where: { id: claim.bountyId },
        data: { status: remainingPending > 0 ? "IN_REVIEW" : "OPEN" },
      });
    }

    const reviewed = await tx.bountyClaim.findUniqueOrThrow({
      where: { id: claim.id },
    });

    await tx.notification.create({
      data: {
        userId: claim.claimantId,
        type: "BOUNTY_REVIEW",
        message:
          body.status === "APPROVED"
            ? `Your PR claim for "${claim.bounty.title}" (${claim.bounty.currency} ${claim.bounty.rewardAmount}) was approved for manual off-platform payout!`
            : `Your PR claim for "${claim.bounty.title}" was declined.`,
      },
    });

    return reviewed;
  });

  res.json({ data: updated });
}));

// Monetization Plan Requests (authenticated + rate-limited; manual activation only)
app.post("/monetization/request", requireAuth, monetizationLimit, async (req, res, next) => {
  try {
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
        userId: req.user!.id,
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
          message: `New manual ${body.plan.toUpperCase()} request from @${req.user!.username} (${body.email})${body.orgName ? ` — ${body.orgName}` : ""}.`,
        })),
      });
    }

    res.status(201).json({ data: created });
  } catch (e) {
    next(e);
  }
});

app.get("/communities", validate(querySchema), asyncHandler(async (req, res) => {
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
}));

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

app.post("/communities/my/messages", requireAuth, messageLimit, async (req, res, next) => {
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

// Community message reactions: requires membership in same community & unique per user
app.post("/communities/messages/:id/react", requireAuth, async (req, res, next) => {
  try {
    const messageId = paramStr(req.params.id);
    const msg = await prisma.communityMessage.findUnique({ where: { id: messageId } });
    if (!msg) throw new ApiError(404, "NOT_FOUND", "Message not found");
    if (!req.user!.communityId || req.user!.communityId !== msg.communityId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only members of this community can react to its messages",
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.communityMessageReaction.findUnique({
        where: {
          messageId_userId: { messageId, userId: req.user!.id },
        },
      });
      if (existing) {
        await tx.communityMessageReaction.delete({ where: { id: existing.id } });
      } else {
        await tx.communityMessageReaction.create({
          data: { messageId, userId: req.user!.id },
        });
      }
      const exactCount = await tx.communityMessageReaction.count({ where: { messageId } });
      return tx.communityMessage.update({
        where: { id: messageId },
        data: { reactions: exactCount },
      });
    });

    res.json({ data: updated });
  } catch (e) {
    next(e);
  }
});

app.get("/communities/:id", async (req, res, next) => {
  try {
    const c = await prisma.community.findUnique({ where: { id: paramStr(req.params.id) } });
    if (!c) throw new ApiError(404, "NOT_FOUND", "Community not found");
    res.json({ data: c });
  } catch (e) {
    next(e);
  }
});

app.get("/communities/:id/members", async (req, res, next) => {
  try {
    const members = await prisma.user.findMany({
      where: { communityId: paramStr(req.params.id), isBlocked: false, visibility: "public" },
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
      data: await prisma.community.update({ where: { id: paramStr(req.params.id) }, data: req.body }),
    });
  } catch (e) {
    next(e);
  }
});

app.delete("/communities/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    await prisma.community.delete({ where: { id: paramStr(req.params.id) } });
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

app.get("/notifications", requireAuth, validate(querySchema), asyncHandler(async (req, res) => {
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
}));

app.patch("/notifications/:id/read", requireAuth, async (req, res, next) => {
  try {
    const n = await prisma.notification.updateMany({
      where: { id: paramStr(req.params.id), userId: req.user!.id },
      data: { isRead: true },
    });
    if (!n.count) throw new ApiError(404, "NOT_FOUND", "Notification not found");
    res.json({ data: { isRead: true } });
  } catch (e) {
    next(e);
  }
});

app.patch("/notifications/read-all", requireAuth, asyncHandler(async (req, res) => {
  await prisma.notification.updateMany({
    where: { userId: req.user!.id },
    data: { isRead: true },
  });
  res.status(204).end();
}));

app.get("/stats", asyncHandler(async (_req, res) => {
  const [users, contributions, communities, openBounties] = await Promise.all([
    prisma.user.count({ where: { isBlocked: false } }),
    prisma.contribution.count(),
    prisma.community.count(),
    prisma.bounty.count({ where: { status: "OPEN" } }),
  ]);
  res.json({ data: { users, contributions, communities, openBounties } });
}));

app.get("/admin/stats", requireAuth, requireAdmin, asyncHandler(async (_q, res) => {
  const [users, contributions, communities, failed, openBounties, planRequests] = await Promise.all([
    prisma.user.count(),
    prisma.contribution.count(),
    prisma.community.count(),
    prisma.syncLog.count({ where: { status: "FAILED" } }),
    prisma.bounty.count({ where: { status: "OPEN" } }),
    prisma.planRequest.count({ where: { status: "PENDING" } }),
  ]);
  res.json({ data: { users, contributions, communities, openBounties, planRequests, sync: { failed } } });
}));

app.get("/admin/users", requireAuth, requireAdmin, validate(querySchema), asyncHandler(async (req, res) => {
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
}));

app.patch("/admin/users/:id/plan", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const body = z.object({ plan: z.enum(["free", "pro", "recruiter"]) }).parse(req.body);
    const updated = await prisma.user.update({
      where: { id: paramStr(req.params.id) },
      data: { plan: body.plan },
      include: { community: true },
    });
    res.json({ data: publicUser(updated) });
  } catch (e) {
    next(e);
  }
});

app.get("/admin/plan-requests", requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
  const list = await prisma.planRequest.findMany({
    include: { user: { select: { username: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json({ data: list });
}));

app.patch("/admin/plan-requests/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const body = z.object({ status: z.enum(["APPROVED", "DISMISSED"]) }).parse(req.body);
    const reqRecord = await prisma.planRequest.update({
      where: { id: paramStr(req.params.id) },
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
  app.patch(path, requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const updated = await prisma.user.update({
      where: { id: paramStr(req.params.id) },
      data: { isBlocked },
      include: { community: true },
    });
    res.json({ data: publicUser(updated) });
  }));
}

app.get("/admin/scoring-rules", requireAuth, requireAdmin, asyncHandler(async (_q, res) =>
  res.json({ data: await prisma.scoringRule.findMany() }),
));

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
          create: {
            contributionType: r.contributionType,
            status: r.status,
            points: r.points,
          },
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

// ---------------------------------------------------------------------------
// Campus Edition — Phase 1: Foundation (Colleges, Leagues, Tenant Roles)
// ---------------------------------------------------------------------------
const emailDomainListSchema = z
  .array(z.string().min(3).max(120))
  .max(20)
  .transform((domains, ctx) => {
    const normalized: string[] = [];
    for (const raw of domains) {
      const d = normalizeEmailDomain(raw);
      if (!d) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid email domain: ${raw}`,
        });
        return z.NEVER;
      }
      if (!normalized.includes(d)) normalized.push(d);
    }
    return normalized;
  });

const collegeCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().refine(isValidSlug, "Slug must be lowercase letters, numbers, and hyphens").transform(normalizeSlug),
  city: z.string().trim().max(80).optional(),
  website: z.union([httpsUrlSchema, z.literal("")]).optional().transform((v) => (v === "" ? null : v)),
  contactName: z.string().trim().max(100).optional(),
  contactEmail: z.union([z.string().email(), z.literal("")]).optional().transform((v) => (v === "" ? null : v)),
  allowedEmailDomains: emailDomainListSchema.optional().default([]),
});

const collegeUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  city: z.string().trim().max(80).nullable().optional(),
  website: z.union([httpsUrlSchema, z.literal(""), z.null()]).optional().transform((v) => (v === "" ? null : v)),
  contactName: z.string().trim().max(100).nullable().optional(),
  contactEmail: z.union([z.string().email(), z.literal(""), z.null()]).optional().transform((v) => (v === "" ? null : v)),
  allowedEmailDomains: emailDomainListSchema.optional(),
  isActive: z.boolean().optional(),
});

const campusLeagueCreateSchema = z.object({
  name: z.string().trim().min(2).max(140),
  slug: z.string().trim().refine(isValidSlug, "Slug must be lowercase letters, numbers, and hyphens").transform(normalizeSlug),
  description: z.string().trim().max(600).optional(),
  packageName: z.string().trim().min(2).max(80).optional().default("Campus League Starter"),
  priceInr: z.coerce.number().int().min(0).max(10_000_000).optional().default(10000),
  maxStudents: z.coerce.number().int().min(1).max(5000).optional().default(100),
  startAt: z.coerce.date(),
  endAt: z.coerce.date().optional(),
  status: z.enum(["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"]).optional().default("DRAFT"),
  paymentStatus: z.enum(["PENDING", "CONFIRMED", "WAIVED", "REFUNDED"]).optional().default("PENDING"),
  paymentNote: z.string().trim().max(400).optional(),
});

const campusLeagueUpdateSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(600).nullable().optional(),
  packageName: z.string().trim().min(2).max(80).optional(),
  priceInr: z.coerce.number().int().min(0).max(10_000_000).optional(),
  maxStudents: z.coerce.number().int().min(1).max(5000).optional(),
  startAt: z.coerce.date().optional(),
  endAt: z.coerce.date().optional(),
  status: z.enum(["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"]).optional(),
  paymentStatus: z.enum(["PENDING", "CONFIRMED", "WAIVED", "REFUNDED"]).optional(),
  paymentNote: z.string().trim().max(400).nullable().optional(),
});

app.post("/admin/campus/colleges", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const body = collegeCreateSchema.parse(req.body);
  try {
    const college = await prisma.college.create({
      data: {
        name: body.name,
        slug: body.slug,
        city: body.city || null,
        website: body.website ?? null,
        contactName: body.contactName || null,
        contactEmail: body.contactEmail ?? null,
        allowedEmailDomains: body.allowedEmailDomains,
        createdById: req.user!.id,
      },
    });
    res.status(201).json({ data: college });
  } catch (e: unknown) {
    if ((e as { code?: string })?.code === "P2002") {
      throw new ApiError(409, "DUPLICATE_SLUG", "A college with this slug already exists");
    }
    throw e;
  }
}));

app.get("/admin/campus/colleges", requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
  const colleges = await prisma.college.findMany({
    include: {
      _count: { select: { leagues: true, roles: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ data: colleges });
}));

app.patch("/admin/campus/colleges/:collegeId", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const collegeId = paramStr(req.params.collegeId);
  const body = collegeUpdateSchema.parse(req.body);
  const existing = await prisma.college.findUnique({ where: { id: collegeId } });
  if (!existing) throw new ApiError(404, "NOT_FOUND", "College not found");
  const updated = await prisma.college.update({
    where: { id: collegeId },
    data: body,
  });
  res.json({ data: updated });
}));

app.post("/admin/campus/colleges/:collegeId/leagues", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const collegeId = paramStr(req.params.collegeId);
  const college = await prisma.college.findUnique({ where: { id: collegeId } });
  if (!college) throw new ApiError(404, "NOT_FOUND", "College not found");

  const body = campusLeagueCreateSchema.parse(req.body);
  const endAt = body.endAt ?? new Date(body.startAt.getTime() + 30 * 86400_000);
  if (endAt <= body.startAt) {
    throw new ApiError(400, "INVALID_DATE_RANGE", "League endAt must be after startAt");
  }

  try {
    const league = await prisma.campusLeague.create({
      data: {
        collegeId,
        name: body.name,
        slug: body.slug,
        description: body.description || null,
        packageName: body.packageName,
        priceInr: body.priceInr,
        maxStudents: body.maxStudents,
        startAt: body.startAt,
        endAt,
        status: body.status,
        paymentStatus: body.paymentStatus,
        paymentConfirmedAt: body.paymentStatus === "CONFIRMED" ? new Date() : null,
        paymentNote: body.paymentNote || null,
        createdById: req.user!.id,
      },
    });
    res.status(201).json({ data: league });
  } catch (e: unknown) {
    if ((e as { code?: string })?.code === "P2002") {
      throw new ApiError(409, "DUPLICATE_SLUG", "A campus league with this slug already exists");
    }
    throw e;
  }
}));

app.get("/admin/campus/leagues", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const collegeId = typeof req.query.collegeId === "string" ? req.query.collegeId : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const leagues = await prisma.campusLeague.findMany({
    where: {
      ...(collegeId ? { collegeId } : {}),
      ...(status && ["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"].includes(status)
        ? { status: status as "DRAFT" | "ACTIVE" | "COMPLETED" | "ARCHIVED" }
        : {}),
    },
    include: {
      college: { select: { id: true, name: true, slug: true } },
      _count: { select: { enrollments: true, invites: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ data: leagues });
}));

app.patch("/admin/campus/leagues/:leagueId", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const leagueId = paramStr(req.params.leagueId);
  const body = campusLeagueUpdateSchema.parse(req.body);
  const existing = await prisma.campusLeague.findUnique({ where: { id: leagueId } });
  if (!existing) throw new ApiError(404, "NOT_FOUND", "Campus league not found");

  const nextStart = body.startAt ?? existing.startAt;
  const nextEnd = body.endAt ?? existing.endAt;
  if (nextEnd <= nextStart) {
    throw new ApiError(400, "INVALID_DATE_RANGE", "League endAt must be after startAt");
  }

  const paymentConfirmedAt =
    body.paymentStatus === "CONFIRMED"
      ? existing.paymentConfirmedAt ?? new Date()
      : body.paymentStatus && body.paymentStatus !== "CONFIRMED"
        ? null
        : existing.paymentConfirmedAt;

  const updated = await prisma.campusLeague.update({
    where: { id: leagueId },
    data: {
      ...body,
      paymentConfirmedAt,
    },
  });
  res.json({ data: updated });
}));

app.post("/admin/campus/colleges/:collegeId/roles", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const collegeId = paramStr(req.params.collegeId);
  const college = await prisma.college.findUnique({ where: { id: collegeId } });
  if (!college) throw new ApiError(404, "NOT_FOUND", "College not found");

  const body = z
    .object({
      userId: z.string().min(1).optional(),
      username: z.string().trim().min(1).max(80).optional(),
      role: z.enum(["FACULTY", "COLLEGE_ADMIN"]),
    })
    .refine((v) => Boolean(v.userId || v.username), "Provide either userId or username")
    .parse(req.body);

  const targetUser = body.userId
    ? await prisma.user.findUnique({ where: { id: body.userId } })
    : await prisma.user.findUnique({ where: { username: body.username! } });

  if (!targetUser) throw new ApiError(404, "NOT_FOUND", "Target user not found");

  const role = await prisma.campusRole.upsert({
    where: { collegeId_userId: { collegeId, userId: targetUser.id } },
    update: { role: body.role, assignedById: req.user!.id },
    create: {
      collegeId,
      userId: targetUser.id,
      role: body.role,
      assignedById: req.user!.id,
    },
    include: {
      user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
    },
  });
  res.status(201).json({ data: role });
}));

app.get("/admin/campus/colleges/:collegeId/roles", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const collegeId = paramStr(req.params.collegeId);
  const roles = await prisma.campusRole.findMany({
    where: { collegeId },
    include: {
      user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ data: roles });
}));

app.delete("/admin/campus/colleges/:collegeId/roles/:roleId", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const collegeId = paramStr(req.params.collegeId);
  const roleId = paramStr(req.params.roleId);
  const deleted = await prisma.campusRole.deleteMany({
    where: { id: roleId, collegeId },
  });
  if (!deleted.count) throw new ApiError(404, "NOT_FOUND", "Campus role assignment not found");
  res.status(204).end();
}));

// Tenant-scoped Campus Endpoints (FACULTY / COLLEGE_ADMIN / GLOBAL_ADMIN)
app.get("/campus/my-colleges", requireAuth, asyncHandler(async (req, res) => {
  if (req.user!.isAdmin) {
    const colleges = await prisma.college.findMany({
      include: { _count: { select: { leagues: true, roles: true } } },
      orderBy: { createdAt: "desc" },
    });
    return res.json({
      data: colleges.map((c) => ({ ...c, myRole: "GLOBAL_ADMIN" as const })),
    });
  }
  const assignments = await prisma.campusRole.findMany({
    where: { userId: req.user!.id },
    include: {
      college: { include: { _count: { select: { leagues: true, roles: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({
    data: assignments.map((a) => ({ ...a.college, myRole: a.role })),
  });
}));

app.get(
  "/campus/colleges/:collegeId",
  requireAuth,
  requireCollegeRole(["FACULTY", "COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const college = await prisma.college.findUnique({
      where: { id: paramStr(req.params.collegeId) },
      include: { _count: { select: { leagues: true, roles: true } } },
    });
    if (!college) throw new ApiError(404, "NOT_FOUND", "College not found");
    res.json({ data: { ...college, myRole: req.campusRole } });
  }),
);

app.get(
  "/campus/colleges/:collegeId/leagues",
  requireAuth,
  requireCollegeRole(["FACULTY", "COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const leagues = await prisma.campusLeague.findMany({
      where: { collegeId: paramStr(req.params.collegeId) },
      include: { _count: { select: { enrollments: true, invites: true } } },
      orderBy: { startAt: "desc" },
    });
    res.json({ data: leagues });
  }),
);

app.get(
  "/campus/leagues/:leagueId",
  requireAuth,
  requireLeagueRole(["FACULTY", "COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const league = await prisma.campusLeague.findUnique({
      where: { id: paramStr(req.params.leagueId) },
      include: {
        college: { select: { id: true, name: true, slug: true, allowedEmailDomains: true } },
        _count: { select: { enrollments: true, invites: true } },
      },
    });
    if (!league) throw new ApiError(404, "NOT_FOUND", "Campus league not found");
    res.json({ data: { ...league, myRole: req.campusRole } });
  }),
);

// ---------------------------------------------------------------------------
// Campus Edition — Phase 2: Invitations & Consent Enrollment
// ---------------------------------------------------------------------------
const inviteCreateSchema = z.object({
  label: z.string().trim().max(100).optional(),
  maxUses: z.coerce.number().int().min(1).max(5000).nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
});

const inviteJoinSchema = z.object({
  rollNumber: z.string().trim().max(40).optional(),
  department: z.string().trim().max(80).optional(),
  consentShareWithFaculty: z.literal(true, {
    errorMap: () => ({
      message: "Explicit consent to share your league activity with faculty is required.",
    }),
  }),
});

function evaluateInviteStatus(
  invite: { isActive: boolean; expiresAt: Date | null; usesCount: number; maxUses: number | null },
  league: { status: string; maxStudents: number },
  college: { isActive: boolean },
  seatsUsed: number,
): { valid: boolean; reason: string | null } {
  if (!college.isActive) return { valid: false, reason: "COLLEGE_INACTIVE" };
  if (league.status !== "ACTIVE") return { valid: false, reason: "LEAGUE_INACTIVE" };
  if (!invite.isActive) return { valid: false, reason: "INVITE_REVOKED" };
  if (invite.expiresAt && invite.expiresAt.getTime() <= Date.now()) {
    return { valid: false, reason: "INVITE_EXPIRED" };
  }
  if (invite.maxUses !== null && invite.usesCount >= invite.maxUses) {
    return { valid: false, reason: "INVITE_MAX_USES_REACHED" };
  }
  if (seatsUsed >= league.maxStudents) {
    return { valid: false, reason: "LEAGUE_FULL" };
  }
  return { valid: true, reason: null };
}

function isEmailAllowedForDomains(email: string | null | undefined, allowedDomains: string[]): boolean {
  if (!allowedDomains.length) return true;
  if (!email) return false;
  const parts = email.trim().toLowerCase().split("@");
  if (parts.length !== 2 || !parts[1]) return false;
  return allowedDomains.map((d) => d.toLowerCase()).includes(parts[1]);
}

app.post(
  "/campus/leagues/:leagueId/invites",
  requireAuth,
  requireLeagueRole(["FACULTY", "COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const body = inviteCreateSchema.parse(req.body);
    if (body.expiresAt && body.expiresAt.getTime() <= Date.now()) {
      throw new ApiError(400, "INVALID_EXPIRY", "Expiration date must be in the future");
    }

    const code = crypto.randomBytes(12).toString("base64url");
    const invite = await prisma.leagueInvite.create({
      data: {
        leagueId: req.campusLeague!.id,
        code,
        label: body.label || null,
        maxUses: body.maxUses ?? null,
        expiresAt: body.expiresAt ?? null,
        createdById: req.user!.id,
      },
      include: {
        _count: { select: { enrollments: true } },
      },
    });
    res.status(201).json({ data: invite });
  }),
);

app.get(
  "/campus/leagues/:leagueId/invites",
  requireAuth,
  requireLeagueRole(["FACULTY", "COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const invites = await prisma.leagueInvite.findMany({
      where: { leagueId: req.campusLeague!.id },
      include: {
        createdBy: { select: { id: true, username: true, displayName: true } },
        _count: { select: { enrollments: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ data: invites });
  }),
);

app.patch(
  "/campus/leagues/:leagueId/invites/:inviteId/revoke",
  requireAuth,
  requireLeagueRole(["FACULTY", "COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const inviteId = paramStr(req.params.inviteId);
    const updated = await prisma.leagueInvite.updateMany({
      where: { id: inviteId, leagueId: req.campusLeague!.id },
      data: { isActive: false },
    });
    if (!updated.count) {
      throw new ApiError(404, "NOT_FOUND", "Invitation not found in this league");
    }
    const invite = await prisma.leagueInvite.findUniqueOrThrow({ where: { id: inviteId } });
    res.json({ data: invite });
  }),
);

// Public preview of an invitation (strictly non-PII metadata only)
app.get("/campus/invites/:code", invitePreviewLimit, asyncHandler(async (req, res) => {
  const code = paramStr(req.params.code).trim();
  const invite = await prisma.leagueInvite.findUnique({
    where: { code },
    include: {
      league: {
        include: {
          college: {
            select: {
              id: true,
              name: true,
              slug: true,
              city: true,
              allowedEmailDomains: true,
              isActive: true,
            },
          },
          _count: { select: { enrollments: true } },
        },
      },
    },
  });

  if (!invite) {
    throw new ApiError(404, "INVITE_NOT_FOUND", "This invitation link is invalid.");
  }

  const seatsUsed = invite.league._count.enrollments;
  const check = evaluateInviteStatus(invite, invite.league, invite.league.college, seatsUsed);

  let alreadyEnrolled = false;
  const viewerId = req.signedCookies?.session ? String(req.signedCookies.session) : null;
  if (viewerId) {
    const existing = await prisma.leagueEnrollment.findUnique({
      where: { leagueId_userId: { leagueId: invite.leagueId, userId: viewerId } },
      select: { id: true },
    });
    alreadyEnrolled = Boolean(existing);
  }

  res.json({
    data: {
      code: invite.code,
      label: invite.label,
      expiresAt: invite.expiresAt,
      maxUses: invite.maxUses,
      usesCount: invite.usesCount,
      valid: check.valid,
      reason: check.reason,
      alreadyEnrolled,
      league: {
        id: invite.league.id,
        name: invite.league.name,
        slug: invite.league.slug,
        description: invite.league.description,
        packageName: invite.league.packageName,
        startAt: invite.league.startAt,
        endAt: invite.league.endAt,
        status: invite.league.status,
        maxStudents: invite.league.maxStudents,
        seatsUsed,
      },
      college: {
        name: invite.league.college.name,
        slug: invite.league.college.slug,
        city: invite.league.college.city,
        allowedEmailDomains: invite.league.college.allowedEmailDomains,
      },
    },
  });
}));

// Authenticated student enrollment with atomic maxUses enforcement and explicit consent
app.post(
  "/campus/invites/:code/join",
  requireAuth,
  inviteJoinLimit,
  asyncHandler(async (req, res) => {
    const code = paramStr(req.params.code).trim();
    const body = inviteJoinSchema.parse(req.body);
    const now = new Date();

    try {
      const enrollment = await prisma.$transaction(async (tx) => {
        const invite = await tx.leagueInvite.findUnique({
          where: { code },
          include: {
            league: {
              include: {
                college: {
                  select: { id: true, name: true, isActive: true, allowedEmailDomains: true },
                },
              },
            },
          },
        });

        if (!invite) {
          throw new ApiError(404, "INVITE_NOT_FOUND", "This invitation link is invalid.");
        }
        if (!invite.league.college.isActive) {
          throw new ApiError(403, "COLLEGE_INACTIVE", "This college is currently inactive.");
        }
        if (invite.league.status !== "ACTIVE") {
          throw new ApiError(
            403,
            "LEAGUE_INACTIVE",
            "This campus league is not currently open for enrollment.",
          );
        }
        if (!invite.isActive) {
          throw new ApiError(400, "INVITE_REVOKED", "This invitation has been revoked.");
        }
        if (invite.expiresAt && invite.expiresAt.getTime() <= now.getTime()) {
          throw new ApiError(400, "INVITE_EXPIRED", "This invitation has expired.");
        }

        if (!isEmailAllowedForDomains(req.user!.email, invite.league.college.allowedEmailDomains)) {
          throw new ApiError(
            403,
            "INVALID_EMAIL_DOMAIN",
            `Enrollment requires a verified email ending in: ${invite.league.college.allowedEmailDomains.map((d) => `@${d}`).join(", ")}`,
          );
        }

        const existing = await tx.leagueEnrollment.findUnique({
          where: { leagueId_userId: { leagueId: invite.leagueId, userId: req.user!.id } },
        });
        if (existing) {
          throw new ApiError(
            409,
            "ALREADY_ENROLLED",
            "You are already enrolled in this campus league.",
          );
        }

        const enrolledCount = await tx.leagueEnrollment.count({
          where: { leagueId: invite.leagueId, isActive: true },
        });
        if (enrolledCount >= invite.league.maxStudents) {
          throw new ApiError(
            409,
            "LEAGUE_FULL",
            "This campus league has reached its maximum student capacity.",
          );
        }

        // Atomic conditional increment on usesCount prevents maxUses race conditions
        const lockWhere =
          invite.maxUses !== null
            ? { id: invite.id, isActive: true, usesCount: { lt: invite.maxUses } }
            : { id: invite.id, isActive: true };
        const inviteLock = await tx.leagueInvite.updateMany({
          where: lockWhere,
          data: { usesCount: { increment: 1 } },
        });
        if (inviteLock.count !== 1) {
          throw new ApiError(
            409,
            invite.maxUses !== null ? "INVITE_MAX_USES_REACHED" : "INVITE_REVOKED",
            invite.maxUses !== null
              ? "This invitation has reached its maximum number of uses."
              : "This invitation is no longer active.",
          );
        }

        return tx.leagueEnrollment.create({
          data: {
            leagueId: invite.leagueId,
            userId: req.user!.id,
            inviteId: invite.id,
            rollNumber: body.rollNumber || null,
            department: body.department || null,
            consentShareWithFaculty: true,
            consentAt: now,
          },
          select: {
            id: true,
            leagueId: true,
            consentShareWithFaculty: true,
            consentAt: true,
            enrolledAt: true,
            league: {
              select: {
                id: true,
                name: true,
                slug: true,
                startAt: true,
                endAt: true,
                college: { select: { name: true, slug: true } },
              },
            },
          },
        });
      });

      res.status(201).json({ data: enrollment });
    } catch (e: unknown) {
      if ((e as { code?: string })?.code === "P2002") {
        throw new ApiError(
          409,
          "ALREADY_ENROLLED",
          "You are already enrolled in this campus league.",
        );
      }
      throw e;
    }
  }),
);

// ---------------------------------------------------------------------------
// Campus Edition — Phase 3: Fair 30-Day Leaderboard & Weekly Participation
// ---------------------------------------------------------------------------
async function loadLeagueAnalyticsData(leagueId: string, filterWeekNumber: number | null = null) {
  const league = await prisma.campusLeague.findUnique({
    where: { id: leagueId },
    include: {
      college: { select: { id: true, name: true, slug: true, city: true } },
    },
  });
  if (!league) return null;

  const enrollments = await prisma.leagueEnrollment.findMany({
    where: { leagueId: league.id, isActive: true },
    select: {
      userId: true,
      enrolledAt: true,
      consentShareWithFaculty: true,
      user: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          isBlocked: true,
        },
      },
    },
  });

  const userIds = enrollments.map((e) => e.userId);
  const [contributions, rules] = await Promise.all([
    userIds.length
      ? prisma.contribution.findMany({
          where: {
            userId: { in: userIds },
            createdAt: {
              gte: league.startAt,
              lte: league.endAt,
            },
          },
          select: {
            githubNodeId: true,
            userId: true,
            type: true,
            status: true,
            createdAt: true,
            repository: { select: { ownerLogin: true } },
          },
        })
      : Promise.resolve([]),
    prisma.scoringRule.findMany({
      select: { contributionType: true, status: true, points: true },
    }),
  ]);

  const analytics = computeLeagueAnalytics({
    league,
    enrollments,
    contributions,
    rules,
    filterWeekNumber,
  });

  return { league, analytics };
}

async function authorizeLeagueViewer(req: express.Request, leagueId: string) {
  const league = await prisma.campusLeague.findUnique({ where: { id: leagueId } });
  if (!league) {
    if (req.user!.isAdmin) {
      throw new ApiError(404, "NOT_FOUND", "Campus league not found");
    }
    throw new ApiError(403, "FORBIDDEN", "Access to this campus league is denied");
  }
  if (req.user!.isAdmin) {
    return { league, viewerRole: "GLOBAL_ADMIN" as const };
  }
  const role = await prisma.campusRole.findUnique({
    where: { collegeId_userId: { collegeId: league.collegeId, userId: req.user!.id } },
  });
  if (role) {
    return { league, viewerRole: role.role };
  }
  const enrollment = await prisma.leagueEnrollment.findUnique({
    where: { leagueId_userId: { leagueId: league.id, userId: req.user!.id } },
    select: { id: true, isActive: true },
  });
  if (enrollment?.isActive) {
    return { league, viewerRole: "STUDENT" as const };
  }
  throw new ApiError(403, "FORBIDDEN", "Access to this campus league is denied");
}

app.get("/campus/my-enrollments", requireAuth, asyncHandler(async (req, res) => {
  const enrollments = await prisma.leagueEnrollment.findMany({
    where: { userId: req.user!.id, isActive: true },
    select: {
      id: true,
      enrolledAt: true,
      consentShareWithFaculty: true,
      league: {
        select: {
          id: true,
          name: true,
          slug: true,
          startAt: true,
          endAt: true,
          status: true,
          college: { select: { id: true, name: true, slug: true, city: true } },
        },
      },
    },
    orderBy: { enrolledAt: "desc" },
  });
  res.json({ data: enrollments });
}));

app.get(
  "/campus/leagues/:leagueId/leaderboard",
  requireAuth,
  asyncHandler(async (req, res) => {
    const leagueId = paramStr(req.params.leagueId);
    const { viewerRole } = await authorizeLeagueViewer(req, leagueId);

    const rawWeek = req.query.week;
    let weekFilter: number | null = null;
    if (typeof rawWeek === "string" && rawWeek !== "" && rawWeek !== "all") {
      const parsed = Number(rawWeek);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new ApiError(400, "INVALID_WEEK", "Week filter must be a positive integer");
      }
      weekFilter = parsed;
    }

    const loaded = await loadLeagueAnalyticsData(leagueId, weekFilter);
    if (!loaded) throw new ApiError(404, "NOT_FOUND", "Campus league not found");

    const { league, analytics } = loaded;
    if (weekFilter !== null && weekFilter > analytics.weeks.length) {
      throw new ApiError(400, "INVALID_WEEK", "Requested week exceeds league duration");
    }

    res.json({
      data: {
        league: {
          id: league.id,
          name: league.name,
          slug: league.slug,
          status: league.status,
          startAt: league.startAt,
          endAt: league.endAt,
          college: league.college,
        },
        viewerRole,
        selectedWeek: weekFilter,
        weeks: analytics.weeks,
        summary: analytics.summary,
        entries: analytics.entries.map((e) => ({
          rank: e.rank,
          userId: e.userId,
          username: e.username,
          displayName: e.displayName,
          avatarUrl: e.avatarUrl,
          leaguePoints: e.leaguePoints,
          eligibleContributions: e.eligibleContributions,
          mergedPrs: e.mergedPrs,
          openPrs: e.openPrs,
          issues: e.issues,
          reviews: e.reviews,
          participationStatus: e.participationStatus,
        })),
      },
    });
  }),
);

async function loadStudentLastSyncMap(userIds: string[]): Promise<Map<string, Date>> {
  const map = new Map<string, Date>();
  if (!userIds.length) return map;
  const logs = await prisma.syncLog.findMany({
    where: { userId: { in: userIds }, status: "SUCCESS" },
    select: { userId: true, finishedAt: true, startedAt: true },
    orderBy: { startedAt: "desc" },
  });
  for (const log of logs) {
    const dt = log.finishedAt ?? log.startedAt;
    if (!dt) continue;
    const prev = map.get(log.userId);
    if (!prev || dt.getTime() > prev.getTime()) {
      map.set(log.userId, dt);
    }
  }
  return map;
}

app.get(
  "/campus/leagues/:leagueId/participation",
  requireAuth,
  requireLeagueRole(["FACULTY", "COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const loaded = await loadLeagueAnalyticsData(req.campusLeague!.id);
    if (!loaded) throw new ApiError(404, "NOT_FOUND", "Campus league not found");
    const { league, analytics } = loaded;

    const lastSyncMap = await loadStudentLastSyncMap(analytics.entries.map((e) => e.userId));
    const snapshot = await prisma.campusLeagueSnapshot.findUnique({
      where: { leagueId: league.id },
      select: { id: true, finalizedAt: true },
    });

    const studentsWithSync = analytics.entries.map((e) => {
      const lastSynced = lastSyncMap.get(e.userId) ?? null;
      return {
        ...e,
        lastSyncedAt: lastSynced ? lastSynced.toISOString() : null,
        syncFreshness: classifySyncFreshness(lastSynced),
      };
    });

    res.json({
      data: {
        league: {
          id: league.id,
          name: league.name,
          slug: league.slug,
          status: league.status,
          startAt: league.startAt,
          endAt: league.endAt,
          college: league.college,
        },
        myRole: req.campusRole,
        isFinalized: Boolean(snapshot),
        finalizedAt: snapshot?.finalizedAt?.toISOString() ?? null,
        summary: analytics.summary,
        weeklyTrends: analytics.weeks,
        students: studentsWithSync,
      },
    });
  }),
);

// ---------------------------------------------------------------------------
// Campus Edition — Phase 4: Final Reports, CSV Export & Standings Freeze
// ---------------------------------------------------------------------------
async function buildLiveLeagueReport(leagueId: string): Promise<LeagueReportPayload | null> {
  const league = await prisma.campusLeague.findUnique({
    where: { id: leagueId },
    include: {
      college: { select: { id: true, name: true, slug: true, city: true } },
    },
  });
  if (!league) return null;

  // Report exports include only active, explicitly consenting students
  const enrollments = await prisma.leagueEnrollment.findMany({
    where: { leagueId: league.id, isActive: true, consentShareWithFaculty: true },
    select: {
      userId: true,
      enrolledAt: true,
      consentShareWithFaculty: true,
      user: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          isBlocked: true,
        },
      },
    },
  });

  const userIds = enrollments.map((e) => e.userId);
  const [contributions, rules, lastSyncMap] = await Promise.all([
    userIds.length
      ? prisma.contribution.findMany({
          where: {
            userId: { in: userIds },
            createdAt: { gte: league.startAt, lte: league.endAt },
          },
          select: {
            githubNodeId: true,
            userId: true,
            type: true,
            status: true,
            createdAt: true,
            repository: { select: { ownerLogin: true } },
          },
        })
      : Promise.resolve([]),
    prisma.scoringRule.findMany({
      select: { contributionType: true, status: true, points: true },
    }),
    loadStudentLastSyncMap(userIds),
  ]);

  const now = new Date();
  const analytics = computeLeagueAnalytics({ league, enrollments, contributions, rules, now });
  const standings = buildReportStandings(analytics.entries, lastSyncMap, now);
  const summary = buildReportSummary({
    standings,
    daysRemaining: analytics.summary.daysRemaining,
  });

  return {
    isFinalized: false,
    finalizedAt: null,
    finalizedBy: null,
    generatedAt: now.toISOString(),
    league: {
      id: league.id,
      name: league.name,
      slug: league.slug,
      status: league.status,
      packageName: league.packageName,
      startAt: league.startAt.toISOString(),
      endAt: league.endAt.toISOString(),
      college: {
        id: league.college.id,
        name: league.college.name,
        slug: league.college.slug,
        city: league.college.city ?? null,
      },
    },
    summary,
    weeklyTrends: analytics.weeks,
    standings,
    methodologyNote: SCORING_METHODOLOGY_NOTE,
  };
}

async function getLeagueReportOrSnapshot(leagueId: string): Promise<LeagueReportPayload | null> {
  const snapshot = await prisma.campusLeagueSnapshot.findUnique({
    where: { leagueId },
    include: {
      finalizedBy: { select: { id: true, username: true, displayName: true } },
      league: {
        include: {
          college: { select: { id: true, name: true, slug: true, city: true } },
        },
      },
    },
  });

  if (snapshot) {
    const rawSummary = snapshot.summaryJson as {
      summary: LeagueReportSummary;
      weeklyTrends: LeagueReportPayload["weeklyTrends"];
      methodologyNote?: string;
    };
    const standings = (snapshot.standingsJson as ReportStudentRow[]) || [];
    return {
      isFinalized: true,
      finalizedAt: snapshot.finalizedAt.toISOString(),
      finalizedBy: snapshot.finalizedBy,
      generatedAt: snapshot.finalizedAt.toISOString(),
      league: {
        id: snapshot.league.id,
        name: snapshot.league.name,
        slug: snapshot.league.slug,
        status: snapshot.league.status,
        packageName: snapshot.league.packageName,
        startAt: snapshot.league.startAt.toISOString(),
        endAt: snapshot.league.endAt.toISOString(),
        college: {
          id: snapshot.league.college.id,
          name: snapshot.league.college.name,
          slug: snapshot.league.college.slug,
          city: snapshot.league.college.city ?? null,
        },
      },
      summary: rawSummary.summary,
      weeklyTrends: rawSummary.weeklyTrends || [],
      standings,
      methodologyNote: rawSummary.methodologyNote || SCORING_METHODOLOGY_NOTE,
    };
  }

  return buildLiveLeagueReport(leagueId);
}

app.get(
  "/campus/leagues/:leagueId/report",
  requireAuth,
  requireLeagueRole(["FACULTY", "COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const report = await getLeagueReportOrSnapshot(req.campusLeague!.id);
    if (!report) throw new ApiError(404, "NOT_FOUND", "Campus league not found");
    res.setHeader("Cache-Control", "no-store");
    res.json({ data: report });
  }),
);

app.get(
  "/campus/leagues/:leagueId/report.csv",
  requireAuth,
  requireLeagueRole(["FACULTY", "COLLEGE_ADMIN"]),
  reportExportLimit,
  asyncHandler(async (req, res) => {
    const report = await getLeagueReportOrSnapshot(req.campusLeague!.id);
    if (!report) throw new ApiError(404, "NOT_FOUND", "Campus league not found");

    const csv = buildLeagueReportCsv(report);
    const filename = safeCsvFilename(report.league.slug);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.send(csv);
  }),
);

app.post(
  "/campus/leagues/:leagueId/finalize",
  requireAuth,
  requireLeagueRole(["COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const leagueId = req.campusLeague!.id;
    const body = z
      .object({
        confirmEarlyFinalize: z.boolean().optional().default(false),
      })
      .parse(req.body ?? {});

    try {
      const finalized = await prisma.$transaction(async (tx) => {
        const currentLeague = await tx.campusLeague.findUnique({ where: { id: leagueId } });
        if (!currentLeague) {
          throw new ApiError(404, "NOT_FOUND", "Campus league not found");
        }
        if (currentLeague.status === "ARCHIVED") {
          throw new ApiError(400, "LEAGUE_ARCHIVED", "Archived leagues cannot be finalized.");
        }

        const existing = await tx.campusLeagueSnapshot.findUnique({
          where: { leagueId },
          select: { id: true, finalizedAt: true },
        });
        if (existing) {
          throw new ApiError(
            409,
            "ALREADY_FINALIZED",
            "This campus league has already been finalized and its snapshot is locked.",
          );
        }

        if (Date.now() < currentLeague.endAt.getTime() && !body.confirmEarlyFinalize) {
          throw new ApiError(
            400,
            "EARLY_FINALIZE_CONFIRMATION_REQUIRED",
            "This league has not ended yet. Pass confirmEarlyFinalize: true to intentionally freeze standings early.",
          );
        }

        const liveReport = await buildLiveLeagueReport(leagueId);
        if (!liveReport) {
          throw new ApiError(404, "NOT_FOUND", "Campus league not found");
        }

        const snapshot = await tx.campusLeagueSnapshot.create({
          data: {
            leagueId,
            finalizedById: req.user!.id,
            summaryJson: {
              summary: liveReport.summary,
              weeklyTrends: liveReport.weeklyTrends,
              methodologyNote: liveReport.methodologyNote,
            },
            standingsJson: liveReport.standings,
          },
          include: {
            finalizedBy: { select: { id: true, username: true, displayName: true } },
          },
        });

        await tx.campusLeague.update({
          where: { id: leagueId },
          data: { status: "COMPLETED" },
        });

        return {
          ...liveReport,
          isFinalized: true,
          finalizedAt: snapshot.finalizedAt.toISOString(),
          finalizedBy: snapshot.finalizedBy,
          generatedAt: snapshot.finalizedAt.toISOString(),
          league: { ...liveReport.league, status: "COMPLETED" },
        };
      });

      res.status(201).json({ data: finalized });
    } catch (e: unknown) {
      if ((e as { code?: string })?.code === "P2002") {
        throw new ApiError(
          409,
          "ALREADY_FINALIZED",
          "This campus league has already been finalized and its snapshot is locked.",
        );
      }
      throw e;
    }
  }),
);

// ---------------------------------------------------------------------------
// Campus Edition — Phase 5: Pilot Operations & College-Admin Faculty Scopes
// ---------------------------------------------------------------------------
app.get("/admin/campus/overview", requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
  const now = new Date();
  const [colleges, leagues] = await Promise.all([
    prisma.college.findMany({
      include: { _count: { select: { leagues: true, roles: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.campusLeague.findMany({
      include: {
        college: { select: { id: true, name: true, slug: true, isActive: true } },
        snapshot: { select: { id: true, finalizedAt: true } },
        _count: { select: { enrollments: true, invites: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const totalEnrollments = leagues.reduce((sum, l) => sum + l._count.enrollments, 0);
  const needsAttention = leagues
    .map((l) => {
      const reasons: string[] = [];
      if (l.paymentStatus === "PENDING" && l.status !== "ARCHIVED") {
        reasons.push("PAYMENT_PENDING");
      }
      if (l.status === "ACTIVE" && l.endAt.getTime() < now.getTime() && !l.snapshot) {
        reasons.push("READY_TO_FINALIZE");
      }
      if (l.status === "ACTIVE" && l._count.enrollments === 0) {
        reasons.push("NO_ENROLLMENTS");
      }
      if (!l.college.isActive && l.status === "ACTIVE") {
        reasons.push("COLLEGE_INACTIVE");
      }
      return reasons.length ? { id: l.id, name: l.name, collegeName: l.college.name, reasons } : null;
    })
    .filter(Boolean);

  res.json({
    data: {
      collegesTotal: colleges.length,
      collegesActive: colleges.filter((c) => c.isActive).length,
      leaguesTotal: leagues.length,
      leaguesActive: leagues.filter((l) => l.status === "ACTIVE").length,
      leaguesFinalized: leagues.filter((l) => Boolean(l.snapshot)).length,
      paymentsConfirmed: leagues.filter((l) => l.paymentStatus === "CONFIRMED" || l.paymentStatus === "WAIVED").length,
      paymentsPending: leagues.filter((l) => l.paymentStatus === "PENDING").length,
      totalEnrollments,
      needsAttention,
    },
  });
}));

app.get(
  "/campus/colleges/:collegeId/roles",
  requireAuth,
  requireCollegeRole(["COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const collegeId = paramStr(req.params.collegeId);
    const roles = await prisma.campusRole.findMany({
      where: { collegeId },
      include: {
        user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ data: roles });
  }),
);

app.post(
  "/campus/colleges/:collegeId/roles",
  requireAuth,
  requireCollegeRole(["COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const collegeId = paramStr(req.params.collegeId);
    const body = z
      .object({
        username: z.string().trim().min(1).max(80),
        role: z.enum(["FACULTY", "COLLEGE_ADMIN"]).default("FACULTY"),
      })
      .parse(req.body);

    // College admins may only manage FACULTY; only global founder-admin can assign COLLEGE_ADMIN
    if (body.role === "COLLEGE_ADMIN" && !req.user!.isAdmin) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only platform administrators can assign COLLEGE_ADMIN permissions.",
      );
    }

    const targetUser = await prisma.user.findUnique({ where: { username: body.username } });
    if (!targetUser) throw new ApiError(404, "NOT_FOUND", "GitHub user not found on GitHub League.");

    const existing = await prisma.campusRole.findUnique({
      where: { collegeId_userId: { collegeId, userId: targetUser.id } },
    });
    if (existing && existing.role === "COLLEGE_ADMIN" && !req.user!.isAdmin) {
      throw new ApiError(403, "FORBIDDEN", "Cannot modify an existing COLLEGE_ADMIN role.");
    }

    const created = await prisma.campusRole.upsert({
      where: { collegeId_userId: { collegeId, userId: targetUser.id } },
      update: { role: body.role, assignedById: req.user!.id },
      create: {
        collegeId,
        userId: targetUser.id,
        role: body.role,
        assignedById: req.user!.id,
      },
      include: {
        user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      },
    });
    res.status(201).json({ data: created });
  }),
);

app.delete(
  "/campus/colleges/:collegeId/roles/:roleId",
  requireAuth,
  requireCollegeRole(["COLLEGE_ADMIN"]),
  asyncHandler(async (req, res) => {
    const collegeId = paramStr(req.params.collegeId);
    const roleId = paramStr(req.params.roleId);
    const target = await prisma.campusRole.findFirst({ where: { id: roleId, collegeId } });
    if (!target) throw new ApiError(404, "NOT_FOUND", "Role assignment not found in this college");

    if (target.role === "COLLEGE_ADMIN" && !req.user!.isAdmin) {
      throw new ApiError(403, "FORBIDDEN", "Only platform administrators can remove a COLLEGE_ADMIN.");
    }

    await prisma.campusRole.deleteMany({ where: { id: roleId, collegeId } });
    res.status(204).end();
  }),
);

app.get(
  "/campus/leagues/:leagueId/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const leagueId = paramStr(req.params.leagueId);
    const enrollment = await prisma.leagueEnrollment.findUnique({
      where: { leagueId_userId: { leagueId, userId: req.user!.id } },
      select: { id: true, isActive: true, enrolledAt: true, consentShareWithFaculty: true },
    });
    if (!enrollment?.isActive) {
      throw new ApiError(403, "NOT_ENROLLED", "You are not enrolled in this campus league");
    }

    const loaded = await loadLeagueAnalyticsData(leagueId);
    if (!loaded) throw new ApiError(404, "NOT_FOUND", "Campus league not found");
    const { league, analytics } = loaded;
    const me = analytics.entries.find((e) => e.userId === req.user!.id) || null;
    if (!me) {
      throw new ApiError(404, "NOT_FOUND", "Student record not available in this league");
    }

    res.json({
      data: {
        league: {
          id: league.id,
          name: league.name,
          slug: league.slug,
          status: league.status,
          startAt: league.startAt,
          endAt: league.endAt,
          college: league.college,
        },
        daysRemaining: analytics.summary.daysRemaining,
        totalEnrolled: analytics.summary.totalEnrolled,
        weeks: analytics.weeks,
        student: me,
      },
    });
  }),
);

app.use(
  (error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error instanceof ApiError) {
      return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    }
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: error.issues[0]?.message || "Invalid request",
          fields: error.flatten().fieldErrors,
        },
      });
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
  },
);

export default app;

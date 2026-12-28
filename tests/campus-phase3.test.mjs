import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import signature from "cookie-signature";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const TEST_SESSION_SECRET = "test-session-secret-minimum-32-chars-ok";
process.env.SESSION_SECRET = TEST_SESSION_SECRET;
process.env.TOKEN_ENCRYPTION_KEY = "test-encryption-key-minimum-32-chars-ok";
process.env.FRONTEND_ORIGIN = "https://github-league-delta.vercel.app";
process.env.GITHUB_CLIENT_ID = "test_client_id";
process.env.GITHUB_CLIENT_SECRET = "test_client_secret";

const DEFAULT_RULES = [
  { contributionType: "PULL_REQUEST", status: "MERGED", points: 10 },
  { contributionType: "PULL_REQUEST", status: "OPEN", points: 2 },
  { contributionType: "PULL_REQUEST", status: "CLOSED", points: 0 },
  { contributionType: "ISSUE", status: "CLOSED", points: 3 },
  { contributionType: "ISSUE", status: "OPEN", points: 1 },
  { contributionType: "ISSUE", status: "MERGED", points: 3 },
  { contributionType: "REVIEW", status: "MERGED", points: 2 },
  { contributionType: "REVIEW", status: "OPEN", points: 2 },
  { contributionType: "REVIEW", status: "CLOSED", points: 1 },
];

function makeCookie(name, value) {
  const signed = "s:" + signature.sign(value, TEST_SESSION_SECRET);
  return `${name}=${encodeURIComponent(signed)}`;
}

async function apiReq(baseUrl, method, urlPath, { cookie } = {}) {
  const headers = cookie ? { cookie } : {};
  const res = await fetch(`${baseUrl}${urlPath}`, { method, headers });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

test("Phase 3 scoring engine: boundaries, dedupe, self-repo filter, partial final week, tie-breaking, and empty leagues", async () => {
  const bundleDir = path.join(ROOT, "tests", ".bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  const outfile = path.join(bundleDir, "campus-scoring.mjs");

  await build({
    entryPoints: [path.join(ROOT, "api/_lib/campusScoring.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
    external: ["@prisma/client", "@octokit/rest"],
  });

  const { buildLeagueWeeks, computeLeagueAnalytics } = await import(
    `${pathToFileURL(outfile).href}?t=${Date.now()}`
  );

  const startAt = new Date("2027-01-01T00:00:00.000Z");
  const endAt = new Date("2027-01-31T00:00:00.000Z"); // 30 days = 4 full weeks + 2-day partial Week 5
  const midWeek2 = new Date("2027-01-10T12:00:00.000Z");

  // 1. Weekly buckets: 4 full 7-day weeks + 1 partial 2-day week
  const weeks = buildLeagueWeeks(startAt, endAt, midWeek2);
  assert.equal(weeks.length, 5);
  assert.equal(weeks[0].isComplete, true);
  assert.equal(weeks[1].isInProgress, true);
  assert.equal(weeks[2].isFuture, true);
  assert.equal(weeks[4].isPartial, true);
  assert.equal(weeks[4].label, "Week 5 (Final)");

  const enrollments = [
    {
      userId: "u1",
      enrolledAt: startAt,
      consentShareWithFaculty: true,
      user: { id: "u1", username: "zoe", displayName: "Zoe", avatarUrl: "https://e.com/1.png", isBlocked: false },
    },
    {
      userId: "u2",
      enrolledAt: startAt,
      consentShareWithFaculty: true,
      user: { id: "u2", username: "amy", displayName: "Amy", avatarUrl: "https://e.com/2.png", isBlocked: false },
    },
    {
      userId: "u3",
      enrolledAt: startAt,
      consentShareWithFaculty: true,
      user: { id: "u3", username: "ben", displayName: "Ben", avatarUrl: "https://e.com/3.png", isBlocked: false },
    },
  ];

  const contributions = [
    // Exact startAt boundary -> Week 1 (u1: 10 pts merged PR)
    { githubNodeId: "n1", userId: "u1", type: "PULL_REQUEST", status: "MERGED", createdAt: startAt, repository: { ownerLogin: "vercel" } },
    // Duplicate githubNodeId -> must NOT double count!
    { githubNodeId: "n1", userId: "u1", type: "PULL_REQUEST", status: "MERGED", createdAt: startAt, repository: { ownerLogin: "vercel" } },
    // 1ms before startAt -> EXCLUDED
    { githubNodeId: "n_before", userId: "u1", type: "PULL_REQUEST", status: "MERGED", createdAt: new Date(startAt.getTime() - 1), repository: { ownerLogin: "vercel" } },
    // 1ms after endAt -> EXCLUDED
    { githubNodeId: "n_after", userId: "u1", type: "PULL_REQUEST", status: "MERGED", createdAt: new Date(endAt.getTime() + 1), repository: { ownerLogin: "vercel" } },
    // Self-owned repo -> EXCLUDED
    { githubNodeId: "n_self", userId: "u1", type: "PULL_REQUEST", status: "MERGED", createdAt: midWeek2, repository: { ownerLogin: "ZOE" } },
    // Exact endAt boundary -> Week 5 partial final week (u2: 10 pts via 1 merged PR)
    { githubNodeId: "n_end", userId: "u2", type: "PULL_REQUEST", status: "MERGED", createdAt: endAt, repository: { ownerLogin: "facebook" } },
    // Non-enrolled user -> EXCLUDED
    { githubNodeId: "n_outsider", userId: "outsider", type: "PULL_REQUEST", status: "MERGED", createdAt: midWeek2, repository: { ownerLogin: "facebook" } },
    // u3 ties u1 & u2 at 10 pts via 5 open PRs (0 merged PRs) -> tie-breaker puts merged PRs higher!
    { githubNodeId: "n_b1", userId: "u3", type: "PULL_REQUEST", status: "OPEN", createdAt: midWeek2, repository: { ownerLogin: "org1" } },
    { githubNodeId: "n_b2", userId: "u3", type: "PULL_REQUEST", status: "OPEN", createdAt: midWeek2, repository: { ownerLogin: "org1" } },
    { githubNodeId: "n_b3", userId: "u3", type: "PULL_REQUEST", status: "OPEN", createdAt: midWeek2, repository: { ownerLogin: "org1" } },
    { githubNodeId: "n_b4", userId: "u3", type: "PULL_REQUEST", status: "OPEN", createdAt: midWeek2, repository: { ownerLogin: "org1" } },
    { githubNodeId: "n_b5", userId: "u3", type: "PULL_REQUEST", status: "OPEN", createdAt: midWeek2, repository: { ownerLogin: "org1" } },
  ];

  const result = computeLeagueAnalytics({
    league: { startAt, endAt, status: "ACTIVE" },
    enrollments,
    contributions,
    rules: DEFAULT_RULES,
    now: midWeek2,
  });

  // Tie-breaking: amy & zoe both have 10 pts + 1 merged PR + 1 contrib -> "amy" beats "zoe" alphabetically;
  // ben has 10 pts + 0 merged PRs -> ranked #3.
  assert.deepEqual(result.entries.map((e) => e.username), ["amy", "zoe", "ben"]);
  assert.deepEqual(result.entries.map((e) => e.rank), [1, 2, 3]);
  assert.equal(result.entries[0].leaguePoints, 10);
  assert.equal(result.entries[1].leaguePoints, 10);
  assert.equal(result.entries[2].leaguePoints, 10);

  // Verify weekly totals sum strictly to overall total (each contrib counted in EXACTLY 1 week)
  const weeklyPointsSum = result.weeks.reduce((s, w) => s + w.totalPoints, 0);
  assert.equal(weeklyPointsSum, 30);
  assert.equal(result.weeks[0].totalPoints, 10); // Week 1: zoe's startAt PR
  assert.equal(result.weeks[1].totalPoints, 10); // Week 2: ben's 5 open PRs
  assert.equal(result.weeks[4].totalPoints, 10); // Week 5 (final partial): amy's endAt PR

  // Week filter narrows leaderboard points to Week 5 only
  const w5 = computeLeagueAnalytics({
    league: { startAt, endAt, status: "ACTIVE" },
    enrollments,
    contributions,
    rules: DEFAULT_RULES,
    now: midWeek2,
    filterWeekNumber: 5,
  });
  assert.equal(w5.entries[0].username, "amy");
  assert.equal(w5.entries[0].leaguePoints, 10);
  assert.equal(w5.entries[1].leaguePoints, 0);
  assert.equal(w5.entries[1].participationStatus, "INACTIVE");

  // Empty league with 0 enrolled students
  const empty = computeLeagueAnalytics({
    league: { startAt, endAt, status: "ACTIVE" },
    enrollments: [],
    contributions: [],
    rules: DEFAULT_RULES,
    now: midWeek2,
  });
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.summary.totalEnrolled, 0);
  assert.equal(empty.summary.totalPoints, 0);

  // League with enrolled students but 0 contributions
  const noContribs = computeLeagueAnalytics({
    league: { startAt, endAt, status: "ACTIVE" },
    enrollments,
    contributions: [],
    rules: DEFAULT_RULES,
    now: midWeek2,
  });
  assert.equal(noContribs.summary.activeStudents, 0);
  assert.equal(noContribs.summary.inactiveStudents, 3);
  assert.ok(noContribs.entries.every((e) => e.participationStatus === "INACTIVE"));
});

test("Phase 3 APIs enforce cross-college RBAC, student scope, and zero private PII leakage", async () => {
  const bundleDir = path.join(ROOT, "tests", ".bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  const outfile = path.join(bundleDir, "campus-phase3-app.mjs");

  const startAt = new Date("2027-01-01T00:00:00.000Z");
  const endAt = new Date("2027-01-31T00:00:00.000Z");

  const users = new Map([
    ["facA", { id: "facA", username: "fac_a", displayName: "Fac A", email: "fac@alpha.edu", avatarUrl: "https://e.com/fa.png", isAdmin: false, isBlocked: false, score: 999, accessToken: "SECRET_TOKEN" }],
    ["facB", { id: "facB", username: "fac_b", displayName: "Fac B", email: "fac@beta.edu", avatarUrl: "https://e.com/fb.png", isAdmin: false, isBlocked: false, score: 0, accessToken: "SECRET_TOKEN" }],
    ["stuA", { id: "stuA", username: "stu_a", displayName: "Student A", email: "private_email@alpha.edu", avatarUrl: "https://e.com/sa.png", isAdmin: false, isBlocked: false, score: 5000, accessToken: "SECRET_TOKEN" }],
    ["outsider", { id: "outsider", username: "outsider", displayName: "Outsider", email: "out@gmail.com", avatarUrl: "https://e.com/o.png", isAdmin: false, isBlocked: false, score: 1000, accessToken: "SECRET_TOKEN" }],
  ]);

  const league = {
    id: "lgA",
    collegeId: "colA",
    name: "Alpha Pilot",
    slug: "alpha-pilot",
    status: "ACTIVE",
    startAt,
    endAt,
    college: { id: "colA", name: "Alpha College", slug: "alpha-college", city: "Jaipur" },
  };

  const mockPrisma = {
    user: { findUnique: async ({ where }) => users.get(where.id) || null },
    campusLeague: { findUnique: async ({ where }) => (where.id === "lgA" ? league : null) },
    campusRole: {
      findUnique: async ({ where }) => {
        const { collegeId, userId } = where.collegeId_userId;
        if (collegeId === "colA" && userId === "facA") return { id: "r1", collegeId: "colA", userId: "facA", role: "FACULTY" };
        if (collegeId === "colB" && userId === "facB") return { id: "r2", collegeId: "colB", userId: "facB", role: "COLLEGE_ADMIN" };
        return null;
      },
    },
    leagueEnrollment: {
      findUnique: async ({ where }) => {
        const { leagueId, userId } = where.leagueId_userId;
        if (leagueId === "lgA" && userId === "stuA") {
          return {
            id: "en1",
            leagueId: "lgA",
            userId: "stuA",
            rollNumber: "SECRET_ROLL_99",
            department: "SECRET_DEPT",
            consentShareWithFaculty: true,
            isActive: true,
            enrolledAt: startAt,
          };
        }
        return null;
      },
      findMany: async ({ where }) =>
        where.leagueId === "lgA"
          ? [
              {
                userId: "stuA",
                enrolledAt: startAt,
                consentShareWithFaculty: true,
                user: {
                  id: "stuA",
                  username: "stu_a",
                  displayName: "Student A",
                  avatarUrl: "https://e.com/sa.png",
                  isBlocked: false,
                },
              },
            ]
          : [],
    },
    contribution: {
      findMany: async () => [
        // Inside league window -> 10 pts (NOT stuA's global score of 5000!)
        {
          githubNodeId: "c1",
          userId: "stuA",
          type: "PULL_REQUEST",
          status: "MERGED",
          createdAt: new Date("2027-01-05T00:00:00.000Z"),
          repository: { ownerLogin: "org-ext" },
        },
      ],
    },
    scoringRule: { findMany: async () => DEFAULT_RULES },
    syncLog: { findMany: async () => [] },
    campusLeagueSnapshot: { findUnique: async () => null },
    rateLimit: { deleteMany: async () => ({ count: 0 }) },
  };

  globalThis.__campusPhase3MockPrisma = mockPrisma;
  const mockPrismaPath = path.join(bundleDir, "mock-prisma-campus-p3.mjs");
  fs.writeFileSync(
    mockPrismaPath,
    `export const ensureSeeded = async () => {};\nexport const prisma = globalThis.__campusPhase3MockPrisma;\n`,
  );

  await build({
    entryPoints: [path.join(ROOT, "api/index.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
    external: ["@prisma/client", "express", "cors", "cookie-parser", "axios", "zod", "@octokit/rest", "dotenv"],
    plugins: [
      {
        name: "mock-prisma",
        setup(b) {
          b.onResolve({ filter: /^\.\/(_lib\/)?prisma(\.js)?$/ }, () => ({ path: mockPrismaPath }));
        },
      },
    ],
  });

  const { default: app } = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const facACookie = makeCookie("session", "facA");
  const facBCookie = makeCookie("session", "facB");
  const stuACookie = makeCookie("session", "stuA");
  const outsiderCookie = makeCookie("session", "outsider");

  try {
    // Cross-college faculty & outsider blocked
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/leaderboard", { cookie: facBCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/participation", { cookie: facBCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/leaderboard", { cookie: outsiderCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/me", { cookie: outsiderCookie })).status, 403);

    // Enrolled student cannot access faculty-only participation matrix
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/participation", { cookie: stuACookie })).status, 403);

    // Enrolled student can view leaderboard & own dashboard, gets leaguePoints = 10 (NOT global 5000!)
    const boardRes = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/leaderboard", { cookie: stuACookie });
    assert.equal(boardRes.status, 200);
    assert.equal(boardRes.data.data.entries[0].leaguePoints, 10);
    const boardStr = JSON.stringify(boardRes.data);
    assert.ok(!boardStr.includes("SECRET_ROLL_99"));
    assert.ok(!boardStr.includes("SECRET_DEPT"));
    assert.ok(!boardStr.includes("private_email@alpha.edu"));
    assert.ok(!boardStr.includes("SECRET_TOKEN"));

    const meRes = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/me", { cookie: stuACookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.data.student.rank, 1);
    assert.equal(meRes.data.data.student.leaguePoints, 10);

    // Faculty A can access participation endpoint with zero private PII leaked
    const partRes = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/participation", { cookie: facACookie });
    assert.equal(partRes.status, 200);
    assert.equal(partRes.data.data.summary.activeStudents, 1);
    const partStr = JSON.stringify(partRes.data);
    assert.ok(!partStr.includes("SECRET_ROLL_99"));
    assert.ok(!partStr.includes("SECRET_DEPT"));
    assert.ok(!partStr.includes("private_email@alpha.edu"));
    assert.ok(!partStr.includes("SECRET_TOKEN"));
  } finally {
    server.close();
    delete globalThis.__campusPhase3MockPrisma;
  }
});

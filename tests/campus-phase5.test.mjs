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
  { contributionType: "ISSUE", status: "CLOSED", points: 3 },
  { contributionType: "REVIEW", status: "MERGED", points: 2 },
];

function makeCookie(name, value) {
  return `${name}=${encodeURIComponent("s:" + signature.sign(value, TEST_SESSION_SECRET))}`;
}

async function apiReq(baseUrl, method, urlPath, { cookie, body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

test("Phase 5: founder overview, college-admin faculty RBAC, early finalization guard, and contiguous consent rankings", async () => {
  const bundleDir = path.join(ROOT, "tests", ".bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  const outfile = path.join(bundleDir, "campus-phase5-app.mjs");

  const users = new Map([
    ["founder", { id: "founder", username: "bitwiseboss", displayName: "Founder", avatarUrl: "https://e.com/f.png", isAdmin: true, isBlocked: false }],
    ["colAdmA", { id: "colAdmA", username: "col_adm_a", displayName: "Admin A", avatarUrl: "https://e.com/a.png", isAdmin: false, isBlocked: false }],
    ["facA", { id: "facA", username: "fac_a", displayName: "Fac A", avatarUrl: "https://e.com/fa.png", isAdmin: false, isBlocked: false }],
    ["newFac", { id: "newFac", username: "new_fac", displayName: "New Fac", avatarUrl: "https://e.com/nf.png", isAdmin: false, isBlocked: false }],
    ["colAdmB", { id: "colAdmB", username: "col_adm_b", displayName: "Admin B", avatarUrl: "https://e.com/b.png", isAdmin: false, isBlocked: false }],
    ["stu1", { id: "stu1", username: "stu1", displayName: "Stu 1", avatarUrl: "https://e.com/s1.png", isAdmin: false, isBlocked: false }],
    ["stuNC", { id: "stuNC", username: "stunc", displayName: "NoConsent", avatarUrl: "https://e.com/s2.png", isAdmin: false, isBlocked: false }],
    ["stu3", { id: "stu3", username: "stu3", displayName: "Stu 3", avatarUrl: "https://e.com/s3.png", isAdmin: false, isBlocked: false }],
  ]);

  const colleges = new Map([
    ["colA", { id: "colA", name: "Alpha", slug: "alpha", isActive: true, _count: { leagues: 2, roles: 2 } }],
    ["colB", { id: "colB", name: "Beta", slug: "beta", isActive: true, _count: { leagues: 1, roles: 1 } }],
  ]);

  const pastStart = new Date(Date.now() - 40 * 86400_000);
  const pastEnd = new Date(Date.now() - 10 * 86400_000);
  const futureStart = new Date(Date.now() - 2 * 86400_000);
  const futureEnd = new Date(Date.now() + 28 * 86400_000);

  const leagues = new Map([
    ["lgOngoing", { id: "lgOngoing", collegeId: "colA", name: "Ongoing", slug: "ongoing", packageName: "Campus League Starter", status: "ACTIVE", paymentStatus: "PENDING", startAt: futureStart, endAt: futureEnd, college: colleges.get("colA"), snapshot: null, _count: { enrollments: 0, invites: 0 } }],
    ["lgReady", { id: "lgReady", collegeId: "colA", name: "Ready", slug: "ready", packageName: "Campus League Starter", status: "ACTIVE", paymentStatus: "CONFIRMED", startAt: pastStart, endAt: pastEnd, college: colleges.get("colA"), snapshot: null, _count: { enrollments: 3, invites: 1 } }],
    ["lgArchived", { id: "lgArchived", collegeId: "colA", name: "Archived", slug: "archived", packageName: "Campus League Starter", status: "ARCHIVED", paymentStatus: "CONFIRMED", startAt: pastStart, endAt: pastEnd, college: colleges.get("colA"), snapshot: null, _count: { enrollments: 0, invites: 0 } }],
  ]);

  const roles = new Map([
    ["colA:colAdmA", { id: "rAdmA", collegeId: "colA", userId: "colAdmA", role: "COLLEGE_ADMIN" }],
    ["colA:facA", { id: "rFacA", collegeId: "colA", userId: "facA", role: "FACULTY" }],
    ["colB:colAdmB", { id: "rAdmB", collegeId: "colB", userId: "colAdmB", role: "COLLEGE_ADMIN" }],
  ]);

  const enrollments = [
    { userId: "stu1", leagueId: "lgReady", isActive: true, consentShareWithFaculty: true, enrolledAt: pastStart, user: users.get("stu1") },
    { userId: "stuNC", leagueId: "lgReady", isActive: true, consentShareWithFaculty: false, enrolledAt: pastStart, user: users.get("stuNC") },
    { userId: "stu3", leagueId: "lgReady", isActive: true, consentShareWithFaculty: true, enrolledAt: pastStart, user: users.get("stu3") },
  ];

  const contributions = [
    { githubNodeId: "c1", userId: "stu1", type: "PULL_REQUEST", status: "MERGED", createdAt: new Date(pastStart.getTime() + 86400_000), repository: { ownerLogin: "ext" } },
    { githubNodeId: "c2", userId: "stuNC", type: "PULL_REQUEST", status: "MERGED", createdAt: new Date(pastStart.getTime() + 86400_000), repository: { ownerLogin: "ext" } },
    { githubNodeId: "c3", userId: "stu3", type: "ISSUE", status: "CLOSED", createdAt: new Date(pastStart.getTime() + 86400_000), repository: { ownerLogin: "ext" } },
  ];

  const snapshots = new Map();
  let seq = 1;

  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    user: {
      findUnique: async ({ where }) =>
        where.id ? users.get(where.id) || null : [...users.values()].find((u) => u.username === where.username) || null,
    },
    college: { findMany: async () => [...colleges.values()] },
    campusLeague: {
      findUnique: async ({ where }) => leagues.get(where.id) || null,
      findMany: async () => [...leagues.values()],
      update: async ({ where, data }) => {
        const cur = leagues.get(where.id);
        const upd = { ...cur, ...data };
        leagues.set(where.id, upd);
        return upd;
      },
    },
    campusRole: {
      findUnique: async ({ where }) => roles.get(`${where.collegeId_userId.collegeId}:${where.collegeId_userId.userId}`) || null,
      findFirst: async ({ where }) => [...roles.values()].find((r) => r.id === where.id && r.collegeId === where.collegeId) || null,
      findMany: async ({ where }) =>
        [...roles.values()].filter((r) => r.collegeId === where.collegeId).map((r) => ({ ...r, user: users.get(r.userId) })),
      upsert: async ({ where, update, create }) => {
        const key = `${where.collegeId_userId.collegeId}:${where.collegeId_userId.userId}`;
        const existing = roles.get(key);
        const rec = existing ? { ...existing, ...update } : { id: `role_${seq++}`, ...create };
        roles.set(key, rec);
        return { ...rec, user: users.get(rec.userId) };
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [k, v] of roles.entries()) {
          if (v.id === where.id && v.collegeId === where.collegeId) {
            roles.delete(k);
            count += 1;
          }
        }
        return { count };
      },
    },
    leagueEnrollment: {
      findMany: async ({ where }) =>
        enrollments.filter(
          (e) =>
            e.leagueId === where.leagueId &&
            (!where.isActive || e.isActive) &&
            (where.consentShareWithFaculty === undefined || e.consentShareWithFaculty === where.consentShareWithFaculty),
        ),
    },
    contribution: { findMany: async () => contributions },
    scoringRule: { findMany: async () => DEFAULT_RULES },
    syncLog: { findMany: async () => [] },
    campusLeagueSnapshot: {
      findUnique: async ({ where }) => snapshots.get(where.leagueId) || null,
      create: async ({ data }) => {
        const rec = { id: "snap_1", finalizedAt: new Date(), ...data };
        snapshots.set(data.leagueId, rec);
        return { ...rec, finalizedBy: users.get(data.finalizedById) };
      },
    },
    rateLimit: { deleteMany: async () => ({ count: 0 }) },
  };

  globalThis.__campusPhase5MockPrisma = mockPrisma;
  const mockPrismaPath = path.join(bundleDir, "mock-prisma-campus-p5.mjs");
  fs.writeFileSync(
    mockPrismaPath,
    `export const ensureSeeded = async () => {};\nexport const prisma = globalThis.__campusPhase5MockPrisma;\n`,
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

  const founderCookie = makeCookie("session", "founder");
  const admACookie = makeCookie("session", "colAdmA");
  const facACookie = makeCookie("session", "facA");
  const admBCookie = makeCookie("session", "colAdmB");

  try {
    // Founder overview access & attention flags
    assert.equal((await apiReq(baseUrl, "GET", "/api/admin/campus/overview", { cookie: admACookie })).status, 403);
    const ov = await apiReq(baseUrl, "GET", "/api/admin/campus/overview", { cookie: founderCookie });
    assert.equal(ov.status, 200);
    assert.equal(ov.data.data.collegesTotal, 2);
    assert.equal(ov.data.data.paymentsPending, 1);
    const ongoingFlag = ov.data.data.needsAttention.find((x) => x.id === "lgOngoing");
    assert.ok(ongoingFlag.reasons.includes("PAYMENT_PENDING"));
    assert.ok(ongoingFlag.reasons.includes("NO_ENROLLMENTS"));
    const readyFlag = ov.data.data.needsAttention.find((x) => x.id === "lgReady");
    assert.ok(readyFlag.reasons.includes("READY_TO_FINALIZE"));

    // College-admin faculty management: tenant isolation + no privilege escalation
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/colleges/colA/roles", { cookie: facACookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/colleges/colA/roles", { cookie: admBCookie })).status, 403);
    // Cannot assign COLLEGE_ADMIN
    assert.equal(
      (await apiReq(baseUrl, "POST", "/api/campus/colleges/colA/roles", {
        cookie: admACookie,
        body: { username: "new_fac", role: "COLLEGE_ADMIN" },
      })).status,
      403,
    );
    // Can add & remove FACULTY in own college
    const addFac = await apiReq(baseUrl, "POST", "/api/campus/colleges/colA/roles", {
      cookie: admACookie,
      body: { username: "new_fac", role: "FACULTY" },
    });
    assert.equal(addFac.status, 201);
    const delFac = await apiReq(baseUrl, "DELETE", `/api/campus/colleges/colA/roles/${addFac.data.data.id}`, {
      cookie: admACookie,
    });
    assert.equal(delFac.status, 204);
    // Cannot remove another COLLEGE_ADMIN
    assert.equal(
      (await apiReq(baseUrl, "DELETE", "/api/campus/colleges/colA/roles/rAdmA", { cookie: admACookie })).status,
      403,
    );

    // Archived league cannot be finalized
    const archFin = await apiReq(baseUrl, "POST", "/api/campus/leagues/lgArchived/finalize", {
      cookie: admACookie,
      body: { confirmEarlyFinalize: true },
    });
    assert.equal(archFin.status, 400);
    assert.equal(archFin.data.error.code, "LEAGUE_ARCHIVED");

    // Ongoing league blocks accidental early finalization
    const earlyBlocked = await apiReq(baseUrl, "POST", "/api/campus/leagues/lgOngoing/finalize", {
      cookie: admACookie,
    });
    assert.equal(earlyBlocked.status, 400);
    assert.equal(earlyBlocked.data.error.code, "EARLY_FINALIZE_CONFIRMATION_REQUIRED");

    // Consent & contiguous ranking check (no ranking gaps when stuNC excluded)
    const rep = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgReady/report", { cookie: facACookie });
    assert.equal(rep.status, 200);
    assert.equal(rep.data.data.summary.totalEnrolled, 2);
    assert.deepEqual(rep.data.data.standings.map((s) => s.rank), [1, 2]);
    assert.deepEqual(rep.data.data.standings.map((s) => s.username), ["stu1", "stu3"]);
  } finally {
    server.close();
    delete globalThis.__campusPhase5MockPrisma;
  }
});

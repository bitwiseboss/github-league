import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import signature from "cookie-signature";
import { PGlite } from "@electric-sql/pglite";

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

async function apiReq(baseUrl, method, urlPath, { cookie, body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const rawBytes = new Uint8Array(await res.arrayBuffer());
  const text = Buffer.from(rawBytes).toString("utf8");
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, rawBytes, text, json };
}

test("Phase 4 snapshot migration applies cleanly and enforces one snapshot per league", async () => {
  const db = new PGlite();
  try {
    for (const dir of [
      "000000000000_init",
      "20261222_audit_hardening",
      "20261228_campus_edition_phase1",
      "20261229_campus_edition_phase4_snapshot",
    ]) {
      const sql = fs.readFileSync(path.join(ROOT, `prisma/migrations/${dir}/migration.sql`), "utf8");
      await db.exec(sql);
    }

    await db.exec(`
      INSERT INTO "User" ("id", "githubId", "username", "displayName", "avatarUrl", "accessToken", "isAdmin", "updatedAt")
        VALUES ('u1', '1', 'admin', 'Admin', 'https://e.com/a.png', 'enc', true, NOW());
      INSERT INTO "College" ("id", "name", "slug", "createdById", "updatedAt")
        VALUES ('c1', 'Alpha', 'alpha', 'u1', NOW());
      INSERT INTO "CampusLeague" ("id", "collegeId", "name", "slug", "startAt", "endAt", "createdById", "updatedAt")
        VALUES ('l1', 'c1', 'Pilot', 'pilot', NOW(), NOW() + INTERVAL '30 days', 'u1', NOW());
      INSERT INTO "CampusLeagueSnapshot" ("id", "leagueId", "finalizedById", "summaryJson", "standingsJson")
        VALUES ('s1', 'l1', 'u1', '{}'::jsonb, '[]'::jsonb);
    `);

    await assert.rejects(
      () =>
        db.exec(`
          INSERT INTO "CampusLeagueSnapshot" ("id", "leagueId", "finalizedById", "summaryJson", "standingsJson")
            VALUES ('s2', 'l1', 'u1', '{}'::jsonb, '[]'::jsonb);
        `),
      (err) => err.code === "23505",
    );
  } finally {
    await db.close();
  }
});

test("Phase 4 CSV sanitization, escaping, UTF-8 BOM, and sync freshness helpers", async () => {
  const bundleDir = path.join(ROOT, "tests", ".bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  const outfile = path.join(bundleDir, "campus-report-helpers.mjs");

  await build({
    entryPoints: [path.join(ROOT, "api/_lib/campusReport.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
    external: ["@prisma/client", "@octokit/rest"],
  });

  const { sanitizeCsvCell, classifySyncFreshness, safeCsvFilename } = await import(
    `${pathToFileURL(outfile).href}?t=${Date.now()}`
  );

  // Formula injection neutralized
  assert.equal(sanitizeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeCsvCell("+1+1"), "'+1+1");
  assert.equal(sanitizeCsvCell("-2+3"), "'-2+3");
  assert.equal(sanitizeCsvCell("@SUM(A1:A5)"), "'@SUM(A1:A5)");
  assert.equal(sanitizeCsvCell("  =HYPERLINK('http://evil')"), "'  =HYPERLINK('http://evil')");

  // RFC 4180 special character escaping
  assert.equal(sanitizeCsvCell('Alice, "Bob"'), '"Alice, ""Bob"""');
  assert.equal(sanitizeCsvCell("Line1\nLine2"), '"Line1\nLine2"');

  // Sync freshness classification
  const now = new Date("2027-01-15T12:00:00.000Z");
  assert.equal(classifySyncFreshness(null, now), "NEVER_SYNCED");
  assert.equal(classifySyncFreshness(new Date("2027-01-15T00:00:00.000Z"), now), "FRESH");
  assert.equal(classifySyncFreshness(new Date("2027-01-10T00:00:00.000Z"), now), "STALE");

  assert.equal(safeCsvFilename("Alpha Spring 2027!"), "alpha-spring-2027-final-report.csv");
});

test("Phase 4 APIs: report, CSV export, sync freshness, freeze immutability, live leaderboard, and empty league", async () => {
  const bundleDir = path.join(ROOT, "tests", ".bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  const outfile = path.join(bundleDir, "campus-phase4-app.mjs");

  const startAt = new Date("2027-01-01T00:00:00.000Z");
  const endAt = new Date("2027-01-31T00:00:00.000Z");

  const users = new Map([
    ["colAdmA", { id: "colAdmA", username: "col_adm_a", displayName: "College Admin A", email: "adm@alpha.edu", avatarUrl: "https://e.com/a.png", isAdmin: false, isBlocked: false, accessToken: "SECRET_TOKEN" }],
    ["facA", { id: "facA", username: "fac_a", displayName: "Faculty A", email: "fac@alpha.edu", avatarUrl: "https://e.com/fa.png", isAdmin: false, isBlocked: false, accessToken: "SECRET_TOKEN" }],
    ["facB", { id: "facB", username: "fac_b", displayName: "Faculty B", email: "fac@beta.edu", avatarUrl: "https://e.com/fb.png", isAdmin: false, isBlocked: false, accessToken: "SECRET_TOKEN" }],
    ["stu1", { id: "stu1", username: "alice", displayName: "=HYPERLINK(\"x\"), Alice", email: "alice_secret@alpha.edu", avatarUrl: "https://e.com/s1.png", isAdmin: false, isBlocked: false, accessToken: "SECRET_TOKEN" }],
    ["stu2", { id: "stu2", username: "bob", displayName: "Bob", email: "bob_secret@alpha.edu", avatarUrl: "https://e.com/s2.png", isAdmin: false, isBlocked: false, accessToken: "SECRET_TOKEN" }],
    ["stuNoConsent", { id: "stuNoConsent", username: "noconsent", displayName: "NoConsent", email: "nc@alpha.edu", avatarUrl: "https://e.com/s3.png", isAdmin: false, isBlocked: false, accessToken: "SECRET_TOKEN" }],
  ]);

  const leagues = new Map([
    ["lgA", { id: "lgA", collegeId: "colA", name: "Alpha Pilot", slug: "alpha-pilot", packageName: "Campus League Starter", status: "ACTIVE", startAt, endAt, college: { id: "colA", name: "Alpha College", slug: "alpha", city: "Jaipur" } }],
    ["lgEmpty", { id: "lgEmpty", collegeId: "colA", name: "Empty Pilot", slug: "empty-pilot", packageName: "Campus League Starter", status: "ACTIVE", startAt, endAt, college: { id: "colA", name: "Alpha College", slug: "alpha", city: "Jaipur" } }],
  ]);

  const enrollments = [
    { userId: "stu1", leagueId: "lgA", isActive: true, consentShareWithFaculty: true, rollNumber: "SECRET_ROLL_1", department: "SECRET_DEPT_1", enrolledAt: startAt, user: users.get("stu1") },
    { userId: "stu2", leagueId: "lgA", isActive: true, consentShareWithFaculty: true, rollNumber: "SECRET_ROLL_2", department: "SECRET_DEPT_2", enrolledAt: startAt, user: users.get("stu2") },
    { userId: "stuNoConsent", leagueId: "lgA", isActive: true, consentShareWithFaculty: false, rollNumber: "SECRET_ROLL_NC", department: "SECRET_DEPT_NC", enrolledAt: startAt, user: users.get("stuNoConsent") },
  ];

  // Mutable contributions list to simulate a later GitHub sync AFTER finalization!
  const contributions = [
    { githubNodeId: "c1", userId: "stu1", type: "PULL_REQUEST", status: "MERGED", createdAt: new Date("2027-01-05T00:00:00.000Z"), repository: { ownerLogin: "ext-org" } },
  ];

  const syncLogs = [
    { userId: "stu1", status: "SUCCESS", startedAt: new Date(), finishedAt: new Date() },
    // stu2 never synced!
  ];

  const snapshots = new Map();
  const rateLimits = new Map();

  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    $queryRaw: async (_s, key, nextReset) => {
      const prev = rateLimits.get(key);
      const count = prev && prev.resetAt > new Date() ? prev.count + 1 : 1;
      const resetAt = new Date(nextReset);
      rateLimits.set(key, { count, resetAt });
      return [{ count, resetAt }];
    },
    user: { findUnique: async ({ where }) => users.get(where.id) || null },
    campusLeague: {
      findUnique: async ({ where }) => leagues.get(where.id) || null,
      update: async ({ where, data }) => {
        const cur = leagues.get(where.id);
        const updated = { ...cur, ...data };
        leagues.set(where.id, updated);
        return updated;
      },
    },
    campusRole: {
      findUnique: async ({ where }) => {
        const { collegeId, userId } = where.collegeId_userId;
        if (collegeId === "colA" && userId === "colAdmA") return { id: "r1", collegeId: "colA", userId: "colAdmA", role: "COLLEGE_ADMIN" };
        if (collegeId === "colA" && userId === "facA") return { id: "r2", collegeId: "colA", userId: "facA", role: "FACULTY" };
        if (collegeId === "colB" && userId === "facB") return { id: "r3", collegeId: "colB", userId: "facB", role: "COLLEGE_ADMIN" };
        return null;
      },
    },
    leagueEnrollment: {
      findUnique: async ({ where }) => {
        const { leagueId, userId } = where.leagueId_userId;
        return enrollments.find((e) => e.leagueId === leagueId && e.userId === userId) || null;
      },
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
    syncLog: {
      findMany: async ({ where }) => syncLogs.filter((l) => where.userId.in.includes(l.userId) && l.status === where.status),
    },
    campusLeagueSnapshot: {
      findUnique: async ({ where }) => {
        const snap = snapshots.get(where.leagueId);
        if (!snap) return null;
        return {
          ...snap,
          league: leagues.get(where.leagueId),
          finalizedBy: users.get(snap.finalizedById),
        };
      },
      create: async ({ data }) => {
        if (snapshots.has(data.leagueId)) {
          const e = new Error("Unique constraint failed");
          e.code = "P2002";
          throw e;
        }
        const rec = { id: "snap1", finalizedAt: new Date(), ...data };
        snapshots.set(data.leagueId, rec);
        return { ...rec, finalizedBy: users.get(data.finalizedById) };
      },
    },
    rateLimit: { deleteMany: async () => ({ count: 0 }) },
  };

  globalThis.__campusPhase4MockPrisma = mockPrisma;
  const mockPrismaPath = path.join(bundleDir, "mock-prisma-campus-p4.mjs");
  fs.writeFileSync(
    mockPrismaPath,
    `export const ensureSeeded = async () => {};\nexport const prisma = globalThis.__campusPhase4MockPrisma;\n`,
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

  const admACookie = makeCookie("session", "colAdmA");
  const facACookie = makeCookie("session", "facA");
  const facBCookie = makeCookie("session", "facB");
  const stuCookie = makeCookie("session", "stu1");

  try {
    // Authorization & tenant isolation
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/report", { cookie: facBCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/report.csv", { cookie: facBCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "POST", "/api/campus/leagues/lgA/finalize", { cookie: facBCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/report", { cookie: stuCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/report.csv", { cookie: stuCookie })).status, 403);
    // Regular FACULTY cannot finalize (only COLLEGE_ADMIN / GLOBAL_ADMIN)
    assert.equal((await apiReq(baseUrl, "POST", "/api/campus/leagues/lgA/finalize", { cookie: facACookie })).status, 403);

    // Live preview report includes sync freshness & excludes non-consenting student & PII
    const liveRep = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/report", { cookie: facACookie });
    assert.equal(liveRep.status, 200);
    assert.equal(liveRep.json.data.isFinalized, false);
    assert.equal(liveRep.json.data.summary.totalEnrolled, 2); // stuNoConsent excluded!
    assert.equal(liveRep.json.data.summary.freshSyncedCount, 1);
    assert.equal(liveRep.json.data.summary.neverSyncedCount, 1);
    const liveStr = liveRep.text;
    assert.ok(!liveStr.includes("SECRET_ROLL_"));
    assert.ok(!liveStr.includes("SECRET_DEPT_"));
    assert.ok(!liveStr.includes("alice_secret@alpha.edu"));
    assert.ok(!liveStr.includes("SECRET_TOKEN"));

    // CSV export checks headers, BOM, formula injection protection, and zero PII
    const csvRes = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/report.csv", { cookie: facACookie });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get("content-type") || "", /text\/csv; charset=utf-8/i);
    assert.match(csvRes.headers.get("content-disposition") || "", /attachment; filename="alpha-pilot-final-report\.csv"/);
    assert.equal(csvRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(csvRes.rawBytes[0], 0xef);
    assert.equal(csvRes.rawBytes[1], 0xbb);
    assert.equal(csvRes.rawBytes[2], 0xbf);
    assert.ok(csvRes.text.startsWith("\uFEFFRank,Student Name,GitHub Username"));
    assert.ok(csvRes.text.includes(`"'=HYPERLINK(""x""), Alice"`));
    assert.ok(!csvRes.text.includes("SECRET_ROLL_"));
    assert.ok(!csvRes.text.includes("alice_secret@alpha.edu"));

    // Finalize standings snapshot (COLLEGE_ADMIN, explicit early finalization since test endAt is in future)
    const finRes = await apiReq(baseUrl, "POST", "/api/campus/leagues/lgA/finalize", {
      cookie: admACookie,
      body: { confirmEarlyFinalize: true },
    });
    assert.equal(finRes.status, 201);
    assert.equal(finRes.json.data.isFinalized, true);
    assert.equal(finRes.json.data.league.status, "COMPLETED");
    assert.equal(finRes.json.data.summary.totalPoints, 10);

    // Duplicate finalization rejected
    const dupFin = await apiReq(baseUrl, "POST", "/api/campus/leagues/lgA/finalize", {
      cookie: admACookie,
      body: { confirmEarlyFinalize: true },
    });
    assert.equal(dupFin.status, 409);
    assert.equal(dupFin.json.error.code, "ALREADY_FINALIZED");

    // Simulate a LATER GitHub sync adding a new 10-pt merged PR for Bob
    contributions.push({
      githubNodeId: "c_after_finalize",
      userId: "stu2",
      type: "PULL_REQUEST",
      status: "MERGED",
      createdAt: new Date("2027-01-12T00:00:00.000Z"),
      repository: { ownerLogin: "ext-org" },
    });

    // Frozen report & CSV remain UNCHANGED (still 10 total pts!)
    const frozenRep = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/report", { cookie: facACookie });
    assert.equal(frozenRep.status, 200);
    assert.equal(frozenRep.json.data.isFinalized, true);
    assert.equal(frozenRep.json.data.summary.totalPoints, 10);

    // Live leaderboard STILL functions and sees the new contribution (20 total pts!)
    const liveBoard = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/leaderboard", { cookie: facACookie });
    assert.equal(liveBoard.status, 200);
    assert.equal(liveBoard.json.data.summary.totalPoints, 20);

    // Empty league reporting works cleanly
    const emptyRep = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgEmpty/report", { cookie: facACookie });
    assert.equal(emptyRep.status, 200);
    assert.equal(emptyRep.json.data.summary.totalEnrolled, 0);
    assert.equal(emptyRep.json.data.summary.participationPct, 0);
    const emptyCsv = await apiReq(baseUrl, "GET", "/api/campus/leagues/lgEmpty/report.csv", { cookie: facACookie });
    assert.equal(emptyCsv.status, 200);
    assert.equal(emptyCsv.text.trim().split(/\r?\n/).length, 1);
  } finally {
    server.close();
    delete globalThis.__campusPhase4MockPrisma;
  }
});

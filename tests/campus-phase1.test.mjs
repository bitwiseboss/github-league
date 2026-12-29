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

// ---------------------------------------------------------------------------
// 1. Isolated PostgreSQL Migration & Constraint Tests (PGlite)
// ---------------------------------------------------------------------------
test("Phase 1 migration applies cleanly on top of existing schema and preserves existing records", async () => {
  const db = new PGlite();
  try {
    const initSql = fs.readFileSync(
      path.join(ROOT, "prisma/migrations/000000000000_init/migration.sql"),
      "utf8",
    );
    const auditSql = fs.readFileSync(
      path.join(ROOT, "prisma/migrations/20261222_audit_hardening/migration.sql"),
      "utf8",
    );
    const campusSql = fs.readFileSync(
      path.join(ROOT, "prisma/migrations/20261228_campus_edition_phase1/migration.sql"),
      "utf8",
    );

    await db.exec(initSql);
    await db.exec(auditSql);

    // Seed pre-existing community, users, bounty, quest, and plan request
    await db.exec(`
      INSERT INTO "Community" ("id", "name", "memberCount") VALUES ('comm1', 'JECRC University', 1);
      INSERT INTO "User" ("id", "githubId", "username", "displayName", "avatarUrl", "accessToken", "communityId", "score", "isAdmin", "updatedAt")
        VALUES ('admin1', '1', 'bitwiseboss', 'Founder', 'https://avatars.githubusercontent.com/u/1', 'enc', 'comm1', 50, true, NOW());
      INSERT INTO "User" ("id", "githubId", "username", "displayName", "avatarUrl", "accessToken", "communityId", "score", "isAdmin", "updatedAt")
        VALUES ('facA', '2', 'faculty_a', 'Faculty A', 'https://avatars.githubusercontent.com/u/2', 'enc', 'comm1', 10, false, NOW());
      INSERT INTO "User" ("id", "githubId", "username", "displayName", "avatarUrl", "accessToken", "score", "isAdmin", "updatedAt")
        VALUES ('stu1', '3', 'student_one', 'Student One', 'https://avatars.githubusercontent.com/u/3', 'enc', 5, false, NOW());
      INSERT INTO "Bounty" ("id", "creatorId", "repoFullName", "issueUrl", "title", "description", "rewardAmount", "updatedAt")
        VALUES ('b1', 'admin1', 'org/repo', 'https://github.com/org/repo/issues/1', 'Bug', 'Fix bug desc', 50, NOW());
      INSERT INTO "PlanRequest" ("id", "userId", "email", "plan") VALUES ('pr1', 'stu1', 'stu@example.com', 'pro');
    `);

    // Apply additive Phase 1 migration
    await db.exec(campusSql);

    // Confirm existing data untouched
    const comm = await db.query(`SELECT id, name FROM "Community"`);
    assert.equal(comm.rows.length, 1);
    const bounty = await db.query(`SELECT id, "rewardAmount" FROM "Bounty"`);
    assert.equal(bounty.rows.length, 1);
    const planReq = await db.query(`SELECT id, plan FROM "PlanRequest"`);
    assert.equal(planReq.rows.length, 1);

    // Verify all 5 new Campus tables exist
    const tablesRes = await db.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('College','CampusLeague','CampusRole','LeagueInvite','LeagueEnrollment') ORDER BY table_name`,
    );
    assert.deepEqual(
      tablesRes.rows.map((r) => r.table_name),
      ["CampusLeague", "CampusRole", "College", "LeagueEnrollment", "LeagueInvite"],
    );

    // Insert College + CampusLeague with pilot defaults
    await db.exec(`
      INSERT INTO "College" ("id", "name", "slug", "allowedEmailDomains", "createdById", "updatedAt")
        VALUES ('colA', 'Alpha Engineering College', 'alpha-college', ARRAY['alpha.edu.in'], 'admin1', NOW());
      INSERT INTO "CampusLeague" ("id", "collegeId", "name", "slug", "startAt", "endAt", "createdById", "updatedAt")
        VALUES ('lgA', 'colA', 'Spring Open Source League', 'alpha-spring-2027', NOW(), NOW() + INTERVAL '30 days', 'admin1', NOW());
    `);

    const lg = await db.query(`SELECT "packageName", "priceInr", "maxStudents", "status", "paymentStatus" FROM "CampusLeague" WHERE id = 'lgA'`);
    assert.equal(lg.rows[0].packageName, "Campus League Starter");
    assert.equal(lg.rows[0].priceInr, 10000);
    assert.equal(lg.rows[0].maxStudents, 100);
    assert.equal(lg.rows[0].status, "DRAFT");
    assert.equal(lg.rows[0].paymentStatus, "PENDING");

    // Unique slug constraints
    await assert.rejects(
      () => db.exec(`INSERT INTO "College" ("id", "name", "slug", "createdById", "updatedAt") VALUES ('colA2', 'Dup', 'alpha-college', 'admin1', NOW())`),
      (err) => err.code === "23505",
    );
    await assert.rejects(
      () => db.exec(`INSERT INTO "CampusLeague" ("id", "collegeId", "name", "slug", "startAt", "endAt", "createdById", "updatedAt") VALUES ('lgA2', 'colA', 'Dup', 'alpha-spring-2027', NOW(), NOW() + INTERVAL '30 days', 'admin1', NOW())`),
      (err) => err.code === "23505",
    );

    // Unique CampusRole(collegeId, userId)
    await db.exec(`INSERT INTO "CampusRole" ("id", "collegeId", "userId", "role", "assignedById", "updatedAt") VALUES ('r1', 'colA', 'facA', 'FACULTY', 'admin1', NOW())`);
    await assert.rejects(
      () => db.exec(`INSERT INTO "CampusRole" ("id", "collegeId", "userId", "role", "assignedById", "updatedAt") VALUES ('r2', 'colA', 'facA', 'COLLEGE_ADMIN', 'admin1', NOW())`),
      (err) => err.code === "23505",
    );

    // Unique LeagueInvite(code)
    await db.exec(`INSERT INTO "LeagueInvite" ("id", "leagueId", "code", "createdById", "updatedAt") VALUES ('inv1', 'lgA', 'ALPHA2027', 'facA', NOW())`);
    await assert.rejects(
      () => db.exec(`INSERT INTO "LeagueInvite" ("id", "leagueId", "code", "createdById", "updatedAt") VALUES ('inv2', 'lgA', 'ALPHA2027', 'facA', NOW())`),
      (err) => err.code === "23505",
    );

    // Unique LeagueEnrollment(leagueId, userId) + private rollNumber/department + explicit consent default false
    await db.exec(`INSERT INTO "LeagueEnrollment" ("id", "leagueId", "userId", "inviteId", "rollNumber", "department", "updatedAt") VALUES ('en1', 'lgA', 'stu1', 'inv1', 'CS21001', 'CSE', NOW())`);
    const en = await db.query(`SELECT "consentShareWithFaculty", "rollNumber", "department" FROM "LeagueEnrollment" WHERE id = 'en1'`);
    assert.equal(en.rows[0].consentShareWithFaculty, false);
    assert.equal(en.rows[0].rollNumber, "CS21001");
    await assert.rejects(
      () => db.exec(`INSERT INTO "LeagueEnrollment" ("id", "leagueId", "userId", "updatedAt") VALUES ('en2', 'lgA', 'stu1', NOW())`),
      (err) => err.code === "23505",
    );
  } finally {
    await db.close();
  }
});

// ---------------------------------------------------------------------------
// 2. Tenant Isolation, RBAC & Global Admin API Tests (bundled Express app)
// ---------------------------------------------------------------------------
function makeCookie(name, value) {
  const signed = "s:" + signature.sign(value, TEST_SESSION_SECRET);
  return `${name}=${encodeURIComponent(signed)}`;
}

async function apiReq(baseUrl, method, urlPath, { body, cookie } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

test("Campus Phase 1 APIs enforce strict tenant isolation, faculty RBAC, and global admin access", async () => {
  const bundleDir = path.join(ROOT, "tests", ".bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  const outfile = path.join(bundleDir, "campus-phase1-app.mjs");

  const users = new Map([
    ["admin1", { id: "admin1", username: "bitwiseboss", displayName: "Founder", avatarUrl: "https://example.com/a.png", isAdmin: true, isBlocked: false, visibility: "public", score: 50, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["facA", { id: "facA", username: "faculty_a", displayName: "Faculty A", avatarUrl: "https://example.com/b.png", isAdmin: false, isBlocked: false, visibility: "public", score: 10, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["admB", { id: "admB", username: "admin_b", displayName: "College Admin B", avatarUrl: "https://example.com/c.png", isAdmin: false, isBlocked: false, visibility: "public", score: 12, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["stu1", { id: "stu1", username: "student_one", displayName: "Student", avatarUrl: "https://example.com/d.png", isAdmin: false, isBlocked: false, visibility: "public", score: 5, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
  ]);
  const colleges = new Map();
  const leagues = new Map();
  const roles = new Map(); // key: `${collegeId}:${userId}`
  let idSeq = 1;
  const nextId = (prefix) => `${prefix}_${idSeq++}`;

  const mockPrisma = {
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return users.get(where.id) || null;
        if (where.username) return [...users.values()].find((u) => u.username === where.username) || null;
        return null;
      },
      count: async () => users.size,
      findMany: async () => [...users.values()],
    },
    college: {
      create: async ({ data }) => {
        if ([...colleges.values()].some((c) => c.slug === data.slug)) {
          const e = new Error("Unique constraint failed");
          e.code = "P2002";
          throw e;
        }
        const rec = { id: nextId("col"), ...data, isActive: true, createdAt: new Date(), updatedAt: new Date() };
        colleges.set(rec.id, rec);
        return rec;
      },
      findUnique: async ({ where, include }) => {
        const rec = where.id ? colleges.get(where.id) : [...colleges.values()].find((c) => c.slug === where.slug);
        if (!rec) return null;
        if (include?._count) {
          return {
            ...rec,
            _count: {
              leagues: [...leagues.values()].filter((l) => l.collegeId === rec.id).length,
              roles: [...roles.values()].filter((r) => r.collegeId === rec.id).length,
            },
          };
        }
        return rec;
      },
      findMany: async () =>
        [...colleges.values()].map((c) => ({
          ...c,
          _count: {
            leagues: [...leagues.values()].filter((l) => l.collegeId === c.id).length,
            roles: [...roles.values()].filter((r) => r.collegeId === c.id).length,
          },
        })),
      update: async ({ where, data }) => {
        const rec = colleges.get(where.id);
        const updated = { ...rec, ...data, updatedAt: new Date() };
        colleges.set(where.id, updated);
        return updated;
      },
    },
    campusLeague: {
      create: async ({ data }) => {
        if ([...leagues.values()].some((l) => l.slug === data.slug)) {
          const e = new Error("Unique constraint failed");
          e.code = "P2002";
          throw e;
        }
        const rec = { id: nextId("lg"), ...data, createdAt: new Date(), updatedAt: new Date() };
        leagues.set(rec.id, rec);
        return rec;
      },
      findUnique: async ({ where, include }) => {
        const rec = leagues.get(where.id);
        if (!rec) return null;
        if (!include) return rec;
        const college = colleges.get(rec.collegeId);
        return {
          ...rec,
          college: college ? { id: college.id, name: college.name, slug: college.slug, allowedEmailDomains: college.allowedEmailDomains } : null,
          _count: { enrollments: 0, invites: 0 },
        };
      },
      findMany: async ({ where }) =>
        [...leagues.values()]
          .filter((l) => (!where?.collegeId || l.collegeId === where.collegeId) && (!where?.status || l.status === where.status))
          .map((l) => {
            const college = colleges.get(l.collegeId);
            return {
              ...l,
              college: college ? { id: college.id, name: college.name, slug: college.slug } : null,
              _count: { enrollments: 0, invites: 0 },
            };
          }),
      update: async ({ where, data }) => {
        const rec = leagues.get(where.id);
        const updated = { ...rec, ...data, updatedAt: new Date() };
        leagues.set(where.id, updated);
        return updated;
      },
    },
    campusRole: {
      findUnique: async ({ where }) => {
        const key = `${where.collegeId_userId.collegeId}:${where.collegeId_userId.userId}`;
        return roles.get(key) || null;
      },
      upsert: async ({ where, update, create }) => {
        const key = `${where.collegeId_userId.collegeId}:${where.collegeId_userId.userId}`;
        const existing = roles.get(key);
        if (existing) {
          const updated = { ...existing, ...update, updatedAt: new Date() };
          roles.set(key, updated);
          return { ...updated, user: users.get(updated.userId) };
        }
        const rec = { id: nextId("role"), ...create, createdAt: new Date(), updatedAt: new Date() };
        roles.set(key, rec);
        return { ...rec, user: users.get(rec.userId) };
      },
      findMany: async ({ where }) => {
        return [...roles.values()]
          .filter((r) => (!where.userId || r.userId === where.userId) && (!where.collegeId || r.collegeId === where.collegeId))
          .map((r) => ({
            ...r,
            college: {
              ...colleges.get(r.collegeId),
              _count: { leagues: 1, roles: 1 },
            },
            user: users.get(r.userId),
          }));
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
    community: { findMany: async () => [], count: async () => 0 },
    rateLimit: { deleteMany: async () => ({ count: 0 }) },
  };

  globalThis.__campusPhase1MockPrisma = mockPrisma;
  const mockPrismaPath = path.join(bundleDir, "mock-prisma-campus.mjs");
  fs.writeFileSync(
    mockPrismaPath,
    `export const ensureSeeded = async () => {};\nexport const prisma = globalThis.__campusPhase1MockPrisma;\n`,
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
          b.onResolve({ filter: /^\.\/_lib\/prisma(\.js)?$/ }, () => ({ path: mockPrismaPath }));
        },
      },
    ],
  });

  const { default: app } = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const adminCookie = makeCookie("session", "admin1");
  const facACookie = makeCookie("session", "facA");
  const admBCookie = makeCookie("session", "admB");
  const stuCookie = makeCookie("session", "stu1");

  try {
    // Unauthenticated access rejected
    assert.equal((await apiReq(baseUrl, "GET", "/api/admin/campus/colleges")).status, 401);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/my-colleges")).status, 401);

    // Non-admin blocked from founder endpoints
    assert.equal((await apiReq(baseUrl, "POST", "/api/admin/campus/colleges", { cookie: stuCookie, body: { name: "X", slug: "x-col" } })).status, 403);
    assert.equal((await apiReq(baseUrl, "POST", "/api/admin/campus/colleges", { cookie: facACookie, body: { name: "X", slug: "x-col" } })).status, 403);

    // Global admin creates College A and College B
    const colARes = await apiReq(baseUrl, "POST", "/api/admin/campus/colleges", {
      cookie: adminCookie,
      body: { name: "College A", slug: "college-a", allowedEmailDomains: ["@CollegeA.edu.in"] },
    });
    assert.equal(colARes.status, 201);
    assert.deepEqual(colARes.data.data.allowedEmailDomains, ["collegea.edu.in"]);
    const colAId = colARes.data.data.id;

    const colBRes = await apiReq(baseUrl, "POST", "/api/admin/campus/colleges", {
      cookie: adminCookie,
      body: { name: "College B", slug: "college-b" },
    });
    assert.equal(colBRes.status, 201);
    const colBId = colBRes.data.data.id;

    // Duplicate slug returns 409
    const dupCol = await apiReq(baseUrl, "POST", "/api/admin/campus/colleges", {
      cookie: adminCookie,
      body: { name: "College A Dup", slug: "college-a" },
    });
    assert.equal(dupCol.status, 409);

    // Global admin creates 30-day starter league for College A and College B
    const lgARes = await apiReq(baseUrl, "POST", `/api/admin/campus/colleges/${colAId}/leagues`, {
      cookie: adminCookie,
      body: { name: "College A Starter", slug: "college-a-pilot", startAt: "2027-01-10T00:00:00.000Z" },
    });
    assert.equal(lgARes.status, 201);
    assert.equal(lgARes.data.data.priceInr, 10000);
    assert.equal(lgARes.data.data.maxStudents, 100);
    assert.equal(lgARes.data.data.paymentStatus, "PENDING");
    const lgAId = lgARes.data.data.id;

    // Confirm manual payment
    const confirmPay = await apiReq(baseUrl, "PATCH", `/api/admin/campus/leagues/${lgAId}`, {
      cookie: adminCookie,
      body: { paymentStatus: "CONFIRMED", status: "ACTIVE", paymentNote: "UPI ref 12345" },
    });
    assert.equal(confirmPay.status, 200);
    assert.equal(confirmPay.data.data.paymentStatus, "CONFIRMED");
    assert.ok(confirmPay.data.data.paymentConfirmedAt);

    const lgBRes = await apiReq(baseUrl, "POST", `/api/admin/campus/colleges/${colBId}/leagues`, {
      cookie: adminCookie,
      body: { name: "College B Starter", slug: "college-b-pilot", startAt: "2027-01-10T00:00:00.000Z" },
    });
    assert.equal(lgBRes.status, 201);
    const lgBId = lgBRes.data.data.id;

    // Assign faculty_a to College A (FACULTY) and admin_b to College B (COLLEGE_ADMIN)
    const roleARes = await apiReq(baseUrl, "POST", `/api/admin/campus/colleges/${colAId}/roles`, {
      cookie: adminCookie,
      body: { username: "faculty_a", role: "FACULTY" },
    });
    assert.equal(roleARes.status, 201);
    const roleAId = roleARes.data.data.id;

    const roleBRes = await apiReq(baseUrl, "POST", `/api/admin/campus/colleges/${colBId}/roles`, {
      cookie: adminCookie,
      body: { username: "admin_b", role: "COLLEGE_ADMIN" },
    });
    assert.equal(roleBRes.status, 201);

    // Tenant isolation checks:
    // Faculty A can read College A & League A
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colAId}`, { cookie: facACookie })).status, 200);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colAId}/leagues`, { cookie: facACookie })).status, 200);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/leagues/${lgAId}`, { cookie: facACookie })).status, 200);

    // Faculty A BLOCKED from College B & League B
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colBId}`, { cookie: facACookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colBId}/leagues`, { cookie: facACookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/leagues/${lgBId}`, { cookie: facACookie })).status, 403);

    // Faculty A gets 403 (not 404) on non-existent league ID to avoid enumeration
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/leagues/does-not-exist`, { cookie: facACookie })).status, 403);

    // Faculty A's /my-colleges contains ONLY College A
    const facAMy = await apiReq(baseUrl, "GET", "/api/campus/my-colleges", { cookie: facACookie });
    assert.equal(facAMy.status, 200);
    assert.deepEqual(facAMy.data.data.map((c) => c.id), [colAId]);

    // College Admin B sees ONLY College B, blocked from College A
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colBId}`, { cookie: admBCookie })).status, 200);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colAId}`, { cookie: admBCookie })).status, 403);

    // Student blocked from both colleges
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colAId}`, { cookie: stuCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/leagues/${lgAId}`, { cookie: stuCookie })).status, 403);

    // Global admin can access both colleges and both leagues
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colAId}`, { cookie: adminCookie })).status, 200);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colBId}`, { cookie: adminCookie })).status, 200);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/leagues/${lgAId}`, { cookie: adminCookie })).status, 200);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/leagues/${lgBId}`, { cookie: adminCookie })).status, 200);

    // Revoke Faculty A role -> immediate 403
    const delRole = await apiReq(baseUrl, "DELETE", `/api/admin/campus/colleges/${colAId}/roles/${roleAId}`, { cookie: adminCookie });
    assert.equal(delRole.status, 204);
    assert.equal((await apiReq(baseUrl, "GET", `/api/campus/colleges/${colAId}`, { cookie: facACookie })).status, 403);

    // Existing auth route /api/health still works
    assert.equal((await apiReq(baseUrl, "GET", "/api/health")).status, 200);
  } finally {
    server.close();
    delete globalThis.__campusPhase1MockPrisma;
  }
});

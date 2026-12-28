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

function makeCookie(name, value) {
  const signed = "s:" + signature.sign(value, TEST_SESSION_SECRET);
  return `${name}=${encodeURIComponent(signed)}`;
}

async function apiReq(baseUrl, method, urlPath, { body, cookie, redirect = "manual" } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    redirect,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, data: json };
}

test("Phase 2: invitations, consent enrollment, atomicity, email-domain restrictions, RBAC, and OAuth returnTo", async () => {
  const bundleDir = path.join(ROOT, "tests", ".bundle");
  fs.mkdirSync(bundleDir, { recursive: true });
  const outfile = path.join(bundleDir, "campus-phase2-app.mjs");

  const users = new Map([
    ["admin1", { id: "admin1", username: "bitwiseboss", displayName: "Founder", email: "founder@githubleague.dev", avatarUrl: "https://example.com/a.png", isAdmin: true, isBlocked: false, visibility: "public", score: 50, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["facA", { id: "facA", username: "faculty_a", displayName: "Faculty A", email: "fac@alpha.edu.in", avatarUrl: "https://example.com/b.png", isAdmin: false, isBlocked: false, visibility: "public", score: 10, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["facB", { id: "facB", username: "faculty_b", displayName: "Faculty B", email: "fac@beta.edu.in", avatarUrl: "https://example.com/c.png", isAdmin: false, isBlocked: false, visibility: "public", score: 10, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["stuOk1", { id: "stuOk1", username: "stu_ok1", displayName: "Alice", email: "alice@alpha.edu.in", avatarUrl: "https://example.com/d.png", isAdmin: false, isBlocked: false, visibility: "public", score: 0, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["stuOk2", { id: "stuOk2", username: "stu_ok2", displayName: "Bob", email: "bob@alpha.edu.in", avatarUrl: "https://example.com/e.png", isAdmin: false, isBlocked: false, visibility: "public", score: 0, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["stuOk3", { id: "stuOk3", username: "stu_ok3", displayName: "Charlie", email: "charlie@alpha.edu.in", avatarUrl: "https://example.com/f.png", isAdmin: false, isBlocked: false, visibility: "public", score: 0, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["stuBadDomain", { id: "stuBadDomain", username: "stu_bad", displayName: "Mallory", email: "mallory@gmail.com", avatarUrl: "https://example.com/g.png", isAdmin: false, isBlocked: false, visibility: "public", score: 0, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
    ["stuNoEmail", { id: "stuNoEmail", username: "stu_noemail", displayName: "NoEmail", email: null, avatarUrl: "https://example.com/h.png", isAdmin: false, isBlocked: false, visibility: "public", score: 0, plan: "free", skills: [], openToWork: false, profileViews: 0, createdAt: new Date() }],
  ]);

  const colleges = new Map([
    ["colA", { id: "colA", name: "Alpha Engineering College", slug: "alpha-college", city: "Jaipur", allowedEmailDomains: ["alpha.edu.in"], isActive: true, createdById: "admin1", createdAt: new Date(), updatedAt: new Date() }],
    ["colB", { id: "colB", name: "Beta Tech University", slug: "beta-tech", city: "Delhi", allowedEmailDomains: [], isActive: true, createdById: "admin1", createdAt: new Date(), updatedAt: new Date() }],
  ]);

  const leagues = new Map([
    ["lgA", { id: "lgA", collegeId: "colA", name: "Alpha 30-Day Pilot", slug: "alpha-pilot", description: "Campus League Pilot", packageName: "Campus League Starter", priceInr: 10000, maxStudents: 100, startAt: new Date(Date.now() - 86400_000), endAt: new Date(Date.now() + 29 * 86400_000), status: "ACTIVE", paymentStatus: "CONFIRMED", createdById: "admin1", createdAt: new Date(), updatedAt: new Date() }],
    ["lgDraft", { id: "lgDraft", collegeId: "colA", name: "Alpha Draft League", slug: "alpha-draft", description: null, packageName: "Campus League Starter", priceInr: 10000, maxStudents: 100, startAt: new Date(Date.now() + 86400_000), endAt: new Date(Date.now() + 31 * 86400_000), status: "DRAFT", paymentStatus: "PENDING", createdById: "admin1", createdAt: new Date(), updatedAt: new Date() }],
    ["lgB", { id: "lgB", collegeId: "colB", name: "Beta 30-Day Pilot", slug: "beta-pilot", description: null, packageName: "Campus League Starter", priceInr: 10000, maxStudents: 100, startAt: new Date(Date.now() - 86400_000), endAt: new Date(Date.now() + 29 * 86400_000), status: "ACTIVE", paymentStatus: "CONFIRMED", createdById: "admin1", createdAt: new Date(), updatedAt: new Date() }],
  ]);

  const roles = new Map([
    ["colA:facA", { id: "rA", collegeId: "colA", userId: "facA", role: "FACULTY" }],
    ["colB:facB", { id: "rB", collegeId: "colB", userId: "facB", role: "COLLEGE_ADMIN" }],
  ]);

  const invites = new Map();
  const enrollments = new Map();
  let idSeq = 1;
  const nextId = (p) => `${p}_${idSeq++}`;

  const hydrateInvite = (inv) => {
    const league = leagues.get(inv.leagueId);
    const college = colleges.get(league.collegeId);
    const seatsUsed = [...enrollments.values()].filter((e) => e.leagueId === league.id && e.isActive).length;
    return {
      ...inv,
      league: {
        ...league,
        college: { ...college },
        _count: { enrollments: seatsUsed },
      },
      createdBy: users.get(inv.createdById),
      _count: { enrollments: [...enrollments.values()].filter((e) => e.inviteId === inv.id).length },
    };
  };

  const rateLimits = new Map();
  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    $queryRaw: async (_strings, key, nextReset) => {
      const prev = rateLimits.get(key);
      const count = prev && prev.resetAt > new Date() ? prev.count + 1 : 1;
      const resetAt = new Date(nextReset);
      rateLimits.set(key, { count, resetAt });
      return [{ count, resetAt }];
    },
    user: {
      findUnique: async ({ where }) => users.get(where.id) || null,
    },
    college: {
      findUnique: async ({ where }) => colleges.get(where.id) || null,
    },
    campusLeague: {
      findUnique: async ({ where }) => leagues.get(where.id) || null,
    },
    campusRole: {
      findUnique: async ({ where }) => roles.get(`${where.collegeId_userId.collegeId}:${where.collegeId_userId.userId}`) || null,
    },
    leagueInvite: {
      create: async ({ data }) => {
        const rec = { id: nextId("inv"), usesCount: 0, isActive: true, createdAt: new Date(), updatedAt: new Date(), ...data };
        invites.set(rec.id, rec);
        return hydrateInvite(rec);
      },
      findUnique: async ({ where }) => {
        const rec = where.id
          ? invites.get(where.id)
          : [...invites.values()].find((i) => i.code === where.code);
        return rec ? hydrateInvite(rec) : null;
      },
      findUniqueOrThrow: async ({ where }) => hydrateInvite(invites.get(where.id)),
      findMany: async ({ where }) =>
        [...invites.values()].filter((i) => i.leagueId === where.leagueId).map(hydrateInvite),
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [k, v] of invites.entries()) {
          if (where.id && v.id !== where.id) continue;
          if (where.leagueId && v.leagueId !== where.leagueId) continue;
          if (where.isActive !== undefined && v.isActive !== where.isActive) continue;
          if (where.usesCount?.lt !== undefined && !(v.usesCount < where.usesCount.lt)) continue;
          const next = { ...v, updatedAt: new Date() };
          if (data.isActive !== undefined) next.isActive = data.isActive;
          if (data.usesCount?.increment) next.usesCount += data.usesCount.increment;
          invites.set(k, next);
          count += 1;
        }
        return { count };
      },
    },
    leagueEnrollment: {
      findUnique: async ({ where }) =>
        enrollments.get(`${where.leagueId_userId.leagueId}:${where.leagueId_userId.userId}`) || null,
      count: async ({ where }) =>
        [...enrollments.values()].filter((e) => e.leagueId === where.leagueId && (!where.isActive || e.isActive)).length,
      create: async ({ data, select }) => {
        const key = `${data.leagueId}:${data.userId}`;
        if (enrollments.has(key)) {
          const e = new Error("Unique constraint failed");
          e.code = "P2002";
          throw e;
        }
        const rec = { id: nextId("enr"), isActive: true, enrolledAt: new Date(), updatedAt: new Date(), ...data };
        enrollments.set(key, rec);
        const league = leagues.get(rec.leagueId);
        const full = {
          ...rec,
          league: { ...league, college: { name: colleges.get(league.collegeId).name, slug: colleges.get(league.collegeId).slug } },
        };
        if (!select) return full;
        const out = {};
        for (const k of Object.keys(select)) {
          if (select[k]) out[k] = full[k];
        }
        return out;
      },
    },
    rateLimit: { deleteMany: async () => ({ count: 0 }) },
  };

  globalThis.__campusPhase2MockPrisma = mockPrisma;
  const mockPrismaPath = path.join(bundleDir, "mock-prisma-campus-p2.mjs");
  fs.writeFileSync(
    mockPrismaPath,
    `export const ensureSeeded = async () => {};\nexport const prisma = globalThis.__campusPhase2MockPrisma;\n`,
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
  const stuOk1Cookie = makeCookie("session", "stuOk1");
  const stuOk2Cookie = makeCookie("session", "stuOk2");
  const stuOk3Cookie = makeCookie("session", "stuOk3");
  const stuBadCookie = makeCookie("session", "stuBadDomain");
  const stuNoEmailCookie = makeCookie("session", "stuNoEmail");

  try {
    // 8 & 9: Unauthorized faculty / student / cross-college access blocked
    assert.equal((await apiReq(baseUrl, "POST", "/api/campus/leagues/lgA/invites", { cookie: stuOk1Cookie, body: { label: "Hack" } })).status, 403);
    assert.equal((await apiReq(baseUrl, "GET", "/api/campus/leagues/lgA/invites", { cookie: facBCookie })).status, 403);
    assert.equal((await apiReq(baseUrl, "POST", "/api/campus/leagues/lgB/invites", { cookie: facACookie, body: { label: "Cross" } })).status, 403);

    // Faculty A creates valid invite (maxUses = 2)
    const createOk = await apiReq(baseUrl, "POST", "/api/campus/leagues/lgA/invites", {
      cookie: facACookie,
      body: { label: "Batch A", maxUses: 2, expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString() },
    });
    assert.equal(createOk.status, 201);
    const codeOk = createOk.data.data.code;
    assert.ok(codeOk.length >= 16, "Invite code must be cryptographically strong");

    // Cross-college revoke attempt fails cleanly
    assert.equal(
      (await apiReq(baseUrl, "PATCH", `/api/campus/leagues/lgB/invites/${createOk.data.data.id}/revoke`, { cookie: facBCookie })).status,
      404,
    );

    // 1. Public preview exposes non-PII metadata only
    const preview = await apiReq(baseUrl, "GET", `/api/campus/invites/${codeOk}`);
    assert.equal(preview.status, 200);
    assert.equal(preview.data.data.valid, true);
    assert.equal(preview.data.data.college.name, "Alpha Engineering College");
    assert.equal(preview.data.data.league.name, "Alpha 30-Day Pilot");
    assert.equal(preview.data.data.college.contactEmail, undefined);
    assert.equal(preview.data.data.league.paymentNote, undefined);

    // 7. Missing consent rejected
    const noConsent = await apiReq(baseUrl, "POST", `/api/campus/invites/${codeOk}/join`, {
      cookie: stuOk1Cookie,
      body: { rollNumber: "CS001", department: "CSE", consentShareWithFaculty: false },
    });
    assert.equal(noConsent.status, 400);

    // 6. Invalid email domain & missing email rejected
    const badDomain = await apiReq(baseUrl, "POST", `/api/campus/invites/${codeOk}/join`, {
      cookie: stuBadCookie,
      body: { consentShareWithFaculty: true },
    });
    assert.equal(badDomain.status, 403);
    assert.equal(badDomain.data.error.code, "INVALID_EMAIL_DOMAIN");

    const noEmail = await apiReq(baseUrl, "POST", `/api/campus/invites/${codeOk}/join`, {
      cookie: stuNoEmailCookie,
      body: { consentShareWithFaculty: true },
    });
    assert.equal(noEmail.status, 403);
    assert.equal(noEmail.data.error.code, "INVALID_EMAIL_DOMAIN");

    // 1. Valid enrollment succeeds & stores explicit consent
    const join1 = await apiReq(baseUrl, "POST", `/api/campus/invites/${codeOk}/join`, {
      cookie: stuOk1Cookie,
      body: { rollNumber: "CS21001", department: "CSE", consentShareWithFaculty: true },
    });
    assert.equal(join1.status, 201);
    assert.equal(join1.data.data.consentShareWithFaculty, true);
    assert.ok(join1.data.data.consentAt);
    // Private rollNumber/department not echoed unnecessarily
    assert.equal(join1.data.data.rollNumber, undefined);
    assert.equal(join1.data.data.department, undefined);
    // Verify stored privately in DB
    const storedEnr = enrollments.get("lgA:stuOk1");
    assert.equal(storedEnr.rollNumber, "CS21001");
    assert.equal(storedEnr.department, "CSE");

    // 5. Duplicate enrollment rejected
    const dupJoin = await apiReq(baseUrl, "POST", `/api/campus/invites/${codeOk}/join`, {
      cookie: stuOk1Cookie,
      body: { consentShareWithFaculty: true },
    });
    assert.equal(dupJoin.status, 409);
    assert.equal(dupJoin.data.error.code, "ALREADY_ENROLLED");

    // 4. Max-use invitation enforced atomically under concurrent requests
    const [r2, r3] = await Promise.all([
      apiReq(baseUrl, "POST", `/api/campus/invites/${codeOk}/join`, {
        cookie: stuOk2Cookie,
        body: { consentShareWithFaculty: true },
      }),
      apiReq(baseUrl, "POST", `/api/campus/invites/${codeOk}/join`, {
        cookie: stuOk3Cookie,
        body: { consentShareWithFaculty: true },
      }),
    ]);
    const statuses = [r2.status, r3.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409], "Exactly one concurrent join should take the final seat");

    // 2. Expired invitation rejected (seed directly)
    invites.set("inv_exp", {
      id: "inv_exp",
      leagueId: "lgA",
      code: "EXPIRED_CODE_123",
      label: "Expired",
      createdById: "facA",
      maxUses: null,
      usesCount: 0,
      expiresAt: new Date(Date.now() - 3600_000),
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const expPreview = await apiReq(baseUrl, "GET", "/api/campus/invites/EXPIRED_CODE_123");
    assert.equal(expPreview.data.data.valid, false);
    assert.equal(expPreview.data.data.reason, "INVITE_EXPIRED");
    const expJoin = await apiReq(baseUrl, "POST", "/api/campus/invites/EXPIRED_CODE_123/join", {
      cookie: stuOk3Cookie,
      body: { consentShareWithFaculty: true },
    });
    assert.equal(expJoin.status, 400);
    assert.equal(expJoin.data.error.code, "INVITE_EXPIRED");

    // 3. Revoked invitation rejected
    const revRes = await apiReq(baseUrl, "POST", "/api/campus/leagues/lgA/invites", {
      cookie: facACookie,
      body: { label: "To Revoke" },
    });
    assert.equal(revRes.status, 201);
    const revId = revRes.data.data.id;
    const revCode = revRes.data.data.code;
    assert.equal((await apiReq(baseUrl, "PATCH", `/api/campus/leagues/lgA/invites/${revId}/revoke`, { cookie: facACookie })).status, 200);
    const revJoin = await apiReq(baseUrl, "POST", `/api/campus/invites/${revCode}/join`, {
      cookie: stuOk3Cookie,
      body: { consentShareWithFaculty: true },
    });
    assert.equal(revJoin.status, 400);
    assert.equal(revJoin.data.error.code, "INVITE_REVOKED");

    // Inactive (DRAFT) league blocks enrollment
    const draftInv = await apiReq(baseUrl, "POST", "/api/campus/leagues/lgDraft/invites", {
      cookie: facACookie,
      body: { label: "Draft Invite" },
    });
    assert.equal(draftInv.status, 201);
    const draftJoin = await apiReq(baseUrl, "POST", `/api/campus/invites/${draftInv.data.data.code}/join`, {
      cookie: stuOk3Cookie,
      body: { consentShareWithFaculty: true },
    });
    assert.equal(draftJoin.status, 403);
    assert.equal(draftJoin.data.error.code, "LEAGUE_INACTIVE");

    // 10. Existing GitHub OAuth flow + safe returnTo cookie (and open-redirect rejected)
    const oauthValid = await apiReq(baseUrl, "GET", `/api/auth/github?returnTo=${encodeURIComponent(`/join/${codeOk}`)}`);
    assert.equal(oauthValid.status, 302);
    assert.match(oauthValid.headers.get("location") || "", /^https:\/\/github\.com\/login\/oauth\/authorize/);
    assert.match(oauthValid.headers.get("set-cookie") || "", /oauth_return_to=/);

    const oauthEvil = await apiReq(baseUrl, "GET", `/api/auth/github?returnTo=${encodeURIComponent("https://evil.com/phish")}`);
    assert.equal(oauthEvil.status, 302);
    assert.doesNotMatch(oauthEvil.headers.get("set-cookie") || "", /oauth_return_to=s%3A/);
  } finally {
    server.close();
    delete globalThis.__campusPhase2MockPrisma;
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execSync } from "node:child_process";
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
test("Database migration preserves existing data and enforces new constraints in PostgreSQL", async () => {
  const db = new PGlite();

  // Generate baseline DDL for commit 56e6b3f schema cleanly
  const oldSchema = execSync("git show 56e6b3f:prisma/schema.prisma", { cwd: ROOT });
  const tmpOld = path.join(ROOT, "tests", ".tmp_old.prisma");
  fs.writeFileSync(tmpOld, oldSchema);
  let baselineSql;
  try {
    baselineSql = execSync(
      `npx prisma migrate diff --from-empty --to-schema-datamodel "${tmpOld}" --script`,
      { cwd: ROOT },
    ).toString();
  } finally {
    if (fs.existsSync(tmpOld)) fs.unlinkSync(tmpOld);
  }

  await db.exec(baselineSql);

  // Seed pre-migration user, community, and contribution
  await db.exec(`
    INSERT INTO "Community" ("id", "name", "memberCount") VALUES ('c1', 'JECRC University', 1);
    INSERT INTO "User" ("id", "githubId", "username", "displayName", "avatarUrl", "accessToken", "communityId", "score", "updatedAt")
      VALUES ('u1', '1001', 'bitwiseboss', 'Bitwise Boss', 'https://avatars.githubusercontent.com/u/1', 'enc', 'c1', 25, NOW());
    INSERT INTO "User" ("id", "githubId", "username", "displayName", "avatarUrl", "accessToken", "communityId", "score", "updatedAt")
      VALUES ('u2', '1002', 'alice', 'Alice Dev', 'https://avatars.githubusercontent.com/u/2', 'enc', 'c1', 10, NOW());
    INSERT INTO "CommunityMessage" ("id", "communityId", "userId", "channel", "text")
      VALUES ('m1', 'c1', 'u1', 'general', 'Hello league');
  `);

  // Apply the audit hardening migration
  const migrationSql = fs.readFileSync(
    path.join(ROOT, "prisma/migrations/20261222_audit_hardening/migration.sql"),
    "utf8",
  );
  await db.exec(migrationSql);

  // Verify existing user data survived with safe defaults
  const usersRes = await db.query(`SELECT id, username, score, plan, "openToWork", "profileViews" FROM "User" ORDER BY id`);
  assert.equal(usersRes.rows.length, 2);
  assert.equal(usersRes.rows[0].username, "bitwiseboss");
  assert.equal(usersRes.rows[0].score, 25);
  assert.equal(usersRes.rows[0].plan, "free");
  assert.equal(usersRes.rows[0].openToWork, false);
  assert.equal(usersRes.rows[0].profileViews, 0);

  // Verify unique constraint on BountyClaim(bountyId, claimantId)
  await db.exec(`
    INSERT INTO "Bounty" ("id", "creatorId", "repoFullName", "issueUrl", "title", "description", "rewardAmount", "updatedAt")
      VALUES ('b1', 'u1', 'org/repo', 'https://github.com/org/repo/issues/1', 'Fix bug', 'Fix this issue', 50, NOW());
    INSERT INTO "BountyClaim" ("id", "bountyId", "claimantId", "prUrl", "updatedAt")
      VALUES ('bc1', 'b1', 'u2', 'https://github.com/org/repo/pull/2', NOW());
  `);
  await assert.rejects(
    () =>
      db.exec(`
        INSERT INTO "BountyClaim" ("id", "bountyId", "claimantId", "prUrl", "updatedAt")
          VALUES ('bc2', 'b1', 'u2', 'https://github.com/org/repo/pull/3', NOW());
      `),
    (err) => err.code === "23505",
  );

  // Verify unique constraint on CommunityMessageReaction(messageId, userId)
  await db.exec(`
    INSERT INTO "CommunityMessageReaction" ("id", "messageId", "userId") VALUES ('r1', 'm1', 'u2');
  `);
  await assert.rejects(
    () => db.exec(`INSERT INTO "CommunityMessageReaction" ("id", "messageId", "userId") VALUES ('r2', 'm1', 'u2');`),
    (err) => err.code === "23505",
  );

  // Verify unique constraint on QuestCompletion(userId, questId)
  await db.exec(`
    INSERT INTO "QuestCompletion" ("id", "userId", "questId", "pointsAwarded") VALUES ('q1', 'u1', 'q-merger', 30);
  `);
  await assert.rejects(
    () => db.exec(`INSERT INTO "QuestCompletion" ("id", "userId", "questId", "pointsAwarded") VALUES ('q2', 'u1', 'q-merger', 30);`),
    (err) => err.code === "23505",
  );

  // Verify atomic RateLimit SQL handles concurrent first-inserts and window increments cleanly
  const now = new Date();
  const nextReset = new Date(now.getTime() + 60_000);
  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      db.query(
        `INSERT INTO "RateLimit" ("key", "count", "resetAt")
         VALUES ($1, 1, $2)
         ON CONFLICT ("key") DO UPDATE SET
           "count" = CASE WHEN "RateLimit"."resetAt" <= $3 THEN 1 ELSE "RateLimit"."count" + 1 END,
           "resetAt" = CASE WHEN "RateLimit"."resetAt" <= $3 THEN $2 ELSE "RateLimit"."resetAt" END
         RETURNING "count", "resetAt"`,
        ["concurrent:key", nextReset.toISOString(), now.toISOString()],
      ),
    ),
  );
  const counts = results.map((r) => r.rows[0].count).sort((a, b) => a - b);
  assert.deepEqual(counts, [1, 2, 3, 4, 5]);

  await db.close();
});

test("Full migration chain (000000000000_init -> 20261222_audit_hardening) recreates current Prisma schema cleanly", async () => {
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
    await db.exec(initSql);
    await db.exec(auditSql);

    const tablesRes = await db.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    assert.deepEqual(
      tablesRes.rows.map((r) => r.table_name),
      [
        "Bounty",
        "BountyClaim",
        "Community",
        "CommunityMessage",
        "CommunityMessageReaction",
        "Contribution",
        "Notification",
        "OutreachMessage",
        "PlanRequest",
        "QuestCompletion",
        "RateLimit",
        "Repository",
        "ScoringRule",
        "SyncLog",
        "User",
      ],
    );

    const userColsRes = await db.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'User'`,
    );
    for (const col of ["headline", "openToWork", "plan", "profileViews", "skills", "sponsorUrl"]) {
      assert.ok(userColsRes.rows.some((r) => r.column_name === col), `Missing column ${col}`);
    }

    const lockToml = fs.readFileSync(path.join(ROOT, "prisma/migrations/migration_lock.toml"), "utf8");
    assert.match(lockToml, /provider = "postgresql"/);
  } finally {
    await db.close();
  }
});

// ---------------------------------------------------------------------------
// 2. Build isolated bundle for Express API & Validators
// ---------------------------------------------------------------------------
const bundleDir = path.join(ROOT, "tests", ".bundle");
fs.mkdirSync(bundleDir, { recursive: true });

await build({
  entryPoints: [
    path.join(ROOT, "api/_lib/validators.ts"),
    path.join(ROOT, "api/_lib/crypto.ts"),
  ],
  outdir: bundleDir,
  bundle: false,
  platform: "node",
  format: "esm",
  outExtension: { ".js": ".mjs" },
});

const validatorsMod = await import(pathToFileURL(path.join(bundleDir, "validators.mjs")).href);
const cryptoMod = await import(pathToFileURL(path.join(bundleDir, "crypto.mjs")).href);

test("Validators block XSS URLs, non-GitHub bounty links, and query injection", () => {
  assert.equal(validatorsMod.isSafeHttpsUrl("https://github.com/sponsors/bitwiseboss"), true);
  assert.equal(validatorsMod.isSafeHttpsUrl("javascript:alert(1)"), false);
  assert.equal(validatorsMod.isSafeHttpsUrl("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(validatorsMod.isSafeHttpsUrl("http://insecure.example.com"), false);

  assert.deepEqual(
    validatorsMod.parseGitHubIssueUrl("https://github.com/owner/repo/issues/42/"),
    {
      repoFullName: "owner/repo",
      number: 42,
      normalizedUrl: "https://github.com/owner/repo/issues/42",
    },
  );
  assert.equal(validatorsMod.parseGitHubIssueUrl("https://evil.com/owner/repo/issues/42"), null);
  assert.equal(validatorsMod.parseGitHubIssueUrl("https://github.com/owner/repo/pull/42"), null);

  assert.deepEqual(
    validatorsMod.parseGitHubPrUrl("https://github.com/owner/repo/pull/99"),
    {
      repoFullName: "owner/repo",
      number: 99,
      normalizedUrl: "https://github.com/owner/repo/pull/99",
    },
  );
  assert.equal(validatorsMod.parseGitHubPrUrl("https://github.com/owner/repo/issues/99"), null);

  assert.equal(validatorsMod.normalizeDiscoverLanguage("c++"), "C++");
  assert.throws(() => validatorsMod.normalizeDiscoverLanguage("TypeScript org:evil"));

  assert.equal(validatorsMod.isAllowedOrigin("https://github-league-delta.vercel.app", "https://github-league-delta.vercel.app"), true);
  assert.equal(validatorsMod.isAllowedOrigin("https://evil.example.com", "https://github-league-delta.vercel.app"), false);

  assert.equal(validatorsMod.isBotUserAgent("curl/8.0"), true);
  assert.equal(validatorsMod.isBotUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0"), false);
});

test("Crypto secret helpers fail safely in production when secrets are missing", () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSession = process.env.SESSION_SECRET;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.SESSION_SECRET;
    assert.throws(() => cryptoMod.getSessionSecret(), /SESSION_SECRET/);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    process.env.SESSION_SECRET = prevSession;
  }

  const cipher = cryptoMod.encrypt("gho_real_token");
  assert.equal(cryptoMod.decrypt(cipher), "gho_real_token");
});

// ---------------------------------------------------------------------------
// 3. Isolated In-Memory Prisma Store + Full Express Integration Suite
// ---------------------------------------------------------------------------
function createIsolatedPrisma() {
  let idSeq = 1;
  const nextId = (p) => `${p}_${idSeq++}`;

  const state = {
    communities: [
      { id: "comm_1", name: "JECRC University", description: "Jaipur", memberCount: 3, createdAt: new Date("2026-01-01") },
      { id: "comm_2", name: "IIT Delhi", description: "Delhi", memberCount: 1, createdAt: new Date("2026-01-02") },
    ],
    users: [
      {
        id: "user_admin",
        githubId: "1",
        username: "bitwiseboss",
        displayName: "Bitwise Boss",
        avatarUrl: "https://avatars.githubusercontent.com/u/1",
        email: "boss@example.com",
        accessToken: "enc",
        bio: "Admin",
        headline: "Platform Maintainer",
        skills: ["TypeScript", "React"],
        openToWork: false,
        sponsorUrl: null,
        plan: "recruiter",
        profileViews: 5,
        communityId: "comm_1",
        score: 40,
        isAdmin: true,
        isBlocked: false,
        visibility: "public",
        createdAt: new Date("2026-01-01"),
        updatedAt: new Date("2026-01-01"),
      },
      {
        id: "user_dev",
        githubId: "2",
        username: "devbuilder",
        displayName: "Dev Builder",
        avatarUrl: "https://avatars.githubusercontent.com/u/2",
        email: "dev@example.com",
        accessToken: "enc",
        bio: "OSS contributor",
        headline: "C++ & React Dev",
        skills: ["C++", "React"],
        openToWork: true,
        sponsorUrl: "https://github.com/sponsors/devbuilder",
        plan: "pro",
        profileViews: 10,
        communityId: "comm_1",
        score: 30,
        isAdmin: false,
        isBlocked: false,
        visibility: "public",
        createdAt: new Date("2026-01-02"),
        updatedAt: new Date("2026-01-02"),
      },
      {
        id: "user_closed",
        githubId: "3",
        username: "privateconsent",
        displayName: "Closed Outreach",
        avatarUrl: "https://avatars.githubusercontent.com/u/3",
        email: "closed@example.com",
        accessToken: "enc",
        bio: "Not open to work",
        headline: "Systems Dev",
        skills: ["Rust"],
        openToWork: false,
        sponsorUrl: null,
        plan: "free",
        profileViews: 0,
        communityId: "comm_2",
        score: 15,
        isAdmin: false,
        isBlocked: false,
        visibility: "public",
        createdAt: new Date("2026-01-03"),
        updatedAt: new Date("2026-01-03"),
      },
      {
        id: "user_blocked",
        githubId: "4",
        username: "spammer",
        displayName: "Blocked User",
        avatarUrl: "https://avatars.githubusercontent.com/u/4",
        email: "spam@example.com",
        accessToken: "enc",
        bio: "",
        headline: null,
        skills: [],
        openToWork: false,
        sponsorUrl: null,
        plan: "free",
        profileViews: 0,
        communityId: "comm_1",
        score: 999,
        isAdmin: false,
        isBlocked: true,
        visibility: "public",
        createdAt: new Date("2026-01-04"),
        updatedAt: new Date("2026-01-04"),
      },
    ],
    repositories: [{ id: "repo_1", fullName: "org/oss", url: "https://github.com/org/oss", ownerLogin: "org", createdAt: new Date() }],
    contributions: [
      { id: "c_1", githubNodeId: "n1", userId: "user_dev", repositoryId: "repo_1", type: "PULL_REQUEST", status: "MERGED", title: "PR 1", url: "https://github.com/org/oss/pull/1", points: 10, createdAt: new Date(), syncedAt: new Date() },
      { id: "c_2", githubNodeId: "n2", userId: "user_dev", repositoryId: "repo_1", type: "PULL_REQUEST", status: "MERGED", title: "PR 2", url: "https://github.com/org/oss/pull/2", points: 10, createdAt: new Date(), syncedAt: new Date() },
      { id: "c_3", githubNodeId: "n3", userId: "user_dev", repositoryId: "repo_1", type: "PULL_REQUEST", status: "MERGED", title: "PR 3", url: "https://github.com/org/oss/pull/3", points: 10, createdAt: new Date(), syncedAt: new Date() },
    ],
    scoringRules: [
      { id: "sr1", contributionType: "PULL_REQUEST", status: "MERGED", points: 10 },
      { id: "sr2", contributionType: "ISSUE", status: "CLOSED", points: 3 },
      { id: "sr3", contributionType: "REVIEW", status: "MERGED", points: 2 },
    ],
    notifications: [],
    syncLogs: [],
    messages: [
      { id: "msg_1", communityId: "comm_1", userId: "user_admin", channel: "general", text: "Welcome!", reactions: 0, createdAt: new Date() },
    ],
    messageReactions: [],
    bounties: [],
    bountyClaims: [],
    outreachMessages: [],
    planRequests: [],
    questCompletions: [],
    rateLimits: new Map(),
  };

  const matches = (row, where = {}) => {
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === "OR" && Array.isArray(v)) {
        if (!v.some((sub) => matches(row, sub))) return false;
        continue;
      }
      if (v && typeof v === "object" && !(v instanceof Date)) {
        if ("gt" in v && !(row[k] > v.gt)) return false;
        if ("gte" in v && !(row[k] >= v.gte)) return false;
        if ("not" in v && row[k] === v.not) return false;
        if ("in" in v && (!Array.isArray(v.in) || !v.in.includes(row[k]))) return false;
        if ("contains" in v && !String(row[k] || "").toLowerCase().includes(String(v.contains).toLowerCase())) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  };

  const attachUser = (u, include) => {
    if (!u) return null;
    const out = { ...u };
    if (include?.community) out.community = state.communities.find((c) => c.id === u.communityId) || null;
    if (include?._count?.select?.contributions) {
      out._count = { contributions: state.contributions.filter((c) => c.userId === u.id).length };
    }
    return out;
  };

  const attachBounty = (b, include) => {
    if (!b) return null;
    const out = { ...b };
    if (include?.creator) out.creator = state.users.find((u) => u.id === b.creatorId);
    if (include?.claims) {
      out.claims = state.bountyClaims
        .filter((c) => c.bountyId === b.id)
        .map((c) => ({ ...c, claimant: state.users.find((u) => u.id === c.claimantId) }));
    }
    return out;
  };

  let txQueue = Promise.resolve();
  const db = {
    async $transaction(fn) {
      if (Array.isArray(fn)) return Promise.all(fn);
      // Serialize interactive transactions like PostgreSQL row locks & rollback on error
      const run = txQueue.then(async () => {
        const snap = {
          bounties: state.bounties.map((b) => ({ ...b })),
          bountyClaims: state.bountyClaims.map((c) => ({ ...c })),
          notifications: state.notifications.map((n) => ({ ...n })),
        };
        try {
          return await fn(db);
        } catch (err) {
          state.bounties = snap.bounties;
          state.bountyClaims = snap.bountyClaims;
          state.notifications = snap.notifications;
          throw err;
        }
      });
      txQueue = run.catch(() => {});
      return run;
    },
    scoringRule: {
      count: async () => state.scoringRules.length,
      findMany: async () => [...state.scoringRules],
      createMany: async ({ data }) => {
        state.scoringRules.push(...data);
        return { count: data.length };
      },
      upsert: async ({ where, update, create }) => {
        const idx = state.scoringRules.findIndex(
          (r) =>
            r.contributionType === where.contributionType_status.contributionType &&
            r.status === where.contributionType_status.status,
        );
        if (idx >= 0) {
          state.scoringRules[idx] = { ...state.scoringRules[idx], ...update };
          return state.scoringRules[idx];
        }
        const rec = { id: nextId("sr"), ...create };
        state.scoringRules.push(rec);
        return rec;
      },
    },
    community: {
      count: async () => state.communities.length,
      createMany: async ({ data }) => ({ count: data.length }),
      findUnique: async ({ where }) => state.communities.find((c) => c.id === where.id || c.name === where.name) || null,
      findMany: async () =>
        state.communities.map((c) => ({
          ...c,
          users: state.users.filter((u) => u.communityId === c.id && !u.isBlocked),
        })),
      create: async ({ data }) => {
        const c = { id: nextId("comm"), memberCount: 0, createdAt: new Date(), ...data };
        state.communities.push(c);
        return c;
      },
      update: async ({ where, data }) => {
        const c = state.communities.find((x) => x.id === where.id);
        Object.assign(c, data);
        return c;
      },
      upsert: async ({ where, create }) => {
        let c = state.communities.find((x) => x.name === where.name);
        if (!c) {
          c = { id: nextId("comm"), memberCount: 0, createdAt: new Date(), ...create };
          state.communities.push(c);
        }
        return c;
      },
      delete: async ({ where }) => {
        state.communities = state.communities.filter((c) => c.id !== where.id);
      },
    },
    user: {
      count: async ({ where } = {}) => state.users.filter((u) => matches(u, where)).length,
      findUnique: async ({ where, include }) => {
        const u = state.users.find((x) => x.id === where.id || x.username === where.username || x.githubId === where.githubId);
        return attachUser(u, include);
      },
      findUniqueOrThrow: async ({ where, include }) => {
        const u = await db.user.findUnique({ where, include });
        if (!u) throw new Error("User not found");
        return u;
      },
      findMany: async ({ where, include, skip = 0, take = 100 } = {}) =>
        state.users
          .filter((u) => matches(u, where))
          .sort((a, b) => b.score - a.score)
          .slice(skip, skip + take)
          .map((u) => attachUser(u, include)),
      update: async ({ where, data, include }) => {
        const u = state.users.find((x) => x.id === where.id);
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && "increment" in v) u[k] += v.increment;
          else u[k] = v;
        }
        return attachUser(u, include);
      },
    },
    contribution: {
      count: async ({ where } = {}) => state.contributions.filter((c) => matches(c, where)).length,
      findMany: async ({ where, include } = {}) =>
        state.contributions
          .filter((c) => matches(c, where))
          .map((c) => ({
            ...c,
            repository: include?.repository ? state.repositories.find((r) => r.id === c.repositoryId) : undefined,
          })),
      aggregate: async ({ where }) => ({
        _sum: {
          points: state.contributions.filter((c) => matches(c, where)).reduce((s, c) => s + c.points, 0),
        },
      }),
    },
    questCompletion: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0;
        for (const row of data) {
          const exists = state.questCompletions.some((q) => q.userId === row.userId && q.questId === row.questId);
          if (exists && skipDuplicates) continue;
          state.questCompletions.push({ id: nextId("qc"), completedAt: new Date(), ...row });
          count++;
        }
        return { count };
      },
      aggregate: async ({ where }) => ({
        _sum: {
          pointsAwarded: state.questCompletions.filter((q) => matches(q, where)).reduce((s, q) => s + q.pointsAwarded, 0),
        },
      }),
    },
    syncLog: {
      count: async ({ where } = {}) => state.syncLogs.filter((l) => matches(l, where)).length,
      findFirst: async ({ where } = {}) => state.syncLogs.find((l) => matches(l, where)) || null,
    },
    notification: {
      count: async ({ where } = {}) => state.notifications.filter((n) => matches(n, where)).length,
      findMany: async ({ where } = {}) => state.notifications.filter((n) => matches(n, where)),
      create: async ({ data }) => {
        const n = { id: nextId("notif"), isRead: false, createdAt: new Date(), ...data };
        state.notifications.push(n);
        return n;
      },
      createMany: async ({ data }) => {
        for (const d of data) await db.notification.create({ data: d });
        return { count: data.length };
      },
    },
    communityMessage: {
      findUnique: async ({ where }) => state.messages.find((m) => m.id === where.id) || null,
      findMany: async ({ where }) =>
        state.messages
          .filter((m) => matches(m, where))
          .map((m) => ({ ...m, user: state.users.find((u) => u.id === m.userId) })),
      create: async ({ data }) => {
        const m = { id: nextId("msg"), reactions: 0, createdAt: new Date(), ...data };
        state.messages.push(m);
        return { ...m, user: state.users.find((u) => u.id === m.userId) };
      },
      update: async ({ where, data }) => {
        const m = state.messages.find((x) => x.id === where.id);
        Object.assign(m, data);
        return m;
      },
    },
    communityMessageReaction: {
      findUnique: async ({ where }) =>
        state.messageReactions.find(
          (r) =>
            r.messageId === where.messageId_userId.messageId &&
            r.userId === where.messageId_userId.userId,
        ) || null,
      create: async ({ data }) => {
        const r = { id: nextId("react"), createdAt: new Date(), ...data };
        state.messageReactions.push(r);
        return r;
      },
      delete: async ({ where }) => {
        state.messageReactions = state.messageReactions.filter((r) => r.id !== where.id);
      },
      count: async ({ where }) => state.messageReactions.filter((r) => matches(r, where)).length,
    },
    bounty: {
      count: async ({ where } = {}) => state.bounties.filter((b) => matches(b, where)).length,
      findUnique: async ({ where }) => state.bounties.find((b) => b.id === where.id) || null,
      findMany: async ({ where, include } = {}) =>
        state.bounties.filter((b) => matches(b, where)).map((b) => attachBounty(b, include)),
      create: async ({ data, include }) => {
        const b = { id: nextId("bounty"), status: "OPEN", featured: false, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.bounties.push(b);
        return attachBounty(b, include);
      },
      update: async ({ where, data }) => {
        const b = state.bounties.find((x) => x.id === where.id);
        Object.assign(b, data, { updatedAt: new Date() });
        return b;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const b of state.bounties) {
          if (matches(b, where)) {
            Object.assign(b, data, { updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      },
    },
    bountyClaim: {
      count: async ({ where } = {}) => state.bountyClaims.filter((c) => matches(c, where)).length,
      findUnique: async ({ where, include }) => {
        let c = null;
        if (where.id) c = state.bountyClaims.find((x) => x.id === where.id);
        else if (where.bountyId_claimantId) {
          c = state.bountyClaims.find(
            (x) =>
              x.bountyId === where.bountyId_claimantId.bountyId &&
              x.claimantId === where.bountyId_claimantId.claimantId,
          );
        }
        if (!c) return null;
        return {
          ...c,
          bounty: include?.bounty ? state.bounties.find((b) => b.id === c.bountyId) : undefined,
        };
      },
      findUniqueOrThrow: async ({ where, include }) => {
        const found = await db.bountyClaim.findUnique({ where, include });
        if (!found) throw new Error("BountyClaim not found");
        return found;
      },
      create: async ({ data, include }) => {
        const c = { id: nextId("claim"), status: "PENDING", createdAt: new Date(), updatedAt: new Date(), ...data };
        state.bountyClaims.push(c);
        return {
          ...c,
          claimant: include?.claimant ? state.users.find((u) => u.id === c.claimantId) : undefined,
        };
      },
      update: async ({ where, data }) => {
        const c = state.bountyClaims.find((x) => x.id === where.id);
        Object.assign(c, data, { updatedAt: new Date() });
        return c;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const c of state.bountyClaims) {
          if (matches(c, where)) {
            Object.assign(c, data, { updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      },
    },
    outreachMessage: {
      count: async ({ where } = {}) => state.outreachMessages.filter((o) => matches(o, where)).length,
      findMany: async ({ where }) =>
        state.outreachMessages
          .filter((o) => matches(o, where))
          .map((o) => ({ ...o, sender: state.users.find((u) => u.id === o.senderId) })),
      create: async ({ data }) => {
        const o = { id: nextId("out"), status: "SENT", createdAt: new Date(), ...data };
        state.outreachMessages.push(o);
        return o;
      },
    },
    planRequest: {
      count: async ({ where } = {}) => state.planRequests.filter((p) => matches(p, where)).length,
      findMany: async () =>
        state.planRequests.map((p) => ({ ...p, user: state.users.find((u) => u.id === p.userId) || null })),
      create: async ({ data }) => {
        const p = { id: nextId("req"), status: "PENDING", createdAt: new Date(), ...data };
        state.planRequests.push(p);
        return p;
      },
      update: async ({ where, data }) => {
        const p = state.planRequests.find((x) => x.id === where.id);
        Object.assign(p, data);
        return p;
      },
    },
    rateLimit: {
      findUnique: async ({ where }) => state.rateLimits.get(where.key) || null,
      upsert: async ({ where, update, create }) => {
        const existing = state.rateLimits.get(where.key);
        const rec = existing ? { ...existing, ...update } : { key: where.key, ...create };
        state.rateLimits.set(where.key, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const rec = state.rateLimits.get(where.key);
        rec.count += data.count.increment;
        return rec;
      },
    },
  };

  return { db, state };
}

const apiBundlePath = path.join(bundleDir, "api.mjs");
await build({
  entryPoints: [path.join(ROOT, "api/index.ts")],
  outfile: apiBundlePath,
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
});

const { db, state } = createIsolatedPrisma();
globalThis.__prisma = db;

const { default: app } = await import(pathToFileURL(apiBundlePath).href);

function cookieFor(userId) {
  return `session=${encodeURIComponent("s:" + signature.sign(userId, TEST_SESSION_SECRET))}`;
}

test("Full Express API audit verification against isolated test database", async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // A. CORS restriction
    const badCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://evil.example.com" },
    });
    assert.equal(badCors.status, 403);

    const goodHealth = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://github-league-delta.vercel.app" },
    });
    assert.equal(goodHealth.status, 200);
    assert.equal(
      goodHealth.headers.get("access-control-allow-origin"),
      "https://github-league-delta.vercel.app",
    );

    // B. Auth & blocked user protection
    assert.equal((await fetch(`${baseUrl}/api/auth/me`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookieFor("user_blocked") } })).status,
      401,
    );
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieFor("user_dev") },
    });
    assert.equal(meRes.status, 200);
    assert.equal((await meRes.json()).data.username, "devbuilder");

    // C. Badge privacy, blocked user hiding, and headers
    const blockedBadge = await fetch(`${baseUrl}/api/badge/spammer.svg`);
    assert.equal(blockedBadge.status, 200);
    assert.equal(blockedBadge.headers.get("x-content-type-options"), "nosniff");
    const blockedSvg = await blockedBadge.text();
    assert.match(blockedSvg, /Profile unavailable/);
    assert.doesNotMatch(blockedSvg, /999/);

    const validBadge = await fetch(`${baseUrl}/api/badge/devbuilder.svg`);
    const validSvg = await validBadge.text();
    assert.match(validSvg, /@devbuilder/);
    assert.match(validSvg, /Open to work/);

    // D. Bounty creation security, self-claim, duplicate claim & safe state transitions
    const nonAdminFeatured = await fetch(`${baseUrl}/api/bounties`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
      body: JSON.stringify({
        repoFullName: "org/oss",
        issueUrl: "https://github.com/org/oss/issues/10",
        title: "Test featured abuse",
        description: "Should not allow featured by non-admin",
        rewardAmount: 50,
        featured: true,
      }),
    });
    assert.equal(nonAdminFeatured.status, 403);

    const xssBounty = await fetch(`${baseUrl}/api/bounties`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
      body: JSON.stringify({
        repoFullName: "org/oss",
        issueUrl: "javascript:alert(1)",
        title: "XSS URL test",
        description: "Must reject non-GitHub URL",
        rewardAmount: 50,
      }),
    });
    assert.equal(xssBounty.status, 400);

    const createBountyRes = await fetch(`${baseUrl}/api/bounties`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
      body: JSON.stringify({
        repoFullName: "org/oss",
        issueUrl: "https://github.com/org/oss/issues/10",
        title: "Fix mobile drawer",
        description: "Implement accessible mobile menu",
        rewardAmount: 100,
        currency: "USD",
        difficulty: "Medium",
        tags: ["React"],
      }),
    });
    assert.equal(createBountyRes.status, 201);
    const bountyId = (await createBountyRes.json()).data.id;

    // Creator cannot claim own bounty
    const selfClaim = await fetch(`${baseUrl}/api/bounties/${bountyId}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
      body: JSON.stringify({ prUrl: "https://github.com/org/oss/pull/11" }),
    });
    assert.equal(selfClaim.status, 400);

    // Wrong repo PR rejected
    const wrongRepoClaim = await fetch(`${baseUrl}/api/bounties/${bountyId}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
      body: JSON.stringify({ prUrl: "https://github.com/other/repo/pull/11" }),
    });
    assert.equal(wrongRepoClaim.status, 400);

    // Two developers submit claims
    const claim1Res = await fetch(`${baseUrl}/api/bounties/${bountyId}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
      body: JSON.stringify({ prUrl: "https://github.com/org/oss/pull/11" }),
    });
    assert.equal(claim1Res.status, 201);
    const claim1Id = (await claim1Res.json()).data.id;

    // Duplicate claim by same developer blocked (409)
    const dupClaim = await fetch(`${baseUrl}/api/bounties/${bountyId}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
      body: JSON.stringify({ prUrl: "https://github.com/org/oss/pull/12" }),
    });
    assert.equal(dupClaim.status, 409);

    const claim2Res = await fetch(`${baseUrl}/api/bounties/${bountyId}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_closed") },
      body: JSON.stringify({ prUrl: "https://github.com/org/oss/pull/13" }),
    });
    assert.equal(claim2Res.status, 201);
    const claim2Id = (await claim2Res.json()).data.id;

    // Unauthorized user cannot approve claim
    const unauthApprove = await fetch(`${baseUrl}/api/bounties/claims/${claim1Id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
      body: JSON.stringify({ status: "APPROVED" }),
    });
    assert.equal(unauthApprove.status, 403);

    // Admin/creator approves claim1 -> marks bounty PAID and rejects claim2
    const approveRes = await fetch(`${baseUrl}/api/bounties/claims/${claim1Id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
      body: JSON.stringify({ status: "APPROVED" }),
    });
    assert.equal(approveRes.status, 200);
    assert.equal(state.bounties.find((b) => b.id === bountyId).status, "PAID");
    assert.equal(state.bountyClaims.find((c) => c.id === claim2Id).status, "REJECTED");

    // Reviewing claim2 afterward cannot reopen PAID bounty (returns 409 conflict)
    const lateReject = await fetch(`${baseUrl}/api/bounties/claims/${claim2Id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
      body: JSON.stringify({ status: "REJECTED" }),
    });
    assert.equal(lateReject.status, 409);
    assert.equal(state.bounties.find((b) => b.id === bountyId).status, "PAID");

    // D2. Concurrent claim review race-condition protection (same claim + two claims on same bounty)
    const concBountyRes = await fetch(`${baseUrl}/api/bounties`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
      body: JSON.stringify({
        repoFullName: "org/oss",
        issueUrl: "https://github.com/org/oss/issues/77",
        title: "Concurrency test bounty",
        description: "Verify atomic claim reviews under parallel requests",
        rewardAmount: 200,
      }),
    });
    assert.equal(concBountyRes.status, 201);
    const concBountyId = (await concBountyRes.json()).data.id;

    const concClaim1Id = (
      await (
        await fetch(`${baseUrl}/api/bounties/${concBountyId}/claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
          body: JSON.stringify({ prUrl: "https://github.com/org/oss/pull/78" }),
        })
      ).json()
    ).data.id;

    const concClaim2Id = (
      await (
        await fetch(`${baseUrl}/api/bounties/${concBountyId}/claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookieFor("user_closed") },
          body: JSON.stringify({ prUrl: "https://github.com/org/oss/pull/79" }),
        })
      ).json()
    ).data.id;

    const notifCountBeforeConc = state.notifications.length;
    const [raceResA, raceResB] = await Promise.all([
      fetch(`${baseUrl}/api/bounties/claims/${concClaim1Id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
        body: JSON.stringify({ status: "APPROVED" }),
      }),
      fetch(`${baseUrl}/api/bounties/claims/${concClaim2Id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
        body: JSON.stringify({ status: "APPROVED" }),
      }),
    ]);
    const raceStatuses = [raceResA.status, raceResB.status].sort((a, b) => a - b);
    assert.deepEqual(raceStatuses, [200, 409]);
    assert.equal(state.bounties.find((b) => b.id === concBountyId).status, "PAID");
    const concClaims = state.bountyClaims.filter((c) => c.bountyId === concBountyId);
    assert.equal(concClaims.filter((c) => c.status === "APPROVED").length, 1);
    assert.equal(concClaims.filter((c) => c.status === "REJECTED").length, 1);
    assert.equal(
      state.notifications.slice(notifCountBeforeConc).filter((n) => n.type === "BOUNTY_REVIEW").length,
      1,
    );

    // Concurrent duplicate review of the same pending claim also returns 200 + 409 with 1 notification
    const conc2BountyId = (
      await (
        await fetch(`${baseUrl}/api/bounties`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
          body: JSON.stringify({
            repoFullName: "org/oss",
            issueUrl: "https://github.com/org/oss/issues/88",
            title: "Same-claim concurrency test",
            description: "Verify same-claim approve vs reject race returns 409",
            rewardAmount: 150,
          }),
        })
      ).json()
    ).data.id;
    const sameClaimId = (
      await (
        await fetch(`${baseUrl}/api/bounties/${conc2BountyId}/claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
          body: JSON.stringify({ prUrl: "https://github.com/org/oss/pull/89" }),
        })
      ).json()
    ).data.id;
    const notifBeforeSame = state.notifications.length;
    const [sameA, sameB] = await Promise.all([
      fetch(`${baseUrl}/api/bounties/claims/${sameClaimId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
        body: JSON.stringify({ status: "APPROVED" }),
      }),
      fetch(`${baseUrl}/api/bounties/claims/${sameClaimId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
        body: JSON.stringify({ status: "REJECTED" }),
      }),
    ]);
    assert.deepEqual([sameA.status, sameB.status].sort((a, b) => a - b), [200, 409]);
    assert.equal(
      state.notifications.slice(notifBeforeSame).filter((n) => n.type === "BOUNTY_REVIEW").length,
      1,
    );

    // E. Quests: q-bounty requires APPROVED claim; q-merger awards +30 once without duplication
    const qRes1 = await fetch(`${baseUrl}/api/quests`, {
      headers: { Cookie: cookieFor("user_dev") },
    });
    assert.equal(qRes1.status, 200);
    const quests1 = (await qRes1.json()).data;
    assert.equal(quests1.find((q) => q.id === "q-bounty").completed, true);
    assert.equal(quests1.find((q) => q.id === "q-merger").completed, true);
    assert.equal(state.users.find((u) => u.id === "user_dev").score, 60); // 30 contrib + 30 quest

    // Repeated call does NOT double-credit +30
    await fetch(`${baseUrl}/api/quests`, { headers: { Cookie: cookieFor("user_dev") } });
    assert.equal(state.users.find((u) => u.id === "user_dev").score, 60);

    // F. Talent Pool consent, recruiter plan gating, and bot-resistant profile views
    const freeOutreach = await fetch(`${baseUrl}/api/talent/devbuilder/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
      body: JSON.stringify({
        company: "Acme",
        roleTitle: "Intern",
        message: "We saw your open-source work!",
      }),
    });
    assert.equal(freeOutreach.status, 403);

    const noConsentOutreach = await fetch(`${baseUrl}/api/talent/privateconsent/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
      body: JSON.stringify({
        company: "Acme",
        roleTitle: "Rust Dev",
        message: "Interested in hiring you!",
      }),
    });
    assert.equal(noConsentOutreach.status, 403);

    const okOutreach = await fetch(`${baseUrl}/api/talent/devbuilder/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_admin") },
      body: JSON.stringify({
        company: "Acme",
        roleTitle: "Frontend Intern",
        message: "Love your React PRs, let's chat!",
      }),
    });
    assert.equal(okOutreach.status, 201);

    // Profile views: bot UA ignored, human UA increments once with cookie deduplication
    await fetch(`${baseUrl}/api/users/by-username/devbuilder`, {
      headers: { "User-Agent": "curl/8.0" },
    });
    assert.equal(state.users.find((u) => u.id === "user_dev").profileViews, 10);

    const humanView1 = await fetch(`${baseUrl}/api/users/by-username/devbuilder`, {
      headers: { "User-Agent": "Mozilla/5.0 Chrome/120.0" },
    });
    assert.equal(state.users.find((u) => u.id === "user_dev").profileViews, 11);
    const setCookie = humanView1.headers.get("set-cookie");
    assert.ok(setCookie?.includes("viewed_profiles="));
    const viewCookie = setCookie.split(";")[0];

    await fetch(`${baseUrl}/api/users/by-username/devbuilder`, {
      headers: { "User-Agent": "Mozilla/5.0 Chrome/120.0", Cookie: viewCookie },
    });
    assert.equal(state.users.find((u) => u.id === "user_dev").profileViews, 11);

    // G. Monetization auth, rate limit, and plan entitlements
    const unauthPlanReq = await fetch(`${baseUrl}/api/monetization/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bot@evil.com", plan: "pro" }),
    });
    assert.equal(unauthPlanReq.status, 401);

    const freeSummary = await (
      await fetch(`${baseUrl}/api/me/summary`, { headers: { Cookie: cookieFor("user_closed") } })
    ).json();
    assert.equal(freeSummary.data.profileViews, null);

    const proSummary = await (
      await fetch(`${baseUrl}/api/me/summary`, { headers: { Cookie: cookieFor("user_dev") } })
    ).json();
    assert.equal(proSummary.data.profileViews, 11);

    // H. Community reaction membership check & toggle deduplication
    const outsiderReact = await fetch(`${baseUrl}/api/communities/messages/msg_1/react`, {
      method: "POST",
      headers: { Cookie: cookieFor("user_closed") }, // user_closed is in comm_2, msg_1 is in comm_1
    });
    assert.equal(outsiderReact.status, 403);

    const memberReact1 = await (
      await fetch(`${baseUrl}/api/communities/messages/msg_1/react`, {
        method: "POST",
        headers: { Cookie: cookieFor("user_dev") },
      })
    ).json();
    assert.equal(memberReact1.data.reactions, 1);

    const memberReact2 = await (
      await fetch(`${baseUrl}/api/communities/messages/msg_1/react`, {
        method: "POST",
        headers: { Cookie: cookieFor("user_dev") },
      })
    ).json();
    assert.equal(memberReact2.data.reactions, 0);

    // I. Good First Issues allowlist validation
    const badLangRes = await fetch(`${baseUrl}/api/discover/issues?language=TypeScript%20org:evil`);
    assert.equal(badLangRes.status, 400);

    // J. Regression: Leaderboard, communities, and admin authorization
    const lbRes = await fetch(`${baseUrl}/api/leaderboard`);
    assert.equal(lbRes.status, 200);
    const lbData = (await lbRes.json()).data;
    assert.ok(lbData.every((u) => u.username !== "spammer"));

    assert.equal(
      (await fetch(`${baseUrl}/api/admin/stats`, { headers: { Cookie: cookieFor("user_dev") } })).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/stats`, { headers: { Cookie: cookieFor("user_admin") } })).status,
      200,
    );

    // K. Privacy & response sanitization: admin block/unblock never exposes email or accessToken
    const blockRes = await fetch(`${baseUrl}/api/admin/users/user_closed/block`, {
      method: "PATCH",
      headers: { Cookie: cookieFor("user_admin") },
    });
    assert.equal(blockRes.status, 200);
    const blockedBody = await blockRes.json();
    assert.equal(blockedBody.data.isBlocked, true);
    assert.equal("email" in blockedBody.data, false);
    assert.equal("accessToken" in blockedBody.data, false);

    const unblockRes = await fetch(`${baseUrl}/api/admin/users/user_closed/unblock`, {
      method: "PATCH",
      headers: { Cookie: cookieFor("user_admin") },
    });
    assert.equal(unblockRes.status, 200);
    const unblockedBody = await unblockRes.json();
    assert.equal(unblockedBody.data.isBlocked, false);
    assert.equal("email" in unblockedBody.data, false);
    assert.equal("accessToken" in unblockedBody.data, false);

    // L. Profile contributions privacy: blocked users and private profiles hidden except owner
    const blockedContribRes = await fetch(`${baseUrl}/api/users/user_blocked/contributions`);
    assert.equal(blockedContribRes.status, 404);

    // Set user_dev visibility to private temporarily
    const makePrivate = await fetch(`${baseUrl}/api/users/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
      body: JSON.stringify({ visibility: "private" }),
    });
    assert.equal(makePrivate.status, 200);

    assert.equal((await fetch(`${baseUrl}/api/users/user_dev/contributions`)).status, 404);
    assert.equal(
      (await fetch(`${baseUrl}/api/users/user_dev/contributions`, {
        headers: { Cookie: cookieFor("user_closed") },
      })).status,
      404,
    );
    const ownerContrib = await fetch(`${baseUrl}/api/users/user_dev/contributions`, {
      headers: { Cookie: cookieFor("user_dev") },
    });
    assert.equal(ownerContrib.status, 200);
    assert.equal((await ownerContrib.json()).data.length, 3);

    // Restore user_dev visibility
    await fetch(`${baseUrl}/api/users/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieFor("user_dev") },
      body: JSON.stringify({ visibility: "public" }),
    });

    // M. Express 4 async error forwarding on previously unwrapped routes
    const origContribCount = db.contribution.count;
    db.contribution.count = async () => {
      throw new Error("Simulated DB outage");
    };
    try {
      const errRes = await fetch(`${baseUrl}/api/stats`);
      assert.equal(errRes.status, 500);
      const errJson = await errRes.json();
      assert.equal(errJson.error.code, "INTERNAL_ERROR");
    } finally {
      db.contribution.count = origContribCount;
    }
  } finally {
    server.close();
  }
});

test("Mobile navigation drawer exists for both guest and member views in ui.tsx and extended.css", () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, "src/components/ui.tsx"), "utf8");
  const cssSrc = fs.readFileSync(path.join(ROOT, "src/extended.css"), "utf8");
  assert.match(uiSrc, /className="mobile-drawer"/);
  assert.match(uiSrc, /aria-expanded=\{mobileOpen\}/);
  assert.match(cssSrc, /@media\(max-width:800px\)\{\.mobile-drawer\{display:grid/);
});

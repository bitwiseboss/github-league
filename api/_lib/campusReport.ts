import type { CampusLeaderboardEntry, WeeklyTrendItem } from "./campusScoring.js";

export const SYNC_STALE_THRESHOLD_MS = 48 * 60 * 60_000; // 48 hours

export type SyncFreshnessStatus = "FRESH" | "STALE" | "NEVER_SYNCED";

export type ReportStudentRow = {
  rank: number;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  leaguePoints: number;
  eligibleContributions: number;
  mergedPrs: number;
  openPrs: number;
  issues: number;
  reviews: number;
  participationStatus: "ACTIVE" | "INACTIVE";
  weeklyPoints: Array<{ weekNumber: number; label: string; points: number; contributions: number }>;
  lastSyncedAt: string | null;
  syncFreshness: SyncFreshnessStatus;
};

export type LeagueReportSummary = {
  totalEnrolled: number;
  activeStudents: number;
  inactiveStudents: number;
  participationPct: number;
  totalPoints: number;
  totalContributions: number;
  mergedPrs: number;
  freshSyncedCount: number;
  staleSyncedCount: number;
  neverSyncedCount: number;
  daysRemaining: number;
};

export type LeagueReportPayload = {
  isFinalized: boolean;
  finalizedAt: string | null;
  finalizedBy: { id: string; username: string; displayName: string } | null;
  generatedAt: string;
  league: {
    id: string;
    name: string;
    slug: string;
    status: string;
    packageName: string;
    startAt: string;
    endAt: string;
    college: {
      id: string;
      name: string;
      slug: string;
      city: string | null;
    };
  };
  summary: LeagueReportSummary;
  weeklyTrends: WeeklyTrendItem[];
  standings: ReportStudentRow[];
  methodologyNote: string;
};

export const SCORING_METHODOLOGY_NOTE =
  "Scores are computed strictly on the server from eligible external GitHub contributions " +
  "(Pull Requests, Issues, and Code Reviews) whose GitHub activity timestamp (createdAt) falls " +
  "between the league startAt and endAt UTC boundaries. Self-owned repositories, duplicate " +
  "contributions, historical global scores, and global quest bonuses are excluded. Ties break by " +
  "merged PRs DESC, total eligible contributions DESC, then GitHub username ASC. Private student " +
  "fields (email, roll number, department, and OAuth tokens) are never included in exports.";

export function classifySyncFreshness(
  lastSyncedAt: Date | string | null | undefined,
  now = new Date(),
): SyncFreshnessStatus {
  if (!lastSyncedAt) return "NEVER_SYNCED";
  const ts = lastSyncedAt instanceof Date ? lastSyncedAt.getTime() : new Date(lastSyncedAt).getTime();
  if (!Number.isFinite(ts)) return "NEVER_SYNCED";
  return now.getTime() - ts > SYNC_STALE_THRESHOLD_MS ? "STALE" : "FRESH";
}

export function buildReportStandings(
  entries: CampusLeaderboardEntry[],
  lastSyncMap: Map<string, Date>,
  now = new Date(),
): ReportStudentRow[] {
  return entries.map((e) => {
    const syncDate = lastSyncMap.get(e.userId) ?? null;
    return {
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
      weeklyPoints: e.weekly.map((w) => ({
        weekNumber: w.weekNumber,
        label: w.label,
        points: w.points,
        contributions: w.contributions,
      })),
      lastSyncedAt: syncDate ? syncDate.toISOString() : null,
      syncFreshness: classifySyncFreshness(syncDate, now),
    };
  });
}

export function buildReportSummary(params: {
  standings: ReportStudentRow[];
  daysRemaining: number;
}): LeagueReportSummary {
  const totalEnrolled = params.standings.length;
  const activeStudents = params.standings.filter((s) => s.participationStatus === "ACTIVE").length;
  const inactiveStudents = Math.max(0, totalEnrolled - activeStudents);
  const participationPct =
    totalEnrolled > 0 ? Math.round((activeStudents / totalEnrolled) * 100) : 0;
  const totalPoints = params.standings.reduce((sum, s) => sum + s.leaguePoints, 0);
  const totalContributions = params.standings.reduce(
    (sum, s) => sum + s.eligibleContributions,
    0,
  );
  const mergedPrs = params.standings.reduce((sum, s) => sum + s.mergedPrs, 0);
  const freshSyncedCount = params.standings.filter((s) => s.syncFreshness === "FRESH").length;
  const staleSyncedCount = params.standings.filter((s) => s.syncFreshness === "STALE").length;
  const neverSyncedCount = params.standings.filter((s) => s.syncFreshness === "NEVER_SYNCED").length;

  return {
    totalEnrolled,
    activeStudents,
    inactiveStudents,
    participationPct,
    totalPoints,
    totalContributions,
    mergedPrs,
    freshSyncedCount,
    staleSyncedCount,
    neverSyncedCount,
    daysRemaining: params.daysRemaining,
  };
}

/**
 * Protects against CSV formula injection (Excel, Google Sheets, LibreOffice Calc)
 * and applies strict RFC 4180 escaping.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);

  // Prefix formula-triggering characters (even after leading spaces) with a single quote
  if (/^[\s]*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  // RFC 4180 quoting if value contains comma, quote, CR, or LF
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function buildLeagueReportCsv(report: LeagueReportPayload): string {
  const weekHeaders = report.weeklyTrends.map((w) => `${w.label} Points`);
  const headers = [
    "Rank",
    "Student Name",
    "GitHub Username",
    "League Points",
    "Eligible Contributions",
    "Merged PRs",
    "Open PRs",
    "Issues",
    "Reviews",
    ...weekHeaders,
    "Participation Status",
    "Sync Status",
    "Last Synced At (UTC)",
  ];

  const rows: string[] = [headers.map((h) => sanitizeCsvCell(h)).join(",")];

  for (const s of report.standings) {
    const weekCols = report.weeklyTrends.map((w) => {
      const found = s.weeklyPoints.find((wp) => wp.weekNumber === w.weekNumber);
      return found ? found.points : 0;
    });

    const row = [
      s.rank,
      s.displayName,
      s.username,
      s.leaguePoints,
      s.eligibleContributions,
      s.mergedPrs,
      s.openPrs,
      s.issues,
      s.reviews,
      ...weekCols,
      s.participationStatus,
      s.syncFreshness,
      s.lastSyncedAt || "Never",
    ];
    rows.push(row.map((cell) => sanitizeCsvCell(cell)).join(","));
  }

  // Prepend UTF-8 BOM for proper Excel character decoding
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}

export function safeCsvFilename(slug: string): string {
  const clean = slug.toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, "");
  return `${clean || "campus-league"}-final-report.csv`;
}

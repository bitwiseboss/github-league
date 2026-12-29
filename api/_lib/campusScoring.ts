import type { ContributionStatus, ContributionType, ScoringRule } from "@prisma/client";
import { scoreContribution } from "./sync.js";

export const WEEK_MS = 7 * 86_400_000;

export type LeagueWeekBucket = {
  weekNumber: number;
  label: string;
  startAt: Date;
  endAt: Date;
  isPartial: boolean;
  isInProgress: boolean;
  isComplete: boolean;
  isFuture: boolean;
};

export type CampusContributionInput = {
  githubNodeId: string;
  userId: string;
  type: ContributionType;
  status: ContributionStatus;
  createdAt: Date;
  repository: { ownerLogin: string };
};

export type CampusEnrollmentInput = {
  userId: string;
  enrolledAt: Date;
  consentShareWithFaculty: boolean;
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    isBlocked: boolean;
  };
};

export type StudentWeekStat = {
  weekNumber: number;
  label: string;
  points: number;
  contributions: number;
  active: boolean;
  isInProgress: boolean;
  isPartial: boolean;
};

export type CampusLeaderboardEntry = {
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
  weekly: StudentWeekStat[];
};

export type WeeklyTrendItem = {
  weekNumber: number;
  label: string;
  startAt: string;
  endAt: string;
  isPartial: boolean;
  isInProgress: boolean;
  isComplete: boolean;
  isFuture: boolean;
  activeStudents: number;
  inactiveStudents: number;
  totalContributions: number;
  totalPoints: number;
};

export function buildLeagueWeeks(startAt: Date, endAt: Date, now = new Date()): LeagueWeekBucket[] {
  const startMs = startAt.getTime();
  const endMs = endAt.getTime();
  const nowMs = now.getTime();
  if (endMs <= startMs) return [];

  const weeks: LeagueWeekBucket[] = [];
  let cursor = startMs;
  let weekNumber = 1;

  while (cursor < endMs) {
    const nextBoundary = cursor + WEEK_MS;
    const bucketEnd = Math.min(nextBoundary, endMs);
    const isPartial = nextBoundary > endMs;
    const isFuture = nowMs < cursor;
    const isInProgress = nowMs >= cursor && nowMs <= bucketEnd && !(nextBoundary <= endMs && nowMs === bucketEnd);
    const isComplete = !isFuture && !isInProgress;

    weeks.push({
      weekNumber,
      label: isPartial ? `Week ${weekNumber} (Final)` : `Week ${weekNumber}`,
      startAt: new Date(cursor),
      endAt: new Date(bucketEnd),
      isPartial,
      isInProgress,
      isComplete,
      isFuture,
    });

    cursor = bucketEnd;
    weekNumber += 1;
  }

  return weeks;
}

export function getWeekIndexForTimestamp(
  timestamp: Date,
  leagueStart: Date,
  leagueEnd: Date,
  weekCount: number,
): number | null {
  if (weekCount <= 0) return null;
  const t = timestamp.getTime();
  const startMs = leagueStart.getTime();
  const endMs = leagueEnd.getTime();
  if (t < startMs || t > endMs) return null;
  const idx = Math.floor((t - startMs) / WEEK_MS);
  return Math.min(weekCount - 1, Math.max(0, idx));
}

export function computeLeagueAnalytics(params: {
  league: { startAt: Date; endAt: Date; status: string };
  enrollments: CampusEnrollmentInput[];
  contributions: CampusContributionInput[];
  rules: Pick<ScoringRule, "contributionType" | "status" | "points">[];
  now?: Date;
  filterWeekNumber?: number | null;
}) {
  const now = params.now ?? new Date();
  const weeks = buildLeagueWeeks(params.league.startAt, params.league.endAt, now);
  const weekCount = weeks.length;

  const activeEnrollments = params.enrollments.filter((e) => !e.user.isBlocked);
  const enrolledMap = new Map<string, CampusEnrollmentInput>();
  for (const e of activeEnrollments) {
    enrolledMap.set(e.userId, e);
  }

  // Per-student accumulator
  const statsMap = new Map<
    string,
    {
      leaguePoints: number;
      eligibleContributions: number;
      mergedPrs: number;
      openPrs: number;
      issues: number;
      reviews: number;
      weeklyPoints: number[];
      weeklyContribs: number[];
    }
  >();

  for (const e of activeEnrollments) {
    statsMap.set(e.userId, {
      leaguePoints: 0,
      eligibleContributions: 0,
      mergedPrs: 0,
      openPrs: 0,
      issues: 0,
      reviews: 0,
      weeklyPoints: Array.from({ length: weekCount }, () => 0),
      weeklyContribs: Array.from({ length: weekCount }, () => 0),
    });
  }

  // Defense-in-depth dedupe by githubNodeId
  const seenNodeIds = new Set<string>();

  for (const c of params.contributions) {
    const enr = enrolledMap.get(c.userId);
    if (!enr) continue;
    if (seenNodeIds.has(c.githubNodeId)) continue;

    // Exclude self-owned repositories
    if (c.repository.ownerLogin.toLowerCase() === enr.user.username.toLowerCase()) continue;

    const weekIdx = getWeekIndexForTimestamp(
      c.createdAt,
      params.league.startAt,
      params.league.endAt,
      weekCount,
    );
    if (weekIdx === null) continue;

    seenNodeIds.add(c.githubNodeId);

    const pts = scoreContribution(params.rules, c.type, c.status);
    const s = statsMap.get(c.userId)!;

    // Weekly buckets always reflect the full league timeline
    s.weeklyPoints[weekIdx] += pts;
    s.weeklyContribs[weekIdx] += 1;

    // Apply optional single-week filter to leaderboard totals
    if (
      params.filterWeekNumber !== null &&
      params.filterWeekNumber !== undefined &&
      weekIdx + 1 !== params.filterWeekNumber
    ) {
      continue;
    }

    s.leaguePoints += pts;
    s.eligibleContributions += 1;
    if (c.type === "PULL_REQUEST" && c.status === "MERGED") s.mergedPrs += 1;
    else if (c.type === "PULL_REQUEST" && c.status === "OPEN") s.openPrs += 1;
    else if (c.type === "ISSUE") s.issues += 1;
    else if (c.type === "REVIEW") s.reviews += 1;
  }

  const unsortedEntries: Omit<CampusLeaderboardEntry, "rank">[] = activeEnrollments.map((e) => {
    const s = statsMap.get(e.userId)!;
    const weekly: StudentWeekStat[] = weeks.map((w, idx) => ({
      weekNumber: w.weekNumber,
      label: w.label,
      points: s.weeklyPoints[idx],
      contributions: s.weeklyContribs[idx],
      active: s.weeklyContribs[idx] > 0,
      isInProgress: w.isInProgress,
      isPartial: w.isPartial,
    }));

    return {
      userId: e.user.id,
      username: e.user.username,
      displayName: e.user.displayName,
      avatarUrl: e.user.avatarUrl,
      leaguePoints: s.leaguePoints,
      eligibleContributions: s.eligibleContributions,
      mergedPrs: s.mergedPrs,
      openPrs: s.openPrs,
      issues: s.issues,
      reviews: s.reviews,
      participationStatus: s.eligibleContributions > 0 ? "ACTIVE" : "INACTIVE",
      weekly,
    };
  });

  // Deterministic tie-breaking: points DESC, mergedPrs DESC, contributions DESC, username ASC
  unsortedEntries.sort((a, b) => {
    if (b.leaguePoints !== a.leaguePoints) return b.leaguePoints - a.leaguePoints;
    if (b.mergedPrs !== a.mergedPrs) return b.mergedPrs - a.mergedPrs;
    if (b.eligibleContributions !== a.eligibleContributions) {
      return b.eligibleContributions - a.eligibleContributions;
    }
    return a.username.toLowerCase().localeCompare(b.username.toLowerCase());
  });

  const entries: CampusLeaderboardEntry[] = unsortedEntries.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  const weeklyTrends: WeeklyTrendItem[] = weeks.map((w, idx) => {
    let activeStudents = 0;
    let totalContributions = 0;
    let totalPoints = 0;
    for (const entry of entries) {
      const ws = entry.weekly[idx];
      if (ws.active) activeStudents += 1;
      totalContributions += ws.contributions;
      totalPoints += ws.points;
    }
    return {
      weekNumber: w.weekNumber,
      label: w.label,
      startAt: w.startAt.toISOString(),
      endAt: w.endAt.toISOString(),
      isPartial: w.isPartial,
      isInProgress: w.isInProgress,
      isComplete: w.isComplete,
      isFuture: w.isFuture,
      activeStudents,
      inactiveStudents: Math.max(0, entries.length - activeStudents),
      totalContributions,
      totalPoints,
    };
  });

  const activeStudents = entries.filter((e) => e.participationStatus === "ACTIVE").length;
  const totalPoints = entries.reduce((sum, e) => sum + e.leaguePoints, 0);
  const totalContributions = entries.reduce((sum, e) => sum + e.eligibleContributions, 0);
  const mergedPrs = entries.reduce((sum, e) => sum + e.mergedPrs, 0);
  const currentWeek = weeks.find((w) => w.isInProgress) ?? null;
  const daysRemaining = Math.max(
    0,
    Math.ceil((params.league.endAt.getTime() - now.getTime()) / 86_400_000),
  );

  return {
    weeks: weeklyTrends,
    entries,
    summary: {
      totalEnrolled: entries.length,
      activeStudents,
      inactiveStudents: Math.max(0, entries.length - activeStudents),
      totalPoints,
      totalContributions,
      mergedPrs,
      activeWeekNumber: currentWeek?.weekNumber ?? null,
      daysRemaining,
    },
  };
}

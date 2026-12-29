import React, { createContext, useContext, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";

export type Role = "guest" | "developer" | "admin";

export type User = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  githubUrl: string;
  communityId: string | null;
  communityName: string | null;
  score: number;
  rank: number;
  joinedAt: string;
  isAdmin: boolean;
  isBlocked: boolean;
  visibility: "public" | "private";
  bio?: string | null;
  headline?: string | null;
  skills: string[];
  openToWork: boolean;
  sponsorUrl?: string | null;
  plan: "free" | "pro" | "recruiter" | string;
  profileViews: number | null;
  mergedPrs?: number;
  totalContributions?: number;
  weeklyStreak?: number;
  heatmap?: number[];
};

export type Contribution = {
  id: string;
  userId: string;
  repoName: string;
  repoUrl: string;
  type: "PR" | "ISSUE" | "REVIEW";
  status: "OPEN" | "MERGED" | "CLOSED";
  title: string;
  points: number;
  createdAt: string;
  syncedAt: string;
};

export type Community = {
  id: string;
  name: string;
  description?: string | null;
  memberCount: number;
  totalScore?: number;
  createdAt: string;
};

export type Entry = {
  rank: number;
  userId: string;
  username: string;
  displayName?: string;
  avatarUrl: string;
  communityName: string | null;
  score: number;
  isBlocked?: boolean;
  plan?: string;
  openToWork?: boolean;
  skills?: string[];
  headline?: string | null;
};

export type Repository = {
  id: string;
  name: string;
  description: string;
  language: string;
  stars: number;
  forks: number;
  url: string;
  lastSync: string;
  tracked: boolean;
};

export type SummaryData = {
  score: number;
  rank: number;
  weeklyPoints: number;
  weeklyStreak: number;
  mergedPrs: number;
  totalContributions: number;
  lastSyncedAt: string | null;
  unreadNotifications: number;
  outreachCount: number;
  profileViews: number | null;
  topRepos: Array<{ name: string; points: number }>;
  heatmap: number[];
  trend: Array<{ week: string; score: number }>;
};

export type NotificationItem = {
  id: string;
  type: string;
  message: string;
  isRead: boolean;
  createdAt: string;
};

export type CommunityMessage = {
  id: string;
  channel: string;
  text: string;
  reactions: number;
  createdAt: string;
  user: {
    username: string;
    displayName: string;
    avatarUrl: string;
  };
};

export type ScoringRule = {
  id: string;
  contributionType: "PULL_REQUEST" | "ISSUE" | "REVIEW";
  status: "OPEN" | "MERGED" | "CLOSED";
  points: number;
};

export type Quest = {
  id: string;
  title: string;
  description: string;
  category: string;
  progress: number;
  target: number;
  rewardLabel: string;
  completed: boolean;
};

export type GoodFirstIssue = {
  id: string;
  number: number;
  title: string;
  url: string;
  repoName: string;
  repoUrl: string;
  comments: number;
  createdAt: string;
  updatedAt: string;
  labels: string[];
};

export type BountyClaim = {
  id: string;
  bountyId: string;
  claimantId: string;
  prUrl: string;
  note?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | string;
  createdAt: string;
  claimant: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  };
};

export type Bounty = {
  id: string;
  creatorId: string;
  repoFullName: string;
  issueUrl: string;
  title: string;
  description: string;
  rewardAmount: number;
  currency: "USD" | "INR" | string;
  difficulty: "Easy" | "Medium" | "Hard" | string;
  tags: string[];
  status: "OPEN" | "IN_REVIEW" | "PAID" | "CLOSED" | string;
  featured: boolean;
  createdAt: string;
  creator: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  };
  claims: BountyClaim[];
};

export type OutreachItem = {
  id: string;
  company: string;
  roleTitle: string;
  compensation?: string | null;
  message: string;
  createdAt: string;
  sender: {
    username: string;
    displayName: string;
    avatarUrl: string;
  };
};

export type PlanRequestItem = {
  id: string;
  email: string;
  plan: string;
  orgName?: string | null;
  notes?: string | null;
  status: string;
  createdAt: string;
  user?: { username: string } | null;
};

export type CampusCollege = {
  id: string;
  name: string;
  slug: string;
  city?: string | null;
  allowedEmailDomains: string[];
  isActive: boolean;
  myRole?: "FACULTY" | "COLLEGE_ADMIN" | "GLOBAL_ADMIN";
  _count?: { leagues: number; roles: number };
};

export type CampusLeagueSummary = {
  id: string;
  collegeId: string;
  name: string;
  slug: string;
  description?: string | null;
  packageName: string;
  priceInr: number;
  maxStudents: number;
  startAt: string;
  endAt: string;
  status: "DRAFT" | "ACTIVE" | "COMPLETED" | "ARCHIVED";
  paymentStatus: "PENDING" | "CONFIRMED" | "WAIVED" | "REFUNDED";
  _count?: { enrollments: number; invites: number };
};

export type LeagueInviteItem = {
  id: string;
  leagueId: string;
  code: string;
  label?: string | null;
  maxUses: number | null;
  usesCount: number;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  createdBy?: { id: string; username: string; displayName: string };
  _count?: { enrollments: number };
};

export type InvitePreview = {
  code: string;
  label?: string | null;
  expiresAt: string | null;
  maxUses: number | null;
  usesCount: number;
  valid: boolean;
  reason: string | null;
  alreadyEnrolled: boolean;
  league: {
    id: string;
    name: string;
    slug: string;
    description?: string | null;
    packageName: string;
    startAt: string;
    endAt: string;
    status: string;
    maxStudents: number;
    seatsUsed: number;
  };
  college: {
    name: string;
    slug: string;
    city?: string | null;
    allowedEmailDomains: string[];
  };
};

export type CampusWeekTrend = {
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

export type CampusStudentWeekStat = {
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
  weekly?: CampusStudentWeekStat[];
  lastSyncedAt?: string | null;
  syncFreshness?: "FRESH" | "STALE" | "NEVER_SYNCED";
};

export type CampusLeagueInfo = {
  id: string;
  name: string;
  slug: string;
  status: string;
  startAt: string;
  endAt: string;
  college: { id: string; name: string; slug: string; city?: string | null };
};

export type CampusLeagueSummaryStats = {
  totalEnrolled: number;
  activeStudents: number;
  inactiveStudents: number;
  totalPoints: number;
  totalContributions: number;
  mergedPrs: number;
  activeWeekNumber: number | null;
  daysRemaining: number;
};

export type CampusLeaderboardResponse = {
  league: CampusLeagueInfo;
  viewerRole: string;
  selectedWeek: number | null;
  weeks: CampusWeekTrend[];
  summary: CampusLeagueSummaryStats;
  entries: CampusLeaderboardEntry[];
};

export type CampusParticipationResponse = {
  league: CampusLeagueInfo;
  myRole: string;
  isFinalized?: boolean;
  finalizedAt?: string | null;
  summary: CampusLeagueSummaryStats;
  weeklyTrends: CampusWeekTrend[];
  students: CampusLeaderboardEntry[];
};

export type CampusReportStudentRow = {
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
  syncFreshness: "FRESH" | "STALE" | "NEVER_SYNCED";
};

export type CampusReportResponse = {
  isFinalized: boolean;
  finalizedAt: string | null;
  finalizedBy: { id: string; username: string; displayName: string } | null;
  generatedAt: string;
  league: CampusLeagueInfo & { packageName: string };
  summary: {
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
  weeklyTrends: CampusWeekTrend[];
  standings: CampusReportStudentRow[];
  methodologyNote: string;
};

export type CampusStudentDashboardResponse = {
  league: CampusLeagueInfo;
  daysRemaining: number;
  totalEnrolled: number;
  weeks: CampusWeekTrend[];
  student: CampusLeaderboardEntry;
};

export function safeHref(url?: string | null): string {
  if (!url) return "#";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "#";
  } catch {
    return "#";
  }
}

export function extractApiError(err: unknown, fallback: string): string {
  const msg = (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data
    ?.error?.message;
  return msg || fallback;
}

const http = axios.create({
  baseURL: "/api",
  withCredentials: true,
});

type RawContribution = {
  id: string;
  userId: string;
  type: string;
  status: Contribution["status"];
  title: string;
  points: number;
  url?: string | null;
  createdAt: string | Date;
  syncedAt: string | Date;
  repository?: {
    fullName?: string;
    url?: string | null;
  } | null;
};

const mapContribution = (c: RawContribution): Contribution => ({
  id: c.id,
  userId: c.userId,
  repoName: c.repository?.fullName || "external/repo",
  repoUrl: safeHref(c.url || c.repository?.url),
  type: c.type === "PULL_REQUEST" ? "PR" : (c.type as Contribution["type"]),
  status: c.status,
  title: c.title,
  points: c.points,
  createdAt: String(c.createdAt).slice(0, 10),
  syncedAt: String(c.syncedAt).slice(0, 10),
});

const mapEntry = (u: User, fallbackRank = 1): Entry => ({
  rank: u.rank ?? fallbackRank,
  userId: u.id,
  username: u.username,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
  communityName: u.communityName || "Independent",
  score: u.score ?? 0,
  isBlocked: u.isBlocked,
  plan: u.plan,
  openToWork: u.openToWork,
  skills: u.skills || [],
  headline: u.headline || null,
});

export const api = {
  me: async (): Promise<User> => {
    const res = await http.get("/auth/me");
    return res.data.data;
  },
  summary: async (): Promise<SummaryData> => {
    const res = await http.get("/me/summary");
    return res.data.data;
  },
  quests: async (): Promise<Quest[]> => {
    const res = await http.get("/quests");
    return res.data.data || [];
  },
  goodFirstIssues: async (
    language = "All",
    page = 1,
  ): Promise<{
    issues: GoodFirstIssue[];
    meta: { page: number; totalCount: number; hasMore: boolean };
    rateLimited?: boolean;
  }> => {
    const res = await http.get("/discover/issues", { params: { language, page } });
    return {
      issues: res.data.data || [],
      meta: res.data.meta || { page, totalCount: 0, hasMore: false },
      rateLimited: Boolean(res.data.rateLimited),
    };
  },
  bounties: async (opts?: { status?: string; difficulty?: string }): Promise<Bounty[]> => {
    const res = await http.get("/bounties", { params: opts });
    return res.data.data || [];
  },
  createBounty: async (payload: {
    repoFullName: string;
    issueUrl: string;
    title: string;
    description: string;
    rewardAmount: number;
    currency: "USD" | "INR";
    difficulty: "Easy" | "Medium" | "Hard";
    tags: string[];
    featured?: boolean;
  }): Promise<Bounty> => {
    const res = await http.post("/bounties", payload);
    return res.data.data;
  },
  claimBounty: async (id: string, payload: { prUrl: string; note?: string }): Promise<BountyClaim> => {
    const res = await http.post(`/bounties/${id}/claim`, payload);
    return res.data.data;
  },
  reviewBountyClaim: async (claimId: string, status: "APPROVED" | "REJECTED") => {
    const res = await http.patch(`/bounties/claims/${claimId}`, { status });
    return res.data.data;
  },
  talent: async (opts?: {
    search?: string;
    skill?: string;
    openToWork?: boolean;
    minScore?: number;
  }): Promise<Array<User & { totalContributions: number }>> => {
    const res = await http.get("/talent", {
      params: {
        search: opts?.search || undefined,
        skill: opts?.skill || undefined,
        openToWork: opts?.openToWork ? "true" : undefined,
        minScore: opts?.minScore || undefined,
      },
    });
    return res.data.data || [];
  },
  contactTalent: async (
    username: string,
    payload: { company: string; roleTitle: string; compensation?: string; message: string },
  ) => {
    const res = await http.post(`/talent/${encodeURIComponent(username)}/contact`, payload);
    return res.data.data;
  },
  outreachInbox: async (): Promise<OutreachItem[]> => {
    const res = await http.get("/outreach/inbox");
    return res.data.data || [];
  },
  requestMonetizationPlan: async (payload: {
    email: string;
    plan: "pro" | "recruiter" | "sponsor";
    orgName?: string;
    notes?: string;
  }) => {
    const res = await http.post("/monetization/request", payload);
    return res.data.data;
  },
  leaderboard: async (opts?: {
    scope?: string;
    communityId?: string | null;
    search?: string;
    page?: number;
  }): Promise<{ entries: Entry[]; total: number }> => {
    const params: Record<string, string | number> = {
      page: opts?.page || 1,
      pageSize: 20,
    };
    if (opts?.scope === "community" && opts.communityId) {
      params.scope = "community";
      params.communityId = opts.communityId;
    }
    if (opts?.search) params.search = opts.search;
    const res = await http.get("/leaderboard", { params });
    return {
      entries: ((res.data.data || []) as User[]).map((u, i) => mapEntry(u, i + 1)),
      total: res.data.meta?.total ?? 0,
    };
  },
  contributions: async (): Promise<Contribution[]> => {
    const res = await http.get("/me/contributions", { params: { page: 1, pageSize: 100 } });
    return (res.data.data || []).map(mapContribution);
  },
  communities: async (): Promise<Community[]> => {
    const res = await http.get("/communities", { params: { page: 1, pageSize: 50 } });
    return res.data.data || [];
  },
  communityMembers: async (communityId: string): Promise<User[]> => {
    const res = await http.get(`/communities/${communityId}/members`);
    return res.data.data || [];
  },
  joinCommunity: async (payload: {
    communityId?: string;
    name?: string;
    description?: string;
  }): Promise<Community> => {
    const res = await http.post("/users/me/community", payload);
    return res.data.data;
  },
  communityMessages: async (channel: string): Promise<CommunityMessage[]> => {
    const res = await http.get("/communities/my/messages", { params: { channel } });
    return res.data.data || [];
  },
  postCommunityMessage: async (channel: string, text: string): Promise<CommunityMessage> => {
    const res = await http.post("/communities/my/messages", { channel, text });
    return res.data.data;
  },
  reactCommunityMessage: async (id: string) => {
    const res = await http.post(`/communities/messages/${id}/react`);
    return res.data.data;
  },
  profile: async (username: string): Promise<User> => {
    const res = await http.get(`/users/by-username/${encodeURIComponent(username)}`);
    return res.data.data;
  },
  updateProfile: async (payload: {
    displayName?: string;
    bio?: string;
    headline?: string;
    skills?: string[];
    openToWork?: boolean;
    sponsorUrl?: string;
    avatarUrl?: string;
    visibility?: "public" | "private";
  }): Promise<User> => {
    const res = await http.patch("/users/me", payload);
    return res.data.data;
  },
  deleteAccount: async () => {
    await http.delete("/users/me");
  },
  repositories: async (): Promise<Repository[]> => {
    const res = await http.get("/github/repos");
    return res.data.data || [];
  },
  notifications: async (): Promise<NotificationItem[]> => {
    const res = await http.get("/notifications", { params: { page: 1, pageSize: 50 } });
    return res.data.data || [];
  },
  markNotificationRead: async (id: string) => {
    await http.patch(`/notifications/${id}/read`);
  },
  markAllNotificationsRead: async () => {
    await http.patch("/notifications/read-all");
  },
  stats: async (): Promise<{
    users: number;
    contributions: number;
    communities: number;
    openBounties: number;
  }> => {
    const res = await http.get("/stats");
    return res.data.data;
  },
  sync: async (): Promise<{ status: string; syncedCount: number; score: number }> => {
    const res = await http.post("/sync/me");
    return res.data.data;
  },
  adminStats: async () => {
    const res = await http.get("/admin/stats");
    return res.data.data;
  },
  adminUsers: async (search = ""): Promise<Entry[]> => {
    const res = await http.get("/admin/users", { params: { search, page: 1, pageSize: 50 } });
    return ((res.data.data || []) as User[]).map((u, i) => mapEntry(u, i + 1));
  },
  adminToggleBlock: async (id: string, block: boolean) => {
    await http.patch(`/admin/users/${id}/${block ? "block" : "unblock"}`);
  },
  adminUpdateUserPlan: async (id: string, plan: "free" | "pro" | "recruiter") => {
    const res = await http.patch(`/admin/users/${id}/plan`, { plan });
    return res.data.data;
  },
  adminPlanRequests: async (): Promise<PlanRequestItem[]> => {
    const res = await http.get("/admin/plan-requests");
    return res.data.data || [];
  },
  adminUpdatePlanRequest: async (id: string, status: "APPROVED" | "DISMISSED") => {
    const res = await http.patch(`/admin/plan-requests/${id}`, { status });
    return res.data.data;
  },
  adminScoringRules: async (): Promise<ScoringRule[]> => {
    const res = await http.get("/admin/scoring-rules");
    return res.data.data || [];
  },
  adminSaveScoringRules: async (
    rules: Array<Pick<ScoringRule, "contributionType" | "status" | "points">>,
  ): Promise<ScoringRule[]> => {
    const res = await http.put("/admin/scoring-rules", rules);
    return res.data.data || [];
  },
  adminCreateCommunity: async (payload: { name: string; description?: string }) => {
    const res = await http.post("/communities", payload);
    return res.data.data;
  },
  adminUpdateCommunity: async (id: string, payload: { name: string; description?: string }) => {
    const res = await http.patch(`/communities/${id}`, payload);
    return res.data.data;
  },
  adminDeleteCommunity: async (id: string) => {
    await http.delete(`/communities/${id}`);
  },
  campusMyColleges: async (): Promise<CampusCollege[]> => {
    const res = await http.get("/campus/my-colleges");
    return res.data.data || [];
  },
  campusCollegeLeagues: async (collegeId: string): Promise<CampusLeagueSummary[]> => {
    const res = await http.get(`/campus/colleges/${collegeId}/leagues`);
    return res.data.data || [];
  },
  campusLeagueInvites: async (leagueId: string): Promise<LeagueInviteItem[]> => {
    const res = await http.get(`/campus/leagues/${leagueId}/invites`);
    return res.data.data || [];
  },
  campusCreateInvite: async (
    leagueId: string,
    payload: { label?: string; maxUses?: number | null; expiresAt?: string | null },
  ): Promise<LeagueInviteItem> => {
    const res = await http.post(`/campus/leagues/${leagueId}/invites`, payload);
    return res.data.data;
  },
  campusRevokeInvite: async (leagueId: string, inviteId: string): Promise<LeagueInviteItem> => {
    const res = await http.patch(`/campus/leagues/${leagueId}/invites/${inviteId}/revoke`);
    return res.data.data;
  },
  campusPreviewInvite: async (code: string): Promise<InvitePreview> => {
    const res = await http.get(`/campus/invites/${encodeURIComponent(code)}`);
    return res.data.data;
  },
  campusJoinInvite: async (
    code: string,
    payload: { rollNumber?: string; department?: string; consentShareWithFaculty: true },
  ) => {
    const res = await http.post(`/campus/invites/${encodeURIComponent(code)}/join`, payload);
    return res.data.data;
  },
  campusLeagueLeaderboard: async (
    leagueId: string,
    week?: number | null,
  ): Promise<CampusLeaderboardResponse> => {
    const res = await http.get(`/campus/leagues/${leagueId}/leaderboard`, {
      params: week ? { week } : undefined,
    });
    return res.data.data;
  },
  campusLeagueParticipation: async (leagueId: string): Promise<CampusParticipationResponse> => {
    const res = await http.get(`/campus/leagues/${leagueId}/participation`);
    return res.data.data;
  },
  campusLeagueMe: async (leagueId: string): Promise<CampusStudentDashboardResponse> => {
    const res = await http.get(`/campus/leagues/${leagueId}/me`);
    return res.data.data;
  },
  campusLeagueReport: async (leagueId: string): Promise<CampusReportResponse> => {
    const res = await http.get(`/campus/leagues/${leagueId}/report`);
    return res.data.data;
  },
  campusFinalizeLeague: async (
    leagueId: string,
    confirmEarlyFinalize = false,
  ): Promise<CampusReportResponse> => {
    const res = await http.post(`/campus/leagues/${leagueId}/finalize`, {
      confirmEarlyFinalize,
    });
    return res.data.data;
  },
  campusReportCsvUrl: (leagueId: string) => `/api/campus/leagues/${leagueId}/report.csv`,
  campusMyEnrollments: async (): Promise<
    Array<{
      id: string;
      enrolledAt: string;
      consentShareWithFaculty: boolean;
      league: CampusLeagueInfo;
    }>
  > => {
    const res = await http.get("/campus/my-enrollments");
    return res.data.data || [];
  },
  campusCollegeRoles: async (
    collegeId: string,
  ): Promise<
    Array<{
      id: string;
      role: "FACULTY" | "COLLEGE_ADMIN";
      user: { id: string; username: string; displayName: string; avatarUrl: string };
    }>
  > => {
    const res = await http.get(`/campus/colleges/${collegeId}/roles`);
    return res.data.data || [];
  },
  campusAssignFaculty: async (collegeId: string, username: string) => {
    const res = await http.post(`/campus/colleges/${collegeId}/roles`, {
      username,
      role: "FACULTY",
    });
    return res.data.data;
  },
  campusRemoveFaculty: async (collegeId: string, roleId: string) => {
    await http.delete(`/campus/colleges/${collegeId}/roles/${roleId}`);
  },
  adminCampusOverview: async () => {
    const res = await http.get("/admin/campus/overview");
    return res.data.data;
  },
  adminCampusColleges: async (): Promise<CampusCollege[]> => {
    const res = await http.get("/admin/campus/colleges");
    return res.data.data || [];
  },
  adminCampusCreateCollege: async (payload: {
    name: string;
    slug: string;
    city?: string;
    allowedEmailDomains?: string[];
  }): Promise<CampusCollege> => {
    const res = await http.post("/admin/campus/colleges", payload);
    return res.data.data;
  },
  adminCampusUpdateCollege: async (
    collegeId: string,
    payload: { isActive?: boolean; allowedEmailDomains?: string[]; name?: string; city?: string | null },
  ): Promise<CampusCollege> => {
    const res = await http.patch(`/admin/campus/colleges/${collegeId}`, payload);
    return res.data.data;
  },
  adminCampusLeagues: async (): Promise<
    Array<CampusLeagueSummary & { college?: { id: string; name: string; slug: string } }>
  > => {
    const res = await http.get("/admin/campus/leagues");
    return res.data.data || [];
  },
  adminCampusCreateLeague: async (
    collegeId: string,
    payload: {
      name: string;
      slug: string;
      startAt: string;
      maxStudents?: number;
      priceInr?: number;
      paymentStatus?: "PENDING" | "CONFIRMED" | "WAIVED";
      status?: "DRAFT" | "ACTIVE";
    },
  ) => {
    const res = await http.post(`/admin/campus/colleges/${collegeId}/leagues`, payload);
    return res.data.data;
  },
  adminCampusUpdateLeague: async (
    leagueId: string,
    payload: {
      status?: "DRAFT" | "ACTIVE" | "COMPLETED" | "ARCHIVED";
      paymentStatus?: "PENDING" | "CONFIRMED" | "WAIVED" | "REFUNDED";
      paymentNote?: string;
    },
  ) => {
    const res = await http.patch(`/admin/campus/leagues/${leagueId}`, payload);
    return res.data.data;
  },
  adminCampusAssignRole: async (
    collegeId: string,
    payload: { username: string; role: "FACULTY" | "COLLEGE_ADMIN" },
  ) => {
    const res = await http.post(`/admin/campus/colleges/${collegeId}/roles`, payload);
    return res.data.data;
  },
  logout: async () => {
    await http.post("/auth/logout");
  },
  startGithubLogin: (returnTo?: string) => {
    const safeReturn =
      returnTo && /^\/join\/[A-Za-z0-9_-]{6,64}$/.test(returnTo)
        ? `?returnTo=${encodeURIComponent(returnTo)}`
        : "";
    window.location.href = `/api/auth/github${safeReturn}`;
  },
};

export const useData = <T,>(key: string | readonly unknown[], fn: () => Promise<T>) =>
  useQuery({ queryKey: Array.isArray(key) ? key : [key], queryFn: fn });

type Auth = {
  role: Role;
  user: User | null;
  login: () => Promise<User>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  loading: boolean;
};

const AuthContext = createContext<Auth>(null!);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const role: Role = user?.isAdmin ? "admin" : user ? "developer" : "guest";

  const login = async () => {
    const signedInUser = await api.me();
    setUser(signedInUser);
    setLoading(false);
    return signedInUser;
  };

  const refreshUser = async () => {
    const fresh = await api.me();
    setUser(fresh);
  };

  const logout = async () => {
    await api.logout().catch(() => {});
    setUser(null);
  };

  React.useEffect(() => {
    let active = true;
    api
      .me()
      .then((signedInUser) => {
        if (active) setUser(signedInUser);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AuthContext.Provider value={{ role, user, login, refreshUser, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

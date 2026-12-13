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
  mergedPrs?: number;
  totalContributions?: number;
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
  mergedPrs: number;
  totalContributions: number;
  lastSyncedAt: string | null;
  unreadNotifications: number;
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

const http = axios.create({
  baseURL: "/api",
  withCredentials: true,
});

const mapContribution = (c: any): Contribution => ({
  id: c.id,
  userId: c.userId,
  repoName: c.repository?.fullName || "external/repo",
  repoUrl: c.url || c.repository?.url || "#",
  type: c.type === "PULL_REQUEST" ? "PR" : c.type,
  status: c.status,
  title: c.title,
  points: c.points,
  createdAt: String(c.createdAt).slice(0, 10),
  syncedAt: String(c.syncedAt).slice(0, 10),
});

const mapEntry = (u: any, fallbackRank = 1): Entry => ({
  rank: u.rank ?? fallbackRank,
  userId: u.id,
  username: u.username,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
  communityName: u.communityName || "Independent",
  score: u.score ?? 0,
  isBlocked: u.isBlocked,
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
      entries: (res.data.data || []).map((u: any, i: number) => mapEntry(u, i + 1)),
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
  stats: async (): Promise<{ users: number; contributions: number; communities: number }> => {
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
    return (res.data.data || []).map((u: any, i: number) => mapEntry(u, i + 1));
  },
  adminToggleBlock: async (id: string, block: boolean) => {
    await http.patch(`/admin/users/${id}/${block ? "block" : "unblock"}`);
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
  logout: async () => {
    await http.post("/auth/logout");
  },
  startGithubLogin: () => {
    window.location.href = "/api/auth/github";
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
    login().catch(() => setLoading(false));
  }, []);

  return (
    <AuthContext.Provider value={{ role, user, login, refreshUser, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

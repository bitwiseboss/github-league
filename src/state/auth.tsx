import React, { createContext, useContext, useMemo, useState } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Activity, ArrowRight, Bell, Check, ChevronDown, CircleHelp, Copy, Github, LayoutDashboard, Loader2, LogOut, Menu, MoreHorizontal, Settings, Shield, Sparkles, Trophy, Users, X, Zap } from "lucide-react";
import { communities, contributions, me, people, repositories } from "../data/mock";
import type { Community, Contribution, Entry, Repository, Role, User } from "../data/mock";

// Keep all view data behind this small API boundary. When VITE_API_BASE_URL is
// configured, these functions are the only seam that needs replacing.
const pause = <T,>(value: T, ms = 650) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
const storedUser = () => localStorage.getItem("league-demo-session") === "true" ? me : null;
const profileFor = (username: string): User => {
  if (username === me.username) return me;
  const entry = people.find((p) => p.username === username);
  return entry ? { ...me, id: entry.userId, username: entry.username, displayName: entry.username.split("-").map((x) => x[0].toUpperCase() + x.slice(1)).join(" "), avatarUrl: entry.avatarUrl, githubUrl: `https://github.com/${entry.username}`, communityName: entry.communityName, score: entry.score, rank: entry.rank, bio: "Open-source contributor and community builder." } : me;
};
export const api = {
  me: async () => { const user = storedUser(); if (!user) throw new Error("Not signed in"); return pause(user, 350); },
  leaderboard: (): Promise<Entry[]> => pause(people, 700),
  contributions: (): Promise<Contribution[]> => pause(contributions, 750),
  communities: (): Promise<Community[]> => pause(communities, 600),
  profile: (username: string) => pause(profileFor(username), 550),
  repositories: (): Promise<Repository[]> => pause(repositories, 1100),
  stats: () => pause({ users: "12,480", contributions: "86,204", communities: 48 }, 700),
  sync: () => pause({ synced: true }, 1800),
  logout: async () => { localStorage.removeItem("league-demo-session"); },
  startGithubLogin: () => { localStorage.setItem("league-demo-session", "true"); },
};
export const useData = <T,>(key: string, fn: () => Promise<T>) =>
  useQuery({ queryKey: [key], queryFn: fn });

type Auth = {
  role: Role;
  user: User | null;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  promote: () => void;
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
  };
  const logout = async () => {
    await api.logout();
    setUser(null);
  };
  React.useEffect(() => { login().catch(() => setLoading(false)); }, []);
  const promote = () => setUser({ ...me, isAdmin: true });
  return (
    <AuthContext.Provider
      value={{
        role, user,
        login,
        logout,
        promote,
        loading,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

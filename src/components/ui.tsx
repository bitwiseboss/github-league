import React, { createContext, useContext, useMemo, useState } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import axios from "axios";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Activity, ArrowRight, Bell, Check, ChevronDown, CircleHelp, Copy, Github, LayoutDashboard, Loader2, LogOut, Menu, MoreHorizontal, Settings, Shield, Sparkles, Trophy, Users, X, Zap } from "lucide-react";
import { jecrcLeaderboard, me, people } from "../data/mock";
import { api, useAuth, useData } from "../state/auth";

export function useToast() {
  const [message, setMessage] = useState("");
  return {
    message,
    show: (t: string) => {
      setMessage(t);
      setTimeout(() => setMessage(""), 2600);
    },
  };
}

const guestNav = [["How it works", "/about"], ["Contact", "/contact"]];
const memberNav = [["Dashboard", "/dashboard"], ["Community", "/community"], ["Rankings", "/leaderboard"], ["Repositories", "/repositories"]];
function Header() {
  const { role, user, logout, promote } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <span className="brand-mark">
          <Github size={18} />
        </span>
        GitHub League
      </Link>
      <nav className={role === "guest" ? "guest-nav" : "member-nav"}>
        {(role === "guest" ? guestNav : memberNav).map(([t, p]) => (
          <Link key={p} to={p}>
            {t}
          </Link>
        ))}
      </nav>
      <div className="header-actions">
        {role === "guest" ? (
          <Link className="button dark small" to="/login">
            <Github size={16} /> Login with GitHub
          </Link>
        ) : (
          <>
            <Link to="/notifications" className="icon-button">
              <Bell size={18} />
              <i />
            </Link>
            <button className="profile-chip" onClick={() => setOpen(!open)}>
              <img src={user!.avatarUrl} />
              <span>{user!.username}</span>
              <ChevronDown size={15} />
            </button>
            {open && (
              <div className="profile-menu">
                <Link to="/dashboard">Dashboard</Link>
                <Link to="/repositories">GitHub workspace</Link>
                <Link to="/achievements">Achievements</Link>
                <Link to="/profile">Your profile</Link>
                <Link to="/settings">Settings</Link>
                {role === "developer" && (
                  <button onClick={promote}>Preview admin</button>
                )}
                <button onClick={logout}>Log out</button>
              </div>
            )}
          </>
        )}
      </div>
      <button className="mobile-menu" onClick={() => setOpen(!open)}>
        {open ? <X /> : <Menu />}
      </button>
    </header>
  );
}
export function Protected({ admin = false }: { admin?: boolean }) {
  const { role, loading } = useAuth();
  if (loading) return <section className="auth-page"><Loader2 className="spin big" /></section>;
  if (role === "guest") return <Navigate to="/login" replace />;
  if (admin && role !== "admin") return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
export function Layout() {
  return (
    <>
      <Header />
      <main>
        <Outlet />
      </main>
    </>
  );
}
export function Pill({ children }: { children: React.ReactNode }) {
  return <span className="pill">{children}</span>;
}
export function Skeleton() {
  return <div className="skeleton" />;
}
export function Heatmap() {
  const cells = Array.from({ length: 84 }, (_, i) => (i * 13 + i * i) % 5);
  return (
    <div className="heatmap">
      <div className="heatmap-meta">
        <span>Contribution activity</span>
        <span>
          Less <b className="h0" />
          <b className="h1" />
          <b className="h2" />
          <b className="h3" />
          <b className="h4" /> More
        </span>
      </div>
      <div className="heatmap-grid">
        {cells.map((n, i) => (
          <i key={i} className={"h" + n} />
        ))}
      </div>
      <small>824 contributions in the last year</small>
    </div>
  );
}
export function Leaderboard({ compact = false }: { compact?: boolean }) {
  const { data, isLoading, isError, refetch } = useData(
    "leaderboard",
    api.leaderboard,
  );
  const { user } = useAuth();
  const [scope, setScope] = useState("Global");
  const [period, setPeriod] = useState("All-time");
  const [query, setQuery] = useState("");
  let rows = (data || []).filter((p) =>
    p.username.includes(query.toLowerCase()),
  );
  if (scope === "My College" || scope === "My Community")
    rows = jecrcLeaderboard
      .map((member) => ({ rank: member.rank, userId: member.username, username: member.username, avatarUrl: member.avatarUrl, communityName: "JECRC University", score: member.score }))
      .filter((p) => p.username.includes(query.toLowerCase()));
  return (
    <section className={compact ? "leaderboard-card" : "page-content"}>
      {!compact && (
        <>
          <div className="eyebrow">{scope === "Global" ? "Global leaderboard" : "JECRC University leaderboard"}</div>
          <div className="page-heading">
            <div>
              <h1>Find your place in the league.</h1>
              <p>{scope === "Global" ? `${period} rankings for builders making open source better.` : `${period} JECRC-only standings — separate from global rankings.`}</p>
            </div>
          </div>
          <div className="filter-bar">
            <div className="segmented">
              {["Global", "My College", "My Community"].map((x) => (
                <button
                  className={scope === x ? "active" : ""}
                  onClick={() => setScope(x)}
                  key={x}
                >
                  {x}
                </button>
              ))}
            </div>
            <div className="segmented subtle">
              {["This week", "This month", "All-time"].map((x) => (
                <button
                  className={period === x ? "active" : ""}
                  onClick={() => setPeriod(x)}
                  key={x}
                >
                  {x}
                </button>
              ))}
            </div>
            <input
              placeholder="Search developers"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </>
      )}
      <div className="board-head">
        <span>{scope === "Global" ? "Rank" : "JECRC rank"}</span>
        <span>Developer</span>
        <span>Community</span>
        <span>Score</span>
      </div>
      {isLoading ? (
        <>
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </>
      ) : isError ? (
        <div className="empty-state">
          Couldn’t load rankings.{" "}
          <button onClick={() => refetch()}>Try again</button>
        </div>
      ) : rows.length ? (
        rows.slice(0, compact ? 5 : 20).map((row) => (
          <Link
            className={"board-row " + (row.username === user?.username ? "you" : "")}
            key={row.userId}
            to={"/u/" + row.username}
          >
            <strong className={row.rank < 4 ? "medal" : ""}>{row.rank}</strong>
            <span className="identity">
              <img src={row.avatarUrl} />
              <b>@{row.username}</b>
              {row.rank === 1 && <Pill>Top 1%</Pill>}
            </span>
            <span className="community">{row.communityName}</span>
            <span className="score">
              {row.score.toLocaleString()} <Zap size={14} />
            </span>
          </Link>
        ))
      ) : (
        <div className="empty-state">No developers match those filters.</div>
      )}
      {!compact && (
        <div className="pagination">
          <button>← Previous</button>
          <span>Page 1 of 12</span>
          <button>Next →</button>
        </div>
      )}
    </section>
  );
}

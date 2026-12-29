import React, { useState } from "react";
import { Link, Navigate, Outlet } from "react-router-dom";
import { ChevronDown, Github, Loader2, Menu, Bell, X, Zap } from "lucide-react";
import { api, useAuth, useData } from "../state/auth";

export function useToast() {
  const [message, setMessage] = useState("");
  return {
    message,
    show: (t: string) => {
      setMessage(t);
      setTimeout(() => setMessage(""), 3500);
    },
  };
}

const guestNav = [
  ["Explore", "/discover"],
  ["Bounties", "/bounties"],
  ["Talent", "/talent"],
  ["Pricing", "/pricing"],
  ["How it works", "/about"],
];
const memberNav = [
  ["Dashboard", "/dashboard"],
  ["Explore", "/discover"],
  ["Bounties", "/bounties"],
  ["Talent", "/talent"],
  ["Rankings", "/leaderboard"],
  ["Community", "/community"],
];

function Header() {
  const { role, user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { data: summary } = useData(["summary-header", user?.id], async () => {
    if (!user) return null;
    return api.summary();
  });

  const closeAll = () => {
    setMenuOpen(false);
    setMobileOpen(false);
  };

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand" onClick={closeAll}>
          <span className="brand-mark">
            <Github size={18} />
          </span>
          GitHub League
        </Link>
        <nav className={role === "guest" ? "guest-nav" : "member-nav"}>
          {(role === "guest" ? guestNav : memberNav).map(([t, p]) => (
            <Link key={p} to={p} onClick={closeAll}>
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
              <Link to="/notifications" className="icon-button" aria-label="Notifications">
                <Bell size={18} />
                {(summary?.unreadNotifications ?? 0) > 0 && <i />}
              </Link>
              <button className="profile-chip" onClick={() => setMenuOpen(!menuOpen)}>
                <img src={user!.avatarUrl} alt={user!.username} />
                <span>@{user!.username}</span>
                <ChevronDown size={15} />
              </button>
              {menuOpen && (
                <div className="profile-menu" onClick={() => setMenuOpen(false)}>
                  <Link to="/dashboard">Dashboard</Link>
                  <Link to="/discover">Explore &amp; Quests</Link>
                  <Link to="/bounties">Bounties</Link>
                  <Link to="/talent">Talent Pool</Link>
                  <Link to="/repositories">GitHub repos</Link>
                  <Link to="/campus">Campus Leagues</Link>
                  <Link to="/universities">Communities</Link>
                  <Link to="/achievements">Achievements</Link>
                  <Link to="/pricing">Plans &amp; Pro</Link>
                  <Link to="/profile">Your profile</Link>
                  <Link to="/settings">Settings</Link>
                  {role === "admin" && <Link to="/admin">Admin console</Link>}
                  <button onClick={logout}>Log out</button>
                </div>
              )}
            </>
          )}
        </div>
        <button
          className="mobile-menu"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X /> : <Menu />}
        </button>
      </header>
      {mobileOpen && (
        <nav className="mobile-drawer" aria-label="Mobile navigation">
          {role === "guest" ? (
            <>
              {guestNav.map(([t, p]) => (
                <Link key={p} to={p} onClick={closeAll}>
                  {t}
                </Link>
              ))}
              <Link to="/leaderboard" onClick={closeAll}>
                Rankings
              </Link>
              <Link className="button dark full" to="/login" onClick={closeAll}>
                <Github size={16} /> Login with GitHub
              </Link>
            </>
          ) : (
            <>
              <div className="mobile-user-row">
                <img src={user!.avatarUrl} alt={user!.username} />
                <span>
                  <b>{user!.displayName}</b>
                  <small>@{user!.username}</small>
                </span>
              </div>
              {memberNav.map(([t, p]) => (
                <Link key={p} to={p} onClick={closeAll}>
                  {t}
                </Link>
              ))}
              <Link to="/repositories" onClick={closeAll}>
                GitHub repos
              </Link>
              <Link to="/notifications" onClick={closeAll}>
                Notifications &amp; Inbox
              </Link>
              <Link to="/pricing" onClick={closeAll}>
                Plans &amp; Pro
              </Link>
              <Link to="/profile" onClick={closeAll}>
                Your profile
              </Link>
              <Link to="/settings" onClick={closeAll}>
                Settings
              </Link>
              {role === "admin" && (
                <Link to="/admin" onClick={closeAll}>
                  Admin console
                </Link>
              )}
              <button
                className="button ghost full"
                onClick={() => {
                  closeAll();
                  logout();
                }}
              >
                Log out
              </button>
            </>
          )}
        </nav>
      )}
    </>
  );
}

export function Protected({ admin = false }: { admin?: boolean }) {
  const { role, loading } = useAuth();
  if (loading)
    return (
      <section className="auth-page">
        <Loader2 className="spin big" />
      </section>
    );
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

export function Heatmap({
  cells,
  totalCount,
}: {
  cells?: number[];
  totalCount?: number;
}) {
  const grid = cells && cells.length === 84 ? cells : Array.from({ length: 84 }, () => 0);
  return (
    <div className="heatmap">
      <div className="heatmap-meta">
        <span>External contribution activity</span>
        <span>
          Less <b className="h0" />
          <b className="h1" />
          <b className="h2" />
          <b className="h3" />
          <b className="h4" /> More
        </span>
      </div>
      <div className="heatmap-grid">
        {grid.map((n, i) => (
          <i key={i} className={"h" + n} />
        ))}
      </div>
      <small>{totalCount ?? 0} external contributions synced</small>
    </div>
  );
}

export function Leaderboard({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const [scope, setScope] = useState<"Global" | "My Community">("Global");
  const [query, setQuery] = useState("");
  const [pageNum, setPageNum] = useState(1);

  const apiScope = scope === "My Community" && user?.communityId ? "community" : "global";
  const { data, isLoading, isError, refetch } = useData(
    ["leaderboard", apiScope, user?.communityId, query, pageNum],
    () =>
      api.leaderboard({
        scope: apiScope,
        communityId: user?.communityId,
        search: query,
        page: pageNum,
      }),
  );

  const rows = data?.entries || [];
  const total = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <section className={compact ? "leaderboard-card" : "page-content"}>
      {!compact && (
        <>
          <div className="eyebrow">
            {scope === "Global"
              ? "Global leaderboard"
              : `${user?.communityName || "Community"} leaderboard`}
          </div>
          <div className="page-heading">
            <div>
              <h1>Find your place in the league.</h1>
              <p>
                {scope === "Global"
                  ? "Live rankings across every developer connected to GitHub League."
                  : `Rankings filtered to ${user?.communityName || "your community"}.`}
              </p>
            </div>
          </div>
          <div className="filter-bar">
            <div className="segmented">
              {(["Global", "My Community"] as const).map((x) => (
                <button
                  className={scope === x ? "active" : ""}
                  onClick={() => {
                    setScope(x);
                    setPageNum(1);
                  }}
                  key={x}
                >
                  {x}
                </button>
              ))}
            </div>
            <input
              placeholder="Search developers by GitHub username"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPageNum(1);
              }}
            />
          </div>
        </>
      )}
      <div className="board-head">
        <span>Rank</span>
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
              <img src={row.avatarUrl} alt={row.username} />
              <b>@{row.username}</b>
              {row.rank === 1 && <Pill>Leader</Pill>}
              {row.openToWork && <Pill>Open to work</Pill>}
            </span>
            <span className="community">{row.communityName || "Independent"}</span>
            <span className="score">
              {row.score.toLocaleString()} <Zap size={14} />
            </span>
          </Link>
        ))
      ) : (
        <div className="empty-state">
          No developers match those filters yet. Sync your GitHub account to appear here!
        </div>
      )}
      {!compact && (
        <div className="pagination">
          <button disabled={pageNum <= 1} onClick={() => setPageNum((p) => p - 1)}>
            ← Previous
          </button>
          <span>
            Page {pageNum} of {totalPages}
          </span>
          <button disabled={pageNum >= totalPages} onClick={() => setPageNum((p) => p + 1)}>
            Next →
          </button>
        </div>
      )}
    </section>
  );
}

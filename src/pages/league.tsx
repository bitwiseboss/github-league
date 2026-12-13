import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Award, Check, ChevronRight, Code2, Github, Loader2, MapPin, Search, Star, Users, Zap } from "lucide-react";
import { api, useAuth, useData } from "../state/auth";
import { Pill, Skeleton, useToast } from "../components/ui";

export function Universities() {
  const { user } = useAuth();
  const { data: list = [], isLoading } = useData("communities", api.communities);
  const [query, setQuery] = useState("");
  const ranked = [...list]
    .sort((a, b) => (b.totalScore ?? 0) - (a.totalScore ?? 0) || b.memberCount - a.memberCount)
    .map((c, idx) => ({ ...c, rank: idx + 1 }));
  const rows = ranked.filter((u) => u.name.toLowerCase().includes(query.toLowerCase()));
  const featured = ranked.find((c) => c.id === user?.communityId) || ranked[0];

  return (
    <section className="page-content university-page">
      <Pill>
        <MapPin size={13} /> COMMUNITIES
      </Pill>
      <div className="page-heading">
        <div>
          <h1>Communities building in public.</h1>
          <p>Live developer communities ranked by combined open-source score.</p>
        </div>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a community" />
      </div>
      {featured && (
        <div className="university-hero">
          <div>
            <span>{featured.name.toUpperCase()}</span>
            <h2>#{featured.rank} on GitHub League</h2>
            <p>
              {featured.memberCount} builders earned {(featured.totalScore ?? 0).toLocaleString()} league points.
            </p>
            <Link className="button lime" to="/university/jecrc">
              Explore {featured.name} <ChevronRight size={17} />
            </Link>
          </div>
          <div className="u-score">
            <strong>{(featured.totalScore ?? 0).toLocaleString()}</strong>
            <small>league points</small>
            <b>{featured.memberCount} members</b>
          </div>
        </div>
      )}
      {isLoading ? (
        <Skeleton />
      ) : (
        <div className="university-table">
          <div className="university-row table-label">
            <span>Rank</span>
            <span>Community</span>
            <span>Builders</span>
            <span>League score</span>
            <span>Joined</span>
          </div>
          {rows.map((u) => (
            <Link
              className={"university-row " + (u.id === user?.communityId ? "featured" : "")}
              key={u.id}
              to={u.id === user?.communityId ? "/university/jecrc" : "/leaderboard"}
            >
              <strong>#{u.rank}</strong>
              <span className="university-name">
                <i style={{ background: "#1d9a6c" }} /> <b>{u.name}</b>
                {u.id === user?.communityId && <Pill>Your community</Pill>}
              </span>
              <span>{u.memberCount}</span>
              <b>{(u.totalScore ?? 0).toLocaleString()}</b>
              <span>{String(u.createdAt).slice(0, 10)}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export function UniversityProfile() {
  const { user } = useAuth();
  const { data: list = [] } = useData("communities", api.communities);
  const current = list.find((c) => c.id === user?.communityId) || list[0];

  return (
    <section className="page-content university-page">
      <Link className="back-link" to="/universities">
        ← All communities
      </Link>
      <div className="college-banner">
        <div className="college-seal">{(current?.name || "G")[0]}</div>
        <div>
          <Pill>COMMUNITY</Pill>
          <h1>{current?.name || "Your Community"}</h1>
          <p>{current?.description || "A developer community collaborating on open source."}</p>
        </div>
        <div className="college-actions">
          <Link className="button ghost" to="/university/jecrc/members">
            <Users size={16} /> Members
          </Link>
          <Link className="button dark" to="/university/jecrc/rankings">
            <Zap size={16} /> Community rankings
          </Link>
        </div>
      </div>
      <div className="stat-grid">
        <article className="stat">
          <span>Community score</span>
          <strong>{(current?.totalScore ?? 0).toLocaleString()}</strong>
          <small className="positive">Combined member pts</small>
        </article>
        <article className="stat">
          <span>Active builders</span>
          <strong>{current?.memberCount ?? 0}</strong>
          <small>Connected via GitHub</small>
        </article>
      </div>
    </section>
  );
}

export function CollegeRankings() {
  const { user } = useAuth();
  const { data: members = [], isLoading } = useData(
    ["community-members", user?.communityId],
    async () => (user?.communityId ? api.communityMembers(user.communityId) : []),
  );

  return (
    <section className="page-content college-ranking">
      <Link className="back-link" to="/university/jecrc">
        ← {user?.communityName || "Community"}
      </Link>
      <div className="college-ranking-hero">
        <div>
          <Pill>
            <Zap size={13} /> {user?.communityName || "COMMUNITY"}
          </Pill>
          <h1>Community leaderboard.</h1>
          <p>Live rankings of members inside your community.</p>
        </div>
      </div>
      {isLoading ? (
        <Skeleton />
      ) : members.length ? (
        <div className="college-ranking-table">
          <div className="college-rank-row rank-label">
            <span>Rank</span>
            <span>Builder</span>
            <span>Community</span>
            <span>Score</span>
            <span>GitHub</span>
          </div>
          {members.map((member) => (
            <Link
              className={"college-rank-row " + (member.username === user?.username ? "your-college-rank" : "")}
              to={member.username === user?.username ? "/profile" : "/u/" + member.username}
              key={member.id}
            >
              <strong className={member.rank < 4 ? "rank-medal" : ""}>#{member.rank}</strong>
              <span className="college-identity">
                <img src={member.avatarUrl} alt={member.username} />
                <span>
                  <b>{member.displayName}</b>
                  <small>@{member.username}</small>
                </span>
                {member.username === user?.username && <Pill>You</Pill>}
              </span>
              <span>{member.communityName || "—"}</span>
              <b>{member.score.toLocaleString()}</b>
              <span>View →</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="empty-state">Join a community to see member rankings.</div>
      )}
    </section>
  );
}

export function Members() {
  const { user } = useAuth();
  const { data: members = [], isLoading } = useData(
    ["community-members", user?.communityId],
    async () => (user?.communityId ? api.communityMembers(user.communityId) : []),
  );
  const [query, setQuery] = useState("");
  const result = members.filter((m) =>
    `${m.displayName} ${m.username} ${m.bio || ""}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <section className="page-content members-page">
      <Link className="back-link" to="/university/jecrc">
        ← {user?.communityName || "Community"}
      </Link>
      <div className="members-heading">
        <div>
          <Pill>
            <Users size={13} /> MEMBER DIRECTORY
          </Pill>
          <h1>Find your next collaborator.</h1>
          <p>Real GitHub builders in {user?.communityName || "your community"}.</p>
        </div>
        <div className="member-count">
          <strong>{members.length}</strong>
          <span>builders in community</span>
        </div>
      </div>
      <div className="member-filters">
        <label>
          <Search size={17} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or GitHub handle" />
        </label>
        <span>{result.length} matching builders</span>
      </div>
      {isLoading ? (
        <Skeleton />
      ) : result.length ? (
        <div className="member-grid">
          {result.map((member) => (
            <article className="member-card" key={member.id}>
              <div className="member-top">
                <img src={member.avatarUrl} alt={member.username} />
                <span className="availability">Rank #{member.rank}</span>
              </div>
              <h3>{member.displayName}</h3>
              <a href={member.githubUrl} target="_blank" rel="noreferrer">
                @{member.username}
              </a>
              <p>{member.bio || "Open-source developer"}</p>
              <div className="member-footer">
                <span>
                  <Zap size={14} /> {member.score.toLocaleString()} pts
                </span>
                <Link className="button dark" to={"/u/" + member.username}>
                  View profile
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">No community members match that search yet.</div>
      )}
    </section>
  );
}

export function Repositories() {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const { data: list = [], isLoading, refetch } = useData(["repositories", user?.id], api.repositories);
  const [syncing, setSyncing] = useState(false);
  const toast = useToast();

  const handleSync = async () => {
    setSyncing(true);
    try {
      const [res] = await Promise.all([api.sync(), refetch()]);
      await Promise.all([
        refreshUser(),
        queryClient.invalidateQueries({ queryKey: ["contribs"] }),
        queryClient.invalidateQueries({ queryKey: ["summary"] }),
      ]);
      toast.show(`Synced ${res.syncedCount} external contributions`);
    } catch {
      toast.show("Sync failed — please try again in a moment");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section className="page-content repo-page">
      <div className="page-heading">
        <div>
          <Pill>
            <Github size={13} /> GITHUB WORKSPACE
          </Pill>
          <h1>Your GitHub repositories.</h1>
          <p>
            Showing your real public repositories from GitHub. Note: contributions to your own
            repositories are excluded from league points to keep rankings fair.
          </p>
        </div>
        <button className="button dark" disabled={syncing} onClick={handleSync}>
          {syncing ? <Loader2 className="spin" /> : <Github size={17} />}{" "}
          {syncing ? "Syncing GitHub…" : "Sync repositories & activity"}
        </button>
      </div>
      <div className="sync-status">
        <span className="pulse" /> GitHub connected as <b>@{user?.username}</b>
        <span>{list.length} public repositories found</span>
        <button onClick={handleSync} disabled={syncing}>
          Sync contribution activity
        </button>
      </div>
      <div className="repo-grid">
        {isLoading ? (
          [1, 2, 3].map((x) => <Skeleton key={x} />)
        ) : list.length ? (
          list.map((repo) => (
            <a href={repo.url} target="_blank" rel="noreferrer" className="repo-card" key={repo.id}>
              <div className="repo-card-top">
                <Code2 />
                <span className="track active">
                  <Check size={14} /> Connected
                </span>
              </div>
              <h3>{repo.name}</h3>
              <p>{repo.description}</p>
              <div className="repo-meta">
                <span>
                  <i /> {repo.language}
                </span>
                <span>
                  <Star size={14} /> {repo.stars.toLocaleString()}
                </span>
                <span>{repo.forks.toLocaleString()} forks</span>
              </div>
              <small>Updated {repo.lastSync}</small>
            </a>
          ))
        ) : (
          <div className="empty-state">No public repositories found on @{user?.username}.</div>
        )}
      </div>
      {toast.message && (
        <div className="toast">
          <Check /> {toast.message}
        </div>
      )}
    </section>
  );
}

export function Achievements() {
  const { user } = useAuth();
  const { data: summary } = useData("summary", api.summary);
  const merged = summary?.mergedPrs ?? 0;
  const total = summary?.totalContributions ?? 0;
  const score = summary?.score ?? user?.score ?? 0;

  const badges: Array<[string, string, string]> = [
    ["Connected GitHub", "Sign in with your real GitHub OAuth account", "Unlocked"],
    ["Community member", "Join a local or college developer community", user?.communityId ? "Unlocked" : "Join in settings"],
    ["First external merge", "Have 1 external pull request merged", merged >= 1 ? "Unlocked" : `${merged} / 1`],
    ["Active contributor", "Sync 5 external PRs, issues, or reviews", total >= 5 ? "Unlocked" : `${total} / 5`],
    ["Half-century scorer", "Reach 50 league points", score >= 50 ? "Unlocked" : `${score} / 50`],
    ["League veteran", "Reach 200 league points", score >= 200 ? "Unlocked" : `${score} / 200`],
  ];

  const unlockedCount = badges.filter((b) => b[2] === "Unlocked").length;
  const pct = Math.round((unlockedCount / badges.length) * 100);

  return (
    <section className="page-content">
      <Pill>
        <Award size={13} /> ACHIEVEMENTS
      </Pill>
      <h1>Every contribution tells a story.</h1>
      <p className="page-intro">
        Real milestones unlocked automatically from your synced GitHub contributions.
      </p>
      <div className="achievement-summary">
        <Award />
        <div>
          <b>
            {unlockedCount} of {badges.length} badges unlocked
          </b>
          <span>Keep contributing to external open-source repositories to unlock more.</span>
        </div>
        <strong>{pct}%</strong>
      </div>
      <div className="badge-grid">
        {badges.map(([title, desc, status], i) => (
          <article className={status === "Unlocked" ? "badge-card unlocked" : "badge-card"} key={title}>
            <div className="badge-icon">{i < 2 ? <Award /> : <Zap />}</div>
            <Pill>{status}</Pill>
            <h3>{title}</h3>
            <p>{desc}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

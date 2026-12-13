import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Activity, ArrowRight, Bell, Check, CircleHelp, Copy, Loader2 } from "lucide-react";
import { api, useAuth, useData, type User } from "../state/auth";
import { Heatmap, Pill, Skeleton, useToast } from "../components/ui";

export function Dashboard() {
  const queryClient = useQueryClient();
  const { user, refreshUser } = useAuth();
  const { data: items = [], isLoading: itemsLoading } = useData("contribs", api.contributions);
  const { data: summary, isLoading: summaryLoading } = useData("summary", api.summary);
  const toast = useToast();
  const [syncing, setSyncing] = useState(false);

  const handleSync = () => {
    setSyncing(true);
    api
      .sync()
      .then(async (res) => {
        await Promise.all([
          refreshUser(),
          queryClient.invalidateQueries({ queryKey: ["contribs"] }),
          queryClient.invalidateQueries({ queryKey: ["summary"] }),
          queryClient.invalidateQueries({ queryKey: ["leaderboard"] }),
          queryClient.invalidateQueries({ queryKey: ["notifications"] }),
        ]);
        toast.show(`Synced ${res.syncedCount} external contributions (${res.score} pts)`);
      })
      .catch(() => toast.show("Couldn’t sync GitHub right now. Please try again in a moment."))
      .finally(() => setSyncing(false));
  };

  const lastSyncedLabel = summary?.lastSyncedAt
    ? new Date(summary.lastSyncedAt).toLocaleString()
    : "Not synced yet";

  return (
    <section className="page-content dashboard">
      <div className="page-heading">
        <div>
          <Pill>WELCOME BACK, {user?.displayName?.toUpperCase() || user?.username?.toUpperCase()}</Pill>
          <h1>Keep the momentum going.</h1>
          <p>
            Connected as <b>@{user?.username}</b>
            {user?.communityName ? ` · ${user.communityName}` : ""}.
          </p>
        </div>
        <button className="button dark" disabled={syncing} onClick={handleSync}>
          {syncing ? <Loader2 className="spin" /> : <Activity size={17} />}{" "}
          {syncing ? "Syncing GitHub…" : "Sync now"}
        </button>
      </div>
      <div className="stat-grid">
        {[
          ["Total score", (summary?.score ?? user?.score ?? 0).toLocaleString(), "External open-source pts"],
          ["Current rank", `#${summary?.rank ?? user?.rank ?? 1}`, "Global standing"],
          ["This week's points", `+${summary?.weeklyPoints ?? 0}`, "Last 7 days"],
          ["GitHub sync", summary?.lastSyncedAt ? "Synced" : "Pending", lastSyncedLabel],
        ].map(([label, value, meta], i) => (
          <article key={label} className="stat">
            <span>{label}</span>
            <strong>{summaryLoading ? "—" : value}</strong>
            <small className={i < 3 ? "positive" : ""}>{meta}</small>
          </article>
        ))}
      </div>
      <div className="dash-grid">
        <article className="panel heat">
          <Heatmap cells={summary?.heatmap} totalCount={summary?.totalContributions ?? 0} />
        </article>
        <article className="panel">
          <div className="panel-title">
            <div>
              <span>Score growth</span>
              <h3>{summary?.score ?? 0} total pts</h3>
            </div>
            <Pill>{summary?.mergedPrs ?? 0} merged PRs</Pill>
          </div>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={summary?.trend || []}>
                <defs>
                  <linearGradient id="score" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#1D9A6C" stopOpacity=".35" />
                    <stop offset="100%" stopColor="#1D9A6C" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <XAxis dataKey="week" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "#98A2B3" }} />
                <Tooltip />
                <Area type="monotone" dataKey="score" stroke="#1D9A6C" strokeWidth={3} fill="url(#score)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </article>
      </div>
      <article className="panel activity-feed">
        <div className="panel-title">
          <div>
            <span>Recent activity</span>
            <h3>Your latest external impact</h3>
          </div>
          <Link to="/contributions">
            View all <ArrowRight size={14} />
          </Link>
        </div>
        {itemsLoading ? (
          <Skeleton />
        ) : items.length ? (
          items.slice(0, 5).map((c) => (
            <a href={c.repoUrl} target="_blank" rel="noreferrer" className="activity-row" key={c.id}>
              <span className={"type " + c.type}>
                {c.type === "PR" ? "↗" : c.type === "ISSUE" ? "!" : "✓"}
              </span>
              <div>
                <b>{c.title}</b>
                <small>
                  {c.repoName} · {c.createdAt}
                </small>
              </div>
              <strong>+{c.points}</strong>
            </a>
          ))
        ) : (
          <div className="empty-state">
            No external PRs, issues, or reviews synced yet. Click <b>Sync now</b> above to scan your public GitHub activity (contributions to repositories owned by other users/orgs earn points).
          </div>
        )}
      </article>
      {toast.message && (
        <div className="toast">
          <Check /> {toast.message}
        </div>
      )}
    </section>
  );
}

export function Contributions() {
  const { data = [], isLoading, isError, refetch } = useData("contribs", api.contributions);
  const [type, setType] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [repo, setRepo] = useState("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(0);
  const repos = [...new Set(data.map((x) => x.repoName))];
  const filtered = data
    .filter(
      (x) =>
        (type === "ALL" || x.type === type) &&
        (status === "ALL" || x.status === status) &&
        (repo === "ALL" || x.repoName === repo) &&
        (!from || x.createdAt >= from) &&
        (!to || x.createdAt <= to),
    )
    .sort((a, b) =>
      sort === "points"
        ? b.points - a.points
        : sort === "oldest"
          ? a.createdAt.localeCompare(b.createdAt)
          : b.createdAt.localeCompare(a.createdAt),
    );
  const visible = filtered.slice(page * 10, page * 10 + 10);

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>CONTRIBUTIONS</Pill>
          <h1>Your contribution history.</h1>
          <p>External pull requests, issues, and reviews synced from your GitHub account.</p>
        </div>
      </div>
      <div className="filter-bar table-filters">
        <select
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(0);
          }}
        >
          <option value="ALL">All types</option>
          <option>PR</option>
          <option>ISSUE</option>
          <option>REVIEW</option>
        </select>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(0);
          }}
        >
          <option value="ALL">All statuses</option>
          <option>MERGED</option>
          <option>CLOSED</option>
          <option>OPEN</option>
        </select>
        <select value={repo} onChange={(e) => setRepo(e.target.value)}>
          <option value="ALL">All repositories</option>
          {repos.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="points">Most points</option>
        </select>
      </div>
      <div className="data-table">
        <div className="table-head">
          <span>Contribution</span>
          <span>Type</span>
          <span>Status</span>
          <span>Date</span>
          <span>Points</span>
        </div>
        {isLoading ? (
          <Skeleton />
        ) : isError ? (
          <div className="empty-state">
            Couldn’t load contributions. <button onClick={() => refetch()}>Try again</button>
          </div>
        ) : visible.length ? (
          visible.map((c) => (
            <a href={c.repoUrl} target="_blank" rel="noreferrer" className="table-row" key={c.id}>
              <span>
                <b>{c.title}</b>
                <small>{c.repoName}</small>
              </span>
              <span>
                <Pill>{c.type}</Pill>
              </span>
              <span className={"status " + c.status}>{c.status.toLowerCase()}</span>
              <span>{c.createdAt}</span>
              <strong>+{c.points}</strong>
            </a>
          ))
        ) : (
          <div className="empty-state">No contributions match these filters.</div>
        )}
      </div>
      <div className="pagination">
        <button disabled={!page} onClick={() => setPage(page - 1)}>
          ← Previous
        </button>
        <span>{filtered.length ? `Page ${page + 1} of ${Math.ceil(filtered.length / 10)}` : "No results"}</span>
        <button disabled={(page + 1) * 10 >= filtered.length} onClick={() => setPage(page + 1)}>
          Next →
        </button>
      </div>
    </section>
  );
}

export function Profile({ editable = false }: { editable?: boolean }) {
  const { username } = useParams();
  const { user: currentUser, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const target = username || currentUser?.username || "";
  const { data: user, isLoading, isError } = useData(["profile", target], () => api.profile(target));
  const toast = useToast();
  const [editing, setEditing] = useState(false);

  if (isLoading)
    return (
      <section className="page-content">
        <Skeleton />
      </section>
    );

  if (isError || !user)
    return (
      <section className="page-content">
        <div className="empty-state">Developer profile not found or set to private.</div>
      </section>
    );

  const badges: string[] = [];
  if ((user.mergedPrs ?? 0) >= 1) badges.push("First merge");
  if ((user.totalContributions ?? 0) >= 5) badges.push("Active builder");
  if (user.score >= 50) badges.push("50+ league pts");
  if (user.communityName) badges.push("Community member");
  if (badges.length === 0) badges.push("Joined GitHub League");

  return (
    <section className="page-content profile">
      <div className="profile-cover" />
      <div className="profile-header">
        <img src={user.avatarUrl} alt={user.username} />
        <div>
          <Pill>{user.communityName || "Independent"}</Pill>
          <h1>{user.displayName}</h1>
          <p>
            @{user.username} ·{" "}
            <a href={user.githubUrl} target="_blank" rel="noreferrer">
              github.com/{user.username}
            </a>
          </p>
        </div>
        <div className="profile-actions">
          {editable && (
            <button className="button ghost" onClick={() => setEditing(!editing)}>
              {editing ? "Cancel" : "Edit profile"}
            </button>
          )}
          <button
            className="button dark"
            onClick={() => {
              navigator.clipboard?.writeText(window.location.origin + "/u/" + user.username);
              toast.show("Shareable link copied");
            }}
          >
            <Copy size={15} /> Share
          </button>
        </div>
      </div>
      {editing ? (
        <ProfileEditor
          user={user}
          done={async () => {
            setEditing(false);
            await Promise.all([
              refreshUser(),
              queryClient.invalidateQueries({ queryKey: ["profile", target] }),
            ]);
            toast.show("Profile updated");
          }}
        />
      ) : (
        <>
          <p className="bio">
            {user.bio || "Open-source developer connected to GitHub League."}
          </p>
          <div className="stat-grid profile-stats">
            {[
              ["Current rank", "#" + user.rank],
              ["Total score", user.score.toLocaleString()],
              ["Merged PRs", String(user.mergedPrs ?? 0)],
              ["Synced items", String(user.totalContributions ?? 0)],
            ].map(([a, b]) => (
              <article className="stat" key={a}>
                <span>{a}</span>
                <strong>{b}</strong>
              </article>
            ))}
          </div>
          <div className="dash-grid">
            <article className="panel heat">
              <Heatmap cells={user.heatmap} totalCount={user.totalContributions ?? 0} />
            </article>
            <article className="panel badges">
              <span>Achievements</span>
              <div>
                {badges.map((b) => (
                  <Pill key={b}>{b}</Pill>
                ))}
              </div>
            </article>
          </div>
        </>
      )}
      {toast.message && (
        <div className="toast">
          <Check /> {toast.message}
        </div>
      )}
    </section>
  );
}

export function ProfileEditor({ user, done }: { user: User; done: () => void | Promise<void> }) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio || "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [isPublic, setIsPublic] = useState(user.visibility === "public");
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="form-card edit-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          await api.updateProfile({
            displayName: displayName.trim(),
            bio: bio.trim(),
            avatarUrl: avatarUrl.trim(),
            visibility: isPublic ? "public" : "private",
          });
          await done();
        } finally {
          setSaving(false);
        }
      }}
    >
      <label>
        Display name
        <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
      </label>
      <label>
        Bio
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} />
      </label>
      <label>
        Avatar URL
        <input value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} />
      </label>
      <label className="switch-label">
        Public profile{" "}
        <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
        <i />
      </label>
      <button className="button dark" disabled={saving}>
        {saving ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}

export function SettingsPage() {
  const { user, refreshUser, logout } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [modal, setModal] = useState("");
  const [isPublic, setIsPublic] = useState(user?.visibility !== "private");

  return (
    <section className="page-content narrow">
      <Pill>SETTINGS</Pill>
      <h1>Account settings.</h1>
      <div className="settings-card">
        <h3>Connected GitHub account</h3>
        <div className="connected">
          <img src={user?.avatarUrl} alt={user?.username} />
          <span>
            <b>@{user?.username}</b>
            <small>
              Connected via GitHub OAuth · {user?.communityName || "No community selected"}
            </small>
          </span>
          <Link className="button ghost" to="/onboarding">
            Change community
          </Link>
        </div>
      </div>
      <div className="settings-card">
        <h3>Privacy</h3>
        <label className="switch-label">
          Show my profile on public leaderboards
          <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
          <i />
        </label>
      </div>
      <div className="settings-card danger">
        <h3>Danger zone</h3>
        <p>Deleting your account permanently removes your profile and synced history from GitHub League.</p>
        <button className="button danger-btn" onClick={() => setModal("delete")}>
          Delete account
        </button>
      </div>
      <button
        className="button dark"
        onClick={async () => {
          await api.updateProfile({ visibility: isPublic ? "public" : "private" });
          await refreshUser();
          toast.show("Preferences saved");
        }}
      >
        Save preferences
      </button>
      {modal && (
        <Modal
          text="Delete your account? This cannot be undone."
          requireText={user?.username}
          close={() => setModal("")}
          confirm={async () => {
            setModal("");
            await api.deleteAccount();
            await logout();
            nav("/", { replace: true });
          }}
        />
      )}
      {toast.message && (
        <div className="toast">
          <Check /> {toast.message}
        </div>
      )}
    </section>
  );
}

export function Notifications() {
  const queryClient = useQueryClient();
  const { data: notes = [], isLoading } = useData("notifications", api.notifications);

  const markOne = async (id: string) => {
    await api.markNotificationRead(id);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["summary-header"] }),
    ]);
  };

  const markAll = async () => {
    await api.markAllNotificationsRead();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["summary-header"] }),
    ]);
  };

  return (
    <section className="page-content narrow">
      <div className="page-heading">
        <div>
          <Pill>NOTIFICATIONS</Pill>
          <h1>Stay in the loop.</h1>
        </div>
        <button className="button ghost" onClick={markAll} disabled={!notes.some((n) => !n.isRead)}>
          Mark all read
        </button>
      </div>
      {isLoading ? (
        <Skeleton />
      ) : notes.length ? (
        <div className="notifications">
          {notes.map((n) => (
            <button
              className={!n.isRead ? "unread" : ""}
              onClick={() => !n.isRead && markOne(n.id)}
              key={n.id}
            >
              <Bell />
              <span>
                {n.message}
                <small>{new Date(n.createdAt).toLocaleString()}</small>
              </span>
              {!n.isRead && <i />}
            </button>
          ))}
        </div>
      ) : (
        <div className="empty-state">No notifications yet.</div>
      )}
    </section>
  );
}

export function Modal({
  text,
  close,
  confirm,
  requireText,
}: {
  text: string;
  close: () => void;
  confirm: () => void;
  requireText?: string;
}) {
  const [value, setValue] = useState("");
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal">
        <CircleHelp />
        <h3>{text}</h3>
        {requireText && (
          <label>
            Type <b>{requireText}</b> to confirm
            <input value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
          </label>
        )}
        <div>
          <button className="button ghost" onClick={close}>
            Cancel
          </button>
          <button className="button dark" disabled={!!requireText && value !== requireText} onClick={confirm}>
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}

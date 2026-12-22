import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Activity, ArrowRight, Bell, Briefcase, Check, CircleHelp, Copy, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { api, extractApiError, safeHref, useAuth, useData, type User } from "../state/auth";
import { Heatmap, Pill, Skeleton, useToast } from "../components/ui";

export function Dashboard() {
  const queryClient = useQueryClient();
  const { user, refreshUser } = useAuth();
  const { data: items = [], isLoading: itemsLoading } = useData("contribs", api.contributions);
  const { data: summary, isLoading: summaryLoading } = useData("summary", api.summary);
  const { data: quests = [] } = useData(["quests", user?.id], api.quests);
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
          queryClient.invalidateQueries({ queryKey: ["quests"] }),
          queryClient.invalidateQueries({ queryKey: ["leaderboard"] }),
          queryClient.invalidateQueries({ queryKey: ["notifications"] }),
        ]);
        toast.show(`Synced ${res.syncedCount} external contributions (${res.score} pts)`);
      })
      .catch(() => toast.show("Couldn’t sync GitHub right now. Please try again in a moment."))
      .finally(() => setSyncing(false));
  };

  const badgeUrl = `${window.location.origin}/api/badge/${user?.username || "you"}.svg`;
  const badgeMarkdown = `[![GitHub League](${badgeUrl})](${window.location.origin}/u/${user?.username || "you"})`;
  const viewsVal = summary?.profileViews ?? user?.profileViews ?? null;

  return (
    <section className="page-content dashboard">
      <div className="page-heading">
        <div>
          <Pill>WELCOME BACK, {user?.displayName?.toUpperCase() || user?.username?.toUpperCase()}</Pill>
          <h1>Keep the momentum going.</h1>
          <p>
            Connected as <b>@{user?.username}</b>
            {user?.communityName ? ` · ${user.communityName}` : ""} ·{" "}
            <Link to="/pricing" className="text-link">
              Plan: {(user?.plan || "free").toUpperCase()}
            </Link>
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link className="button ghost" to="/discover">
            Find Good First Issues
          </Link>
          <button className="button dark" disabled={syncing} onClick={handleSync}>
            {syncing ? <Loader2 className="spin" /> : <Activity size={17} />}{" "}
            {syncing ? "Syncing GitHub…" : "Sync now"}
          </button>
        </div>
      </div>

      <div className="stat-grid">
        {[
          ["Total score", (summary?.score ?? user?.score ?? 0).toLocaleString(), `+${summary?.weeklyPoints ?? 0} pts this week`],
          ["Current rank", `#${summary?.rank ?? user?.rank ?? 1}`, `${summary?.weeklyStreak ?? 0} week active streak`],
          [
            "Profile views",
            viewsVal === null ? "Pro" : String(viewsVal),
            viewsVal === null ? "Upgrade to Pro for visitor stats" : `${summary?.outreachCount ?? 0} recruiter messages`,
          ],
          ["Merged PRs", String(summary?.mergedPrs ?? 0), `${summary?.totalContributions ?? 0} synced items`],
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

      <div className="dash-grid">
        <article className="panel badge-embed-panel">
          <div className="panel-title">
            <div>
              <span>Viral Proof-of-Work</span>
              <h3>Embed in your GitHub Profile README</h3>
            </div>
            <button
              className="button dark small"
              onClick={() => {
                navigator.clipboard?.writeText(badgeMarkdown);
                toast.show("README Markdown copied!");
              }}
            >
              <Copy size={14} /> Copy Markdown
            </button>
          </div>
          {user && (
            <img
              src={`/api/badge/${user.username}.svg`}
              alt="GitHub League SVG Badge"
              className="badge-preview-img"
            />
          )}
          <code className="badge-code">{badgeMarkdown}</code>
        </article>

        <article className="panel">
          <div className="panel-title">
            <div>
              <span>Quests</span>
              <h3>Next milestones</h3>
            </div>
            <Link to="/discover">
              All quests <ArrowRight size={14} />
            </Link>
          </div>
          <div className="mini-quests">
            {quests.slice(0, 4).map((q) => (
              <div className="mini-quest-row" key={q.id}>
                <div>
                  <b>{q.title}</b>
                  <small>{q.rewardLabel}</small>
                </div>
                <Pill>{q.completed ? "Done" : `${q.progress}/${q.target}`}</Pill>
              </div>
            ))}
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
            <a href={safeHref(c.repoUrl)} target="_blank" rel="noreferrer" className="activity-row" key={c.id}>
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
            No external PRs, issues, or reviews synced yet. Visit{" "}
            <Link to="/discover" className="text-link">
              Explore &amp; Quests
            </Link>{" "}
            to pick a Good First Issue, or claim an open{" "}
            <Link to="/bounties" className="text-link">
              Bounty
            </Link>
            !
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
            <a href={safeHref(c.repoUrl)} target="_blank" rel="noreferrer" className="table-row" key={c.id}>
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
  if (user.openToWork) badges.push("Open to Work");
  if (badges.length === 0) badges.push("Joined GitHub League");

  const badgeMarkdown = `[![GitHub League](${window.location.origin}/api/badge/${user.username}.svg)](${window.location.origin}/u/${user.username})`;
  const safeSponsor = safeHref(user.sponsorUrl);

  return (
    <section className="page-content profile">
      <div className="profile-cover" />
      <div className="profile-header">
        <img src={user.avatarUrl} alt={user.username} />
        <div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Pill>{user.communityName || "Independent"}</Pill>
            {user.openToWork && <Pill>Open to Work</Pill>}
            {user.plan !== "free" && <Pill>{user.plan.toUpperCase()}</Pill>}
          </div>
          <h1>{user.displayName}</h1>
          <p>
            @{user.username}
            {user.headline ? ` · ${user.headline}` : ""} ·{" "}
            <a href={safeHref(user.githubUrl)} target="_blank" rel="noreferrer">
              github.com/{user.username}
            </a>
          </p>
        </div>
        <div className="profile-actions">
          {safeSponsor !== "#" && (
            <a href={safeSponsor} target="_blank" rel="noreferrer" className="button lime">
              <Sparkles size={15} /> Sponsor <ExternalLink size={13} />
            </a>
          )}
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
          onError={(msg) => toast.show(msg)}
          done={async () => {
            setEditing(false);
            await Promise.all([
              refreshUser(),
              queryClient.invalidateQueries({ queryKey: ["profile", target] }),
              queryClient.invalidateQueries({ queryKey: ["talent"] }),
            ]);
            toast.show("Profile updated");
          }}
        />
      ) : (
        <>
          <p className="bio">
            {user.bio || "Open-source developer connected to GitHub League."}
          </p>
          {user.skills?.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "0 25px 22px" }}>
              {user.skills.map((s) => (
                <Pill key={s}>{s}</Pill>
              ))}
            </div>
          )}
          <div className="stat-grid profile-stats">
            {[
              ["Current rank", "#" + user.rank],
              ["Total score", user.score.toLocaleString()],
              ["Merged PRs", String(user.mergedPrs ?? 0)],
              ["Profile views", user.profileViews === null ? "Pro" : String(user.profileViews)],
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
              <span>Achievements &amp; Embeddable Badge</span>
              <div>
                {badges.map((b) => (
                  <Pill key={b}>{b}</Pill>
                ))}
              </div>
              <button
                className="button ghost small"
                onClick={() => {
                  navigator.clipboard?.writeText(badgeMarkdown);
                  toast.show("README SVG badge Markdown copied!");
                }}
              >
                <Copy size={14} /> Copy GitHub README Badge
              </button>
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

export function ProfileEditor({
  user,
  done,
  onError,
}: {
  user: User;
  done: () => void | Promise<void>;
  onError?: (msg: string) => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [headline, setHeadline] = useState(user.headline || "");
  const [skillsText, setSkillsText] = useState((user.skills || []).join(", "));
  const [openToWork, setOpenToWork] = useState(Boolean(user.openToWork));
  const [sponsorUrl, setSponsorUrl] = useState(user.sponsorUrl || "");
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
            headline: headline.trim(),
            skills: skillsText
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 12),
            openToWork,
            sponsorUrl: sponsorUrl.trim(),
            bio: bio.trim(),
            avatarUrl: avatarUrl.trim(),
            visibility: isPublic ? "public" : "private",
          });
          await done();
        } catch (err) {
          onError?.(extractApiError(err, "Check URLs (must start with https://) and try again."));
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
        Headline (shown in Talent Pool &amp; README badge)
        <input
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
          placeholder="e.g. Full-Stack TypeScript & C++ Developer"
        />
      </label>
      <label>
        Skills (comma separated)
        <input
          value={skillsText}
          onChange={(e) => setSkillsText(e.target.value)}
          placeholder="e.g. React, TypeScript, C++, Node.js, Postgres"
        />
      </label>
      <label>
        Sponsor / Tip HTTPS URL (optional — GitHub Sponsors, BuyMeACoffee, etc.)
        <input
          type="url"
          value={sponsorUrl}
          onChange={(e) => setSponsorUrl(e.target.value)}
          placeholder="https://github.com/sponsors/yourusername"
        />
      </label>
      <label>
        Bio
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} />
      </label>
      <label>
        Avatar HTTPS URL
        <input type="url" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} />
      </label>
      <label className="switch-label">
        Open to Work / Internships (consent to Talent Pool outreach){" "}
        <input type="checkbox" checked={openToWork} onChange={(e) => setOpenToWork(e.target.checked)} />
        <i />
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
  const [openToWork, setOpenToWork] = useState(Boolean(user?.openToWork));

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
              Connected via GitHub OAuth · {user?.communityName || "No community selected"} · Plan:{" "}
              {(user?.plan || "free").toUpperCase()}
            </small>
          </span>
          <Link className="button ghost" to="/onboarding">
            Change community
          </Link>
        </div>
      </div>
      <div className="settings-card">
        <h3>Privacy &amp; Career</h3>
        <label className="switch-label">
          Show my profile on public leaderboards
          <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
          <i />
        </label>
        <label className="switch-label">
          Open to internships, bounties &amp; recruiter outreach
          <input type="checkbox" checked={openToWork} onChange={(e) => setOpenToWork(e.target.checked)} />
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
          await api.updateProfile({
            visibility: isPublic ? "public" : "private",
            openToWork,
          });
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
  const { data: inbox = [] } = useData("outreach-inbox", api.outreachInbox);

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
          <Pill>NOTIFICATIONS &amp; INBOX</Pill>
          <h1>Stay in the loop.</h1>
        </div>
        <button className="button ghost" onClick={markAll} disabled={!notes.some((n) => !n.isRead)}>
          Mark all read
        </button>
      </div>

      {inbox.length > 0 && (
        <div style={{ marginBottom: 28 }}>
          <h3 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Briefcase size={17} /> Recruiter &amp; Collaboration Inbox ({inbox.length})
          </h3>
          <div style={{ display: "grid", gap: 12 }}>
            {inbox.map((msg) => (
              <article className="panel" style={{ minHeight: 0 }} key={msg.id}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <div>
                    <b>{msg.company}</b> · {msg.roleTitle}
                    {msg.compensation ? ` (${msg.compensation})` : ""}
                  </div>
                  <Pill>@{msg.sender.username}</Pill>
                </div>
                <p style={{ margin: "10px 0 6px", color: "#475467", fontSize: 13 }}>{msg.message}</p>
                <small style={{ color: "#98a2b3" }}>{new Date(msg.createdAt).toLocaleString()}</small>
              </article>
            ))}
          </div>
        </div>
      )}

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

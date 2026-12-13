import React, { createContext, useContext, useMemo, useState } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import axios from "axios";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Activity, ArrowRight, Bell, Check, ChevronDown, CircleHelp, Copy, Github, LayoutDashboard, Loader2, LogOut, Menu, MoreHorizontal, Settings, Shield, Sparkles, Trophy, Users, X, Zap } from "lucide-react";
import { contributions, me, trend } from "../data/mock";
import { api, useAuth, useData } from "../state/auth";
import { Heatmap, Pill, Skeleton, useToast } from "../components/ui";

export function Dashboard() {
  const { data: items, isLoading } = useData("contribs", api.contributions);
  const { user } = useAuth();
  const toast = useToast();
  const [syncing, setSyncing] = useState(false);
  return (
    <section className="page-content dashboard">
      <div className="page-heading">
        <div>
          <Pill>WELCOME BACK, {user?.displayName?.toUpperCase() || "DEVELOPER"}</Pill>
          <h1>Keep the momentum going.</h1>
          <p>Your open-source work is already making waves.</p>
        </div>
        <button
          className="button dark"
          disabled={syncing}
          onClick={() => {
            setSyncing(true);
            api.sync()
              .then(() => toast.show("GitHub sync started — refresh in a moment for new activity"))
              .catch(() => toast.show("Couldn’t start GitHub sync. Please try again."))
              .finally(() => setSyncing(false));
          }}
        >
          {syncing ? <Loader2 className="spin" /> : <Activity size={17} />}{" "}
          {syncing ? "Syncing GitHub…" : "Sync now"}
        </button>
      </div>
      <div className="stat-grid">
        {[
          ["Total score", "2,840", "↑ 12%"],
          ["Current rank", "#12", "↑ 4 spots"],
          ["This week's points", "+380", "Best week yet"],
          ["GitHub sync", "Up to date", "2 min ago"],
        ].map(([label, value, meta], i) => (
          <article key={label} className="stat">
            <span>{label}</span>
            <strong>{value}</strong>
            <small className={i < 2 ? "positive" : ""}>{meta}</small>
          </article>
        ))}
      </div>
      <div className="dash-grid">
        <article className="panel heat">
          <Heatmap />
        </article>
        <article className="panel">
          <div className="panel-title">
            <div>
              <span>Score growth</span>
              <h3>+1,300 pts this quarter</h3>
            </div>
            <Pill>+45.8%</Pill>
          </div>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend}>
                <defs>
                  <linearGradient id="score" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#1D9A6C" stopOpacity=".35" />
                    <stop offset="100%" stopColor="#1D9A6C" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="week"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10, fill: "#98A2B3" }}
                />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="score"
                  stroke="#1D9A6C"
                  strokeWidth={3}
                  fill="url(#score)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </article>
      </div>
      <article className="panel activity-feed">
        <div className="panel-title">
          <div>
            <span>Recent activity</span>
            <h3>Your latest impact</h3>
          </div>
          <Link to="/contributions">
            View all <ArrowRight size={14} />
          </Link>
        </div>
        {isLoading ? (
          <Skeleton />
        ) : (
          items?.slice(0, 4).map((c) => (
            <div className="activity-row" key={c.id}>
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
            </div>
          ))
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
  const {
    data = [],
    isLoading,
    isError,
    refetch,
  } = useData("contribs", api.contributions);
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
  const visible = filtered.slice(page * 5, page * 5 + 5);
  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>CONTRIBUTIONS</Pill>
          <h1>Your contribution history.</h1>
          <p>Every piece of open-source work, in one place.</p>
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
        <input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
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
            Couldn’t load contributions.{" "}
            <button onClick={() => refetch()}>Try again</button>
          </div>
        ) : visible.length ? (
          visible.map((c) => (
            <a
              href={c.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="table-row"
              key={c.id}
            >
              <span>
                <b>{c.title}</b>
                <small>{c.repoName}</small>
              </span>
              <span>
                <Pill>{c.type}</Pill>
              </span>
              <span className={"status " + c.status}>
                {c.status.toLowerCase()}
              </span>
              <span>{c.createdAt}</span>
              <strong>+{c.points}</strong>
            </a>
          ))
        ) : (
          <div className="empty-state">
            No contributions match these filters.
          </div>
        )}
      </div>
      <div className="pagination">
        <button disabled={!page} onClick={() => setPage(page - 1)}>
          ← Previous
        </button>
        <span>
          {filtered.length
            ? `Page ${page + 1} of ${Math.ceil(filtered.length / 5)}`
            : "No results"}
        </span>
        <button
          disabled={(page + 1) * 5 >= filtered.length}
          onClick={() => setPage(page + 1)}
        >
          Next →
        </button>
      </div>
    </section>
  );
}
export function Profile({ editable = false }: { editable?: boolean }) {
  const { username } = useParams();
  const target = username || me.username;
  const { data: user, isLoading } = useData("profile-" + target, () =>
    api.profile(target),
  );
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  if (isLoading || !user)
    return (
      <section className="page-content">
        <Skeleton />
      </section>
    );
  return (
    <section className="page-content profile">
      <div className="profile-cover" />
      <div className="profile-header">
        <img src={user.avatarUrl} />
        <div>
          <Pill>{user.communityName}</Pill>
          <h1>{user.displayName}</h1>
          <p>
            @{user.username} ·{" "}
            <a href={user.githubUrl}>github.com/{user.username}</a>
          </p>
        </div>
        <div className="profile-actions">
          {editable && (
            <button
              className="button ghost"
              onClick={() => setEditing(!editing)}
            >
              {editing ? "Cancel" : "Edit profile"}
            </button>
          )}
          <button
            className="button dark"
            onClick={() => {
              navigator.clipboard?.writeText(location.href);
              toast.show("Shareable link copied");
            }}
          >
            <Copy size={15} /> Share
          </button>
        </div>
      </div>
      {editing ? (
        <ProfileEditor
          done={() => {
            setEditing(false);
            toast.show("Profile updated");
          }}
        />
      ) : (
        <>
          <p className="bio">
            {user.bio ||
              "An open-source developer making software better, one useful contribution at a time."}
          </p>
          <div className="stat-grid profile-stats">
            {[
              ["Current rank", "#" + user.rank],
              ["Total score", user.score.toLocaleString()],
              ["Merged PRs", "84"],
              ["Current streak", "12 days"],
            ].map(([a, b]) => (
              <article className="stat" key={a}>
                <span>{a}</span>
                <strong>{b}</strong>
              </article>
            ))}
          </div>
          <div className="dash-grid">
            <article className="panel heat">
              <Heatmap />
            </article>
            <article className="panel badges">
              <span>Achievements</span>
              <div>
                <Pill>First merge</Pill>
                <Pill>Top 5%</Pill>
                <Pill>Review champion</Pill>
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
export function ProfileEditor({ done }: { done: () => void }) {
  return (
    <form
      className="form-card edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        done();
      }}
    >
      <label>
        Display name
        <input defaultValue={me.displayName} />
      </label>
      <label>
        Bio
        <textarea defaultValue={me.bio} />
      </label>
      <label>
        Avatar URL
        <input defaultValue={me.avatarUrl} />
      </label>
      <label className="switch-label">
        Public profile <input type="checkbox" defaultChecked />
        <i />
      </label>
      <button className="button dark">Save profile</button>
    </form>
  );
}
export function SettingsPage() {
  const toast = useToast();
  const [modal, setModal] = useState("");
  return (
    <section className="page-content narrow">
      <Pill>SETTINGS</Pill>
      <h1>Account settings.</h1>
      <div className="settings-card">
        <h3>Connected account</h3>
        <div className="connected">
          <img src={me.avatarUrl} />
          <span>
            <b>@dhruv-dev</b>
            <small>Connected via GitHub</small>
          </span>
          <button
            className="button ghost"
            onClick={() => setModal("disconnect")}
          >
            Disconnect
          </button>
        </div>
      </div>
      <div className="settings-card">
        <h3>Notifications</h3>
        {["Rank changes", "PR merged", "Weekly summary email"].map((x, i) => (
          <label className="switch-label" key={x}>
            {x}
            <input type="checkbox" defaultChecked={i !== 2} />
            <i />
          </label>
        ))}
      </div>
      <div className="settings-card danger">
        <h3>Danger zone</h3>
        <p>
          Deleting your account permanently removes your profile and
          contribution history.
        </p>
        <button
          className="button danger-btn"
          onClick={() => setModal("delete")}
        >
          Delete account
        </button>
      </div>
      <button
        className="button dark"
        onClick={() => toast.show("Preferences saved")}
      >
        Save preferences
      </button>
      {modal && (
        <Modal
          text={
            modal === "delete"
              ? "Delete your account? This cannot be undone."
              : "Disconnect GitHub? Your tracking will pause."
          }
          requireText={modal === "delete" ? me.username : undefined}
          close={() => setModal("")}
          confirm={() => {
            const action = modal;
            setModal("");
            toast.show(
              action === "delete"
                ? "Deletion requested"
                : "GitHub disconnected",
            );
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
  const [notes, setNotes] = useState([
    {
      id: "1",
      text: "You moved up 4 spots on the IIT Delhi leaderboard.",
      time: "2 hours ago",
      read: false,
    },
    {
      id: "2",
      text: "Your pull request in vercel/next.js was merged. +30 points!",
      time: "Yesterday",
      read: false,
    },
    {
      id: "3",
      text: "Your weekly contribution digest is ready.",
      time: "3 days ago",
      read: true,
    },
  ]);
  return (
    <section className="page-content narrow">
      <div className="page-heading">
        <div>
          <Pill>NOTIFICATIONS</Pill>
          <h1>Stay in the loop.</h1>
        </div>
        <button
          className="button ghost"
          onClick={() => setNotes(notes.map((n) => ({ ...n, read: true })))}
        >
          Mark all read
        </button>
      </div>
      <div className="notifications">
        {notes.map((n) => (
          <button
            className={!n.read ? "unread" : ""}
            onClick={() =>
              setNotes(
                notes.map((x) => (x.id === n.id ? { ...x, read: true } : x)),
              )
            }
            key={n.id}
          >
            <Bell />
            <span>
              {n.text}
              <small>{n.time}</small>
            </span>
            {!n.read && <i />}
          </button>
        ))}
      </div>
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
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoFocus
            />
          </label>
        )}
        <div>
          <button className="button ghost" onClick={close}>
            Cancel
          </button>
          <button
            className="button dark"
            disabled={!!requireText && value !== requireText}
            onClick={confirm}
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}

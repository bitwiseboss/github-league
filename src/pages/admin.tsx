import React, { createContext, useContext, useMemo, useState } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import axios from "axios";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Activity, ArrowRight, Bell, Check, ChevronDown, CircleHelp, Copy, Github, LayoutDashboard, Loader2, LogOut, Menu, MoreHorizontal, Settings, Shield, Sparkles, Trophy, Users, X, Zap } from "lucide-react";
import { communities, people, trend, me } from "../data/mock";
import type { Community, Entry } from "../data/mock";
import { api, useAuth, useData } from "../state/auth";
import { Pill, useToast } from "../components/ui";
import { Modal } from "./member";

const adminLinks: Array<[string, string, React.ElementType]> = [
  ["Overview", "/admin", LayoutDashboard],
  ["Communities", "/admin/communities", Users],
  ["Developers", "/admin/users", Users],
  ["Scoring rules", "/admin/scoring", Zap],
  ["Reports & flags", "/admin/reports", Shield],
];
export function AdminShell() {
  const { logout } = useAuth();
  const loc = useLocation();
  return (
    <div className="admin-shell">
      <aside>
        <Link to="/" className="brand">
          <span className="brand-mark">
            <Github size={18} />
          </span>
          GitHub League
        </Link>
        <small>ADMIN CONSOLE</small>
        {adminLinks.map(([name, path, Icon]) => (
          <Link
            className={loc.pathname === path ? "active" : ""}
            to={path as string}
            key={path}
          >
            {React.createElement(Icon as any, { size: 18 })}
            {name}
          </Link>
        ))}
        <button onClick={logout}>
          <LogOut size={17} /> Exit admin
        </button>
      </aside>
      <div className="admin-main">
        <header>
          <span>Admin workspace</span>
          <div>
            <Bell size={18} />
            <img src={me.avatarUrl} />
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
export function AdminOverview() {
  const { data } = useData("adminstats", api.stats);
  return (
    <section className="admin-page">
      <Pill>PLATFORM OVERVIEW</Pill>
      <h1>Good afternoon, Mira.</h1>
      <div className="stat-grid">
        {[
          ["Total developers", data?.users || "—", "↑ 8.2% this month"],
          [
            "Contributions tracked",
            data?.contributions || "—",
            "↑ 14.6% this month",
          ],
          [
            "Active communities",
            data?.communities || "—",
            "↑ 6 new this month",
          ],
          ["Sync job health", "99.98%", "All systems operational"],
        ].map(([a, b, c]) => (
          <article className="stat" key={a}>
            <span>{a}</span>
            <strong>{b}</strong>
            <small className="positive">{c}</small>
          </article>
        ))}
      </div>
      <div className="dash-grid">
        <AdminChart
          title="Developer growth"
          dataKey="users"
          data={[
            { month: "Apr", users: 8100 },
            { month: "May", users: 9100 },
            { month: "Jun", users: 9850 },
            { month: "Jul", users: 10600 },
            { month: "Aug", users: 11520 },
            { month: "Sep", users: 12480 },
          ]}
        />
        <AdminChart
          title="Contributions tracked"
          dataKey="contributions"
          data={[
            { month: "Apr", contributions: 42000 },
            { month: "May", contributions: 51000 },
            { month: "Jun", contributions: 56000 },
            { month: "Jul", contributions: 64000 },
            { month: "Aug", contributions: 75200 },
            { month: "Sep", contributions: 86204 },
          ]}
        />
      </div>
    </section>
  );
}
export function AdminChart({
  title,
  dataKey,
  data,
}: {
  title: string;
  dataKey: string;
  data: any[];
}) {
  return (
    <article className="panel">
      <div className="panel-title">
        <h3>{title}</h3>
        <MoreHorizontal size={18} />
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data}>
            <XAxis dataKey="month" tickLine={false} axisLine={false} />
            <Area
              dataKey={dataKey}
              stroke="#1D9A6C"
              fill="#d7f266"
              strokeWidth={2}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </article>
  );
}
export function Communities() {
  const [items, setItems] = useState(communities);
  const [pending, setPending] = useState<Community | null>(null);
  const [editing, setEditing] = useState<Community | null>(null);
  const [name, setName] = useState("");
  const save = () => {
    if (!name.trim()) return;
    if (editing)
      setItems(items.map((x) => (x.id === editing.id ? { ...x, name } : x)));
    else
      setItems([
        ...items,
        { id: Date.now() + "", name, memberCount: 0, createdAt: "2026-09-18" },
      ]);
    setEditing(null);
    setName("");
  };
  return (
    <>
      <AdminTable
        title="Communities"
        action="New community"
        onAction={() => {
          setEditing({ id: "", name: "", memberCount: 0, createdAt: "" });
          setName("");
        }}
        headers={["Community", "Members", "Created", ""]}
        rows={items.map((c) => (
          <>
            <span>
              <b>{c.name}</b>
              <small>ID: {c.id}</small>
            </span>
            <span>{c.memberCount}</span>
            <span>{c.createdAt}</span>
            <span className="admin-actions">
              <button
                onClick={() => {
                  setEditing(c);
                  setName(c.name);
                }}
              >
                Edit
              </button>
              <button className="row-action" onClick={() => setPending(c)}>
                Delete
              </button>
            </span>
          </>
        ))}
      />
      {editing && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>{editing.id ? "Edit community" : "Create community"}</h3>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Community name"
              autoFocus
            />
            <div>
              <button className="button ghost" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="button dark" onClick={save}>
                Save
              </button>
            </div>
          </div>
        </div>
      )}
      {pending && (
        <Modal
          text={`Delete ${pending.name}? This will remove its league presence.`}
          close={() => setPending(null)}
          confirm={() => {
            setItems(items.filter((i) => i.id !== pending.id));
            setPending(null);
          }}
        />
      )}
    </>
  );
}
export function UsersPage() {
  const [blocked, setBlocked] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<Entry | null>(null);
  const rows = people.filter((p) => p.username.includes(search.toLowerCase()));
  const confirm = () => {
    if (!pending) return;
    setBlocked(
      blocked.includes(pending.userId)
        ? blocked.filter((id) => id !== pending.userId)
        : [...blocked, pending.userId],
    );
    setPending(null);
  };
  return (
    <>
      {
        <AdminTable
          title="Developers"
          action="Search"
          search={search}
          setSearch={setSearch}
          headers={["Developer", "Community", "Score", "Status", ""]}
          rows={rows.map((p) => (
            <>
              <Link className="identity" to={"/u/" + p.username}>
                <img src={p.avatarUrl} />
                <b>@{p.username}</b>
              </Link>
              <span>{p.communityName}</span>
              <span>{p.score}</span>
              <span
                className={
                  blocked.includes(p.userId) ? "status OPEN" : "status MERGED"
                }
              >
                {blocked.includes(p.userId) ? "blocked" : "active"}
              </span>
              <button className="row-action" onClick={() => setPending(p)}>
                {blocked.includes(p.userId) ? "Unblock" : "Block"}
              </button>
            </>
          ))}
        />
      }{" "}
      {pending && (
        <Modal
          text={`${blocked.includes(pending.userId) ? "Unblock" : "Block"} @${pending.username}?`}
          close={() => setPending(null)}
          confirm={confirm}
        />
      )}
    </>
  );
}
export function Scoring() {
  const initial = [
    ["Merged PR", "MERGED", 10],
    ["Issue closed", "CLOSED", 3],
    ["Code review", "MERGED", 2],
  ];
  const [rules, setRules] = useState(initial);
  const toast = useToast();
  return (
    <section className="admin-page">
      <Pill>CONFIGURATION</Pill>
      <h1>Scoring rules.</h1>
      <p>Set the contribution point values used across every league.</p>
      <div className="rules">
        {rules.map((r, i) => (
          <div key={r[0]}>
            <span>
              <b>{r[0]}</b>
              <small>{r[1]}</small>
            </span>
            <input
              type="number"
              value={r[2]}
              onChange={(e) =>
                setRules(
                  rules.map((x, j) =>
                    j === i ? [x[0], x[1], Number(e.target.value)] : x,
                  ),
                )
              }
            />
            <b>points</b>
          </div>
        ))}
      </div>
      <div className="action-row">
        <button className="button ghost" onClick={() => setRules(initial)}>
          Reset defaults
        </button>
        <button
          className="button dark"
          onClick={() => toast.show("Scoring rules saved")}
        >
          Save changes
        </button>
      </div>
      {toast.message && (
        <div className="toast">
          <Check /> {toast.message}
        </div>
      )}
    </section>
  );
}
export function Reports() {
  const [reports, setReports] = useState([
    {
      id: "1",
      subject: "@badactor",
      reason: "Suspicious contribution activity",
      reporter: "system",
      date: "2026-09-16",
    },
    {
      id: "2",
      subject: "@newcoder",
      reason: "Harassing issue comment",
      reporter: "ananya-codes",
      date: "2026-09-14",
    },
  ]);
  return (
    <AdminTable
      title="Reports & flags"
      headers={["Subject", "Reason", "Reporter", "Date", ""]}
      rows={reports.map((r) => (
        <>
          <span>
            <b>{r.subject}</b>
          </span>
          <span>{r.reason}</span>
          <span>{r.reporter}</span>
          <span>{r.date}</span>
          <span className="admin-actions">
            <button
              onClick={() => setReports(reports.filter((x) => x.id !== r.id))}
            >
              Resolve
            </button>
            <button
              className="row-action"
              onClick={() => setReports(reports.filter((x) => x.id !== r.id))}
            >
              Dismiss
            </button>
          </span>
        </>
      ))}
    />
  );
}
export function AdminTable({
  title,
  headers,
  rows,
  action,
  onAction,
  search,
  setSearch,
}: {
  title: string;
  headers: string[];
  rows: React.ReactNode[];
  action?: string;
  onAction?: () => void;
  search?: string;
  setSearch?: React.Dispatch<React.SetStateAction<string>>;
}) {
  return (
    <section className="admin-page">
      <div className="admin-title">
        <div>
          <Pill>MANAGEMENT</Pill>
          <h1>{title}</h1>
        </div>
        {action && action !== "Search" && (
          <button className="button dark" onClick={onAction}>
            + {action}
          </button>
        )}
      </div>
      {action === "Search" && (
        <input
          className="admin-search"
          placeholder="Search developers"
          value={search}
          onChange={(e) => setSearch?.(e.target.value)}
        />
      )}
      <div className="data-table admin-table">
        <div className="table-head">
          {headers.map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
        {rows.map((row, i) => (
          <div className="table-row" key={i}>
            {row}
          </div>
        ))}
      </div>
    </section>
  );
}

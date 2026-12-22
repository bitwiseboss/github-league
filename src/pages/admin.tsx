import React, { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Check, DollarSign, Github, LayoutDashboard, LogOut, Shield, Users, Zap } from "lucide-react";
import { api, useAuth, useData, type Community, type Entry, type ScoringRule } from "../state/auth";
import { Pill, useToast } from "../components/ui";
import { Modal } from "./member";

const adminLinks: Array<[string, string, React.ElementType]> = [
  ["Overview", "/admin", LayoutDashboard],
  ["Communities", "/admin/communities", Users],
  ["Developers", "/admin/users", Users],
  ["Scoring rules", "/admin/scoring", Zap],
  ["Plans & Sponsors", "/admin/reports", DollarSign],
];

export function AdminShell() {
  const { user, logout } = useAuth();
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
          <Link className={loc.pathname === path ? "active" : ""} to={path} key={path}>
            {React.createElement(Icon as React.ComponentType<{ size: number }>, { size: 18 })}
            {name}
          </Link>
        ))}
        <button onClick={logout}>
          <LogOut size={17} /> Log out
        </button>
      </aside>
      <div className="admin-main">
        <header>
          <span>Admin workspace</span>
          <div>
            <Bell size={18} />
            <img src={user?.avatarUrl} alt={user?.username} />
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}

export function AdminOverview() {
  const { user } = useAuth();
  const { data } = useData("adminstats", api.adminStats);
  return (
    <section className="admin-page">
      <Pill>PLATFORM OVERVIEW</Pill>
      <h1>Hello, {user?.displayName || user?.username}.</h1>
      <div className="stat-grid">
        {[
          ["Total developers", String(data?.users ?? "—"), "Connected GitHub accounts"],
          ["Contributions tracked", String(data?.contributions ?? "—"), "Synced external work"],
          ["Open bounties", String(data?.openBounties ?? "0"), "Active cash rewards"],
          ["Pending plan requests", String(data?.planRequests ?? "0"), "Pro / Recruiter / Sponsor"],
        ].map(([a, b, c]) => (
          <article className="stat" key={a}>
            <span>{a}</span>
            <strong>{b}</strong>
            <small className="positive">{c}</small>
          </article>
        ))}
      </div>
    </section>
  );
}

export function Communities() {
  const queryClient = useQueryClient();
  const { data: items = [] } = useData("communities", api.communities);
  const [pending, setPending] = useState<Community | null>(null);
  const [editing, setEditing] = useState<Community | null>(null);
  const [name, setName] = useState("");

  const save = async () => {
    if (!name.trim() || !editing) return;
    if (editing.id) {
      await api.adminUpdateCommunity(editing.id, { name: name.trim() });
    } else {
      await api.adminCreateCommunity({ name: name.trim() });
    }
    await queryClient.invalidateQueries({ queryKey: ["communities"] });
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
            <span>{String(c.createdAt).slice(0, 10)}</span>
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
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Community name" autoFocus />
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
          confirm={async () => {
            await api.adminDeleteCommunity(pending.id);
            await queryClient.invalidateQueries({ queryKey: ["communities"] });
            setPending(null);
          }}
        />
      )}
    </>
  );
}

export function UsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<Entry | null>(null);
  const { data: rows = [] } = useData(["admin-users", search], () => api.adminUsers(search));

  const confirm = async () => {
    if (!pending) return;
    await api.adminToggleBlock(pending.userId, !pending.isBlocked);
    await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    setPending(null);
  };

  const changePlan = async (userId: string, plan: "free" | "pro" | "recruiter") => {
    await api.adminUpdateUserPlan(userId, plan);
    await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
  };

  return (
    <>
      <AdminTable
        title="Developers"
        action="Search"
        search={search}
        setSearch={setSearch}
        headers={["Developer", "Community", "Score", "Plan", ""]}
        rows={rows.map((p) => (
          <>
            <Link className="identity" to={"/u/" + p.username}>
              <img src={p.avatarUrl} alt={p.username} />
              <span>
                <b>@{p.username}</b>
                <small>{p.isBlocked ? "blocked" : "active"}</small>
              </span>
            </Link>
            <span>{p.communityName || "—"}</span>
            <span>{p.score}</span>
            <span>
              <select
                value={p.plan || "free"}
                onChange={(e) =>
                  changePlan(p.userId, e.target.value as "free" | "pro" | "recruiter")
                }
              >
                <option value="free">free</option>
                <option value="pro">pro</option>
                <option value="recruiter">recruiter</option>
              </select>
            </span>
            <button className="row-action" onClick={() => setPending(p)}>
              {p.isBlocked ? "Unblock" : "Block"}
            </button>
          </>
        ))}
      />
      {pending && (
        <Modal
          text={`${pending.isBlocked ? "Unblock" : "Block"} @${pending.username}?`}
          close={() => setPending(null)}
          confirm={confirm}
        />
      )}
    </>
  );
}

export function Scoring() {
  const { data: serverRules = [] } = useData("scoring-rules", api.adminScoringRules);
  const [rules, setRules] = useState<ScoringRule[]>([]);
  const toast = useToast();

  useEffect(() => {
    if (serverRules.length) setRules(serverRules);
  }, [serverRules]);

  const save = async () => {
    await api.adminSaveScoringRules(
      rules.map((r) => ({
        contributionType: r.contributionType,
        status: r.status,
        points: r.points,
      })),
    );
    toast.show("Scoring rules saved");
  };

  return (
    <section className="admin-page">
      <Pill>CONFIGURATION</Pill>
      <h1>Scoring rules.</h1>
      <p>Set the contribution point values used across every league.</p>
      <div className="rules">
        {rules.map((r, i) => (
          <div key={r.id}>
            <span>
              <b>{r.contributionType.replace("_", " ")}</b>
              <small>{r.status}</small>
            </span>
            <input
              type="number"
              value={r.points}
              onChange={(e) =>
                setRules(
                  rules.map((x, j) => (j === i ? { ...x, points: Number(e.target.value) } : x)),
                )
              }
            />
            <b>points</b>
          </div>
        ))}
      </div>
      <div className="action-row">
        <button className="button dark" onClick={save}>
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
  const queryClient = useQueryClient();
  const { data: requests = [] } = useData("plan-requests", api.adminPlanRequests);

  const act = async (id: string, status: "APPROVED" | "DISMISSED") => {
    await api.adminUpdatePlanRequest(id, status);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["plan-requests"] }),
      queryClient.invalidateQueries({ queryKey: ["adminstats"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
    ]);
  };

  return (
    <AdminTable
      title="Plan & Sponsor Requests"
      headers={["Email / User", "Plan", "Organization", "Status", ""]}
      rows={requests.map((r) => (
        <>
          <span>
            <b>{r.email}</b>
            <small>{r.user?.username ? `@${r.user.username}` : "Guest inquiry"}</small>
          </span>
          <span>
            <Pill>{r.plan.toUpperCase()}</Pill>
          </span>
          <span>{r.orgName || "—"}</span>
          <span>{r.status}</span>
          <span className="admin-actions">
            {r.status === "PENDING" && (
              <>
                <button onClick={() => act(r.id, "APPROVED")}>Approve</button>
                <button className="row-action" onClick={() => act(r.id, "DISMISSED")}>
                  Dismiss
                </button>
              </>
            )}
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
        {rows.length ? (
          rows.map((row, i) => (
            <div className="table-row" key={i}>
              {row}
            </div>
          ))
        ) : (
          <div className="empty-state">No records yet.</div>
        )}
      </div>
    </section>
  );
}

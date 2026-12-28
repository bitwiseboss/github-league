import React, { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Building2, Check, DollarSign, Github, LayoutDashboard, LogOut, Users, Zap } from "lucide-react";
import { api, extractApiError, useAuth, useData, type Community, type Entry, type ScoringRule } from "../state/auth";
import { Pill, useToast } from "../components/ui";
import { Modal } from "./member";

const adminLinks: Array<[string, string, React.ElementType]> = [
  ["Overview", "/admin", LayoutDashboard],
  ["Campus Edition", "/admin/campus", Building2],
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
  const [draftRules, setDraftRules] = useState<ScoringRule[] | null>(null);
  const rules = draftRules ?? serverRules;
  const toast = useToast();

  const save = async () => {
    await api.adminSaveScoringRules(
      rules.map((r) => ({
        contributionType: r.contributionType,
        status: r.status,
        points: r.points,
      })),
    );
    setDraftRules(null);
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
                setDraftRules(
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

export function AdminCampusPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: overview } = useData("admin-campus-overview", api.adminCampusOverview);
  const { data: colleges = [] } = useData("admin-campus-colleges", api.adminCampusColleges);
  const { data: leagues = [] } = useData("admin-campus-leagues", api.adminCampusLeagues);

  const [colName, setColName] = useState("");
  const [colSlug, setColSlug] = useState("");
  const [colCity, setColCity] = useState("");
  const [colDomains, setColDomains] = useState("");

  const [lgCollegeId, setLgCollegeId] = useState("");
  const [lgName, setLgName] = useState("");
  const [lgSlug, setLgSlug] = useState("");
  const [lgStart, setLgStart] = useState(new Date().toISOString().slice(0, 10));

  const [roleCollegeId, setRoleCollegeId] = useState("");
  const [roleUsername, setRoleUsername] = useState("");
  const [roleType, setRoleType] = useState<"COLLEGE_ADMIN" | "FACULTY">("COLLEGE_ADMIN");

  const refreshAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-campus-overview"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-campus-colleges"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-campus-leagues"] }),
    ]);

  const createCollege = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminCampusCreateCollege({
        name: colName.trim(),
        slug: colSlug.trim().toLowerCase(),
        city: colCity.trim() || undefined,
        allowedEmailDomains: colDomains
          .split(",")
          .map((d) => d.trim())
          .filter(Boolean),
      });
      setColName("");
      setColSlug("");
      setColCity("");
      setColDomains("");
      await refreshAll();
      toast.show("College created");
    } catch (err) {
      toast.show(extractApiError(err, "Could not create college"));
    }
  };

  const createLeague = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCollege = lgCollegeId || colleges[0]?.id;
    if (!targetCollege) return;
    try {
      await api.adminCampusCreateLeague(targetCollege, {
        name: lgName.trim(),
        slug: lgSlug.trim().toLowerCase(),
        startAt: new Date(`${lgStart}T00:00:00.000Z`).toISOString(),
        maxStudents: 100,
        priceInr: 10000,
        paymentStatus: "PENDING",
        status: "DRAFT",
      });
      setLgName("");
      setLgSlug("");
      await refreshAll();
      toast.show("30-day Campus League Starter created");
    } catch (err) {
      toast.show(extractApiError(err, "Could not create league"));
    }
  };

  const assignRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCollege = roleCollegeId || colleges[0]?.id;
    if (!targetCollege) return;
    try {
      await api.adminCampusAssignRole(targetCollege, {
        username: roleUsername.trim().replace(/^@/, ""),
        role: roleType,
      });
      setRoleUsername("");
      await refreshAll();
      toast.show(`Assigned ${roleType}`);
    } catch (err) {
      toast.show(extractApiError(err, "Could not assign role"));
    }
  };

  const updateLeague = async (
    id: string,
    payload: { status?: "DRAFT" | "ACTIVE" | "COMPLETED" | "ARCHIVED"; paymentStatus?: "PENDING" | "CONFIRMED" | "WAIVED" },
  ) => {
    try {
      await api.adminCampusUpdateLeague(id, payload);
      await refreshAll();
      toast.show("League updated");
    } catch (err) {
      toast.show(extractApiError(err, "Could not update league"));
    }
  };

  const toggleCollege = async (id: string, isActive: boolean) => {
    try {
      await api.adminCampusUpdateCollege(id, { isActive });
      await refreshAll();
      toast.show(isActive ? "College activated" : "College deactivated");
    } catch (err) {
      toast.show(extractApiError(err, "Could not update college"));
    }
  };

  return (
    <section className="admin-page">
      <Pill>FOUNDER CAMPUS OPERATIONS</Pill>
      <h1>Campus Edition Pilot Control</h1>

      <div className="stat-grid">
        {[
          ["Colleges", `${overview?.collegesActive ?? 0} / ${overview?.collegesTotal ?? 0}`, "Active / Total"],
          ["Active Leagues", String(overview?.leaguesActive ?? 0), `${overview?.leaguesFinalized ?? 0} finalized`],
          ["Payments Confirmed", String(overview?.paymentsConfirmed ?? 0), `${overview?.paymentsPending ?? 0} pending`],
          ["Total Enrollments", String(overview?.totalEnrollments ?? 0), "Across all campus leagues"],
        ].map(([a, b, c]) => (
          <article className="stat" key={a}>
            <span>{a}</span>
            <strong>{b}</strong>
            <small>{c}</small>
          </article>
        ))}
      </div>

      {overview?.needsAttention?.length > 0 && (
        <div className="panel" style={{ marginTop: 18 }}>
          <h3 style={{ margin: "0 0 8px" }}>Leagues Needing Attention</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {overview.needsAttention.map((item: { id: string; name: string; collegeName: string; reasons: string[] }) => (
              <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", fontSize: 13 }}>
                <span>
                  <b>{item.name}</b> — {item.collegeName}
                </span>
                <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {item.reasons.map((r) => (
                    <Pill key={r}>{r.replace(/_/g, " ")}</Pill>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="dash-grid" style={{ marginTop: 20 }}>
        <form className="form-card" onSubmit={createCollege} style={{ gap: 10 }}>
          <h3>Register College</h3>
          <input value={colName} onChange={(e) => setColName(e.target.value)} placeholder="College name" required />
          <input value={colSlug} onChange={(e) => setColSlug(e.target.value)} placeholder="slug (e.g. jecrc-jaipur)" required />
          <input value={colCity} onChange={(e) => setColCity(e.target.value)} placeholder="City (optional)" />
          <input value={colDomains} onChange={(e) => setColDomains(e.target.value)} placeholder="Allowed domains (optional, comma separated)" />
          <button className="button dark">Create College</button>
        </form>

        <form className="form-card" onSubmit={createLeague} style={{ gap: 10 }}>
          <h3>Create 30-Day Starter League (₹10,000)</h3>
          <select value={lgCollegeId || colleges[0]?.id || ""} onChange={(e) => setLgCollegeId(e.target.value)} required>
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input value={lgName} onChange={(e) => setLgName(e.target.value)} placeholder="League name" required />
          <input value={lgSlug} onChange={(e) => setLgSlug(e.target.value)} placeholder="slug (e.g. jecrc-spring-2027)" required />
          <input type="date" value={lgStart} onChange={(e) => setLgStart(e.target.value)} required />
          <button className="button dark" disabled={!colleges.length}>Create League</button>
        </form>
      </div>

      <form className="form-card" onSubmit={assignRole} style={{ marginTop: 18, gap: 10 }}>
        <h3>Assign College Admin / Faculty</h3>
        <div className="campus-invite-fields">
          <select value={roleCollegeId || colleges[0]?.id || ""} onChange={(e) => setRoleCollegeId(e.target.value)}>
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input value={roleUsername} onChange={(e) => setRoleUsername(e.target.value)} placeholder="GitHub username" required />
          <select value={roleType} onChange={(e) => setRoleType(e.target.value as "COLLEGE_ADMIN" | "FACULTY")}>
            <option value="COLLEGE_ADMIN">COLLEGE_ADMIN</option>
            <option value="FACULTY">FACULTY</option>
          </select>
        </div>
        <button className="button dark" disabled={!colleges.length}>Assign Role</button>
      </form>

      <div className="data-table admin-table" style={{ marginTop: 22 }}>
        <div className="table-head">
          <span>College</span>
          <span>Domains</span>
          <span>Leagues</span>
          <span>Status</span>
          <span>Action</span>
        </div>
        {colleges.map((c) => (
          <div className="table-row" key={c.id}>
            <span>
              <b>{c.name}</b>
              <small>{c.slug}</small>
            </span>
            <span>{c.allowedEmailDomains?.length ? c.allowedEmailDomains.join(", ") : "Any email"}</span>
            <span>{c._count?.leagues ?? 0}</span>
            <span><Pill>{c.isActive ? "ACTIVE" : "INACTIVE"}</Pill></span>
            <span className="admin-actions">
              <button onClick={() => toggleCollege(c.id, !c.isActive)}>
                {c.isActive ? "Deactivate" : "Activate"}
              </button>
            </span>
          </div>
        ))}
      </div>

      <div className="data-table admin-table" style={{ marginTop: 22 }}>
        <div className="table-head">
          <span>Campus League</span>
          <span>Payment</span>
          <span>Enrollments</span>
          <span>Status</span>
          <span>Actions</span>
        </div>
        {leagues.map((l) => (
          <div className="table-row" key={l.id}>
            <span>
              <b>{l.name}</b>
              <small>{l.college?.name} · {l.startAt.slice(0, 10)} → {l.endAt.slice(0, 10)}</small>
            </span>
            <span><Pill>{l.paymentStatus}</Pill></span>
            <span>{l._count?.enrollments ?? 0} / {l.maxStudents}</span>
            <span><Pill>{l.status}</Pill></span>
            <span className="admin-actions" style={{ flexWrap: "wrap" }}>
              {l.paymentStatus === "PENDING" && (
                <button onClick={() => updateLeague(l.id, { paymentStatus: "CONFIRMED" })}>
                  Confirm ₹{l.priceInr}
                </button>
              )}
              {l.status === "DRAFT" && (
                <button onClick={() => updateLeague(l.id, { status: "ACTIVE" })}>Activate</button>
              )}
              <Link to={`/campus/leagues/${l.id}/dashboard`}>Dashboard</Link>
              <Link to={`/campus/leagues/${l.id}/report`}>Report</Link>
            </span>
          </div>
        ))}
      </div>

      {toast.message && (
        <div className="toast">
          <Check /> {toast.message}
        </div>
      )}
    </section>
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

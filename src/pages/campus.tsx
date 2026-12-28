import React, { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  Ban,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Github,
  Link2,
  Loader2,
  Lock,
  Plus,
  Printer,
  ShieldCheck,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import {
  api,
  extractApiError,
  useAuth,
  useData,
  type LeagueInviteItem,
} from "../state/auth";
import { Pill, Skeleton, useToast } from "../components/ui";

const REASON_MESSAGES: Record<string, string> = {
  COLLEGE_INACTIVE: "This college account is currently inactive.",
  LEAGUE_INACTIVE: "This campus league is not currently open for enrollment.",
  INVITE_REVOKED: "This invitation link has been revoked by faculty.",
  INVITE_EXPIRED: "This invitation link has expired.",
  INVITE_MAX_USES_REACHED: "This invitation link has reached its maximum number of uses.",
  LEAGUE_FULL: "This campus league has reached its maximum student capacity.",
};

function getInviteBadge(invite: LeagueInviteItem): { label: string; active: boolean } {
  if (!invite.isActive) return { label: "Revoked", active: false };
  if (invite.expiresAt && new Date(invite.expiresAt).getTime() <= Date.now()) {
    return { label: "Expired", active: false };
  }
  if (invite.maxUses !== null && invite.usesCount >= invite.maxUses) {
    return { label: "Max used", active: false };
  }
  return { label: "Active", active: true };
}

export function JoinLeaguePage() {
  const { code = "" } = useParams();
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const {
    data: preview,
    isLoading,
    isError,
    error,
  } = useData(["campus-invite-preview", code], () => api.campusPreviewInvite(code));

  const [rollNumber, setRollNumber] = useState("");
  const [department, setDepartment] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [joined, setJoined] = useState(false);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consent) {
      setJoinError("Please confirm consent to share your league activity with faculty.");
      return;
    }
    setSubmitting(true);
    setJoinError("");
    try {
      await api.campusJoinInvite(code, {
        rollNumber: rollNumber.trim() || undefined,
        department: department.trim() || undefined,
        consentShareWithFaculty: true,
      });
      setJoined(true);
      await queryClient.invalidateQueries({ queryKey: ["campus-invite-preview", code] });
      toast.show("Successfully enrolled in campus league!");
    } catch (err) {
      setJoinError(extractApiError(err, "Unable to complete enrollment. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading || authLoading) {
    return (
      <section className="page-content narrow">
        <Skeleton />
        <Skeleton />
      </section>
    );
  }

  if (isError || !preview) {
    return (
      <section className="auth-page">
        <div className="auth-card centered">
          <AlertCircle className="big" />
          <Pill>INVALID INVITE</Pill>
          <h2>Invitation link not found</h2>
          <p>{extractApiError(error, "This invitation link is invalid or has been removed.")}</p>
          <Link className="button dark" to="/">
            Back to home
          </Link>
        </div>
      </section>
    );
  }

  const startDate = new Date(preview.league.startAt).toLocaleDateString();
  const endDate = new Date(preview.league.endAt).toLocaleDateString();
  const domainText = preview.college.allowedEmailDomains.length
    ? preview.college.allowedEmailDomains.map((d) => `@${d}`).join(", ")
    : null;
  const seatsLeft = Math.max(0, preview.league.maxStudents - preview.league.seatsUsed);

  if (joined || preview.alreadyEnrolled) {
    return (
      <section className="auth-page">
        <div className="auth-card centered">
          <CheckCircle2 className="big" style={{ color: "#1d9a6c" }} />
          <Pill>ENROLLED</Pill>
          <h2>You&apos;re in {preview.league.name}!</h2>
          <p>
            You are enrolled under <b>{preview.college.name}</b> ({startDate} – {endDate}). Your
            external GitHub contributions during this window will count toward the campus pilot.
          </p>
          <Link className="button dark full" to="/dashboard">
            Go to Dashboard
          </Link>
          <Link className="button ghost full" to={`/campus/leagues/${preview.league.id}/me`}>
            Open League Dashboard
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card campus-join-card">
        <Pill>
          <ShieldCheck size={13} /> CAMPUS LEAGUE INVITATION
        </Pill>
        <h1>{preview.league.name}</h1>
        <p style={{ marginBottom: 14 }}>
          Hosted by <b>{preview.college.name}</b>
          {preview.college.city ? ` · ${preview.college.city}` : ""}
        </p>

        <div className="campus-meta-grid">
          <div>
            <Calendar size={15} />
            <span>
              {startDate} – {endDate}
            </span>
          </div>
          <div>
            <Users size={15} />
            <span>
              {preview.league.seatsUsed} / {preview.league.maxStudents} seats ({seatsLeft} left)
            </span>
          </div>
        </div>

        {preview.league.description && (
          <p className="campus-desc">{preview.league.description}</p>
        )}

        {domainText && (
          <div className="auth-note" style={{ marginBottom: 14 }}>
            <ShieldCheck size={15} /> Requires a verified college email ending in <b>{domainText}</b>.
          </div>
        )}

        {!preview.valid ? (
          <div className="campus-alert error">
            <AlertCircle size={16} />
            <span>
              {REASON_MESSAGES[preview.reason || ""] || "This invitation cannot be used right now."}
            </span>
          </div>
        ) : !user ? (
          <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
            <button
              className="button dark full"
              onClick={() => api.startGithubLogin(`/join/${code}`)}
            >
              <Github size={18} /> Continue with GitHub to Join
            </button>
            <small>
              After signing in with GitHub, you&apos;ll return here to confirm your details and
              faculty sharing consent.
            </small>
          </div>
        ) : (
          <form onSubmit={handleJoin} className="campus-join-form">
            <div className="campus-signed-in">
              <img src={user.avatarUrl} alt={user.username} />
              <span>
                <b>{user.displayName}</b>
                <small>@{user.username}</small>
              </span>
            </div>

            <div className="campus-two-fields">
              <label>
                Roll Number <small>(optional, private)</small>
                <input
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                  placeholder="e.g. CS21042"
                  maxLength={40}
                />
              </label>
              <label>
                Department <small>(optional, private)</small>
                <input
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g. Computer Science"
                  maxLength={80}
                />
              </label>
            </div>

            <label className="campus-consent-box">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                I explicitly consent to sharing my Campus League activity, score, and optional
                roll number/department with authorized faculty at <b>{preview.college.name}</b>.
                My roll number and department remain private and are never shown on public
                leaderboards.
              </span>
            </label>

            {joinError && (
              <div className="campus-alert error">
                <AlertCircle size={16} />
                <span>{joinError}</span>
              </div>
            )}

            <button className="button dark full" disabled={submitting || !consent}>
              {submitting ? <Loader2 className="spin" size={16} /> : <Check size={16} />}
              {submitting ? "Enrolling…" : "Enroll in Campus League"}
            </button>
          </form>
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


export function CampusInvitesPage() {
  const { leagueId: routeLeagueId } = useParams();
  const queryClient = useQueryClient();
  const toast = useToast();

  const { data: colleges = [], isLoading: collegesLoading } = useData(
    "campus-my-colleges",
    api.campusMyColleges,
  );

  const [selectedCollegeId, setSelectedCollegeId] = useState("");
  const activeCollegeId = selectedCollegeId || colleges[0]?.id || "";

  const { data: leagues = [], isLoading: leaguesLoading } = useData(
    ["campus-college-leagues", activeCollegeId],
    async () => (activeCollegeId ? api.campusCollegeLeagues(activeCollegeId) : []),
  );

  const [selectedLeagueId, setSelectedLeagueId] = useState(routeLeagueId || "");
  const activeLeagueId = useMemo(() => {
    if (routeLeagueId) return routeLeagueId;
    if (selectedLeagueId && leagues.some((l) => l.id === selectedLeagueId)) return selectedLeagueId;
    return leagues[0]?.id || "";
  }, [routeLeagueId, selectedLeagueId, leagues]);

  const { data: invites = [], isLoading: invitesLoading } = useData(
    ["campus-league-invites", activeLeagueId],
    async () => (activeLeagueId ? api.campusLeagueInvites(activeLeagueId) : []),
  );

  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("100");
  const [expiresAt, setExpiresAt] = useState("");
  const [creating, setCreating] = useState(false);

  const createInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLeagueId) return;
    setCreating(true);
    try {
      await api.campusCreateInvite(activeLeagueId, {
        label: label.trim() || undefined,
        maxUses: maxUses.trim() ? Number(maxUses) : null,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      });
      setLabel("");
      await queryClient.invalidateQueries({ queryKey: ["campus-league-invites", activeLeagueId] });
      toast.show("Invitation link created!");
    } catch (err) {
      toast.show(extractApiError(err, "Could not create invitation."));
    } finally {
      setCreating(false);
    }
  };

  const revokeInvite = async (inviteId: string) => {
    if (!activeLeagueId) return;
    try {
      await api.campusRevokeInvite(activeLeagueId, inviteId);
      await queryClient.invalidateQueries({ queryKey: ["campus-league-invites", activeLeagueId] });
      toast.show("Invitation revoked.");
    } catch (err) {
      toast.show(extractApiError(err, "Could not revoke invitation."));
    }
  };

  const copyLink = (code: string) => {
    const url = `${window.location.origin}/join/${code}`;
    navigator.clipboard?.writeText(url);
    toast.show("Join link copied to clipboard!");
  };

  if (collegesLoading) {
    return (
      <section className="page-content">
        <Skeleton />
        <Skeleton />
      </section>
    );
  }

  if (!colleges.length && !routeLeagueId) {
    return (
      <section className="page-content narrow">
        <div className="empty-state">
          You don&apos;t have faculty or college-admin access to any Campus League yet.
        </div>
      </section>
    );
  }

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>
            <Link2 size={13} /> FACULTY INVITATIONS
          </Pill>
          <h1>Invite students securely.</h1>
          <p>
            Generate expiring, usage-limited links for your Campus League. Students must sign in
            with GitHub and give explicit consent before enrolling.
          </p>
        </div>
        {activeLeagueId && (
          <Link className="button ghost" to={`/campus/leagues/${activeLeagueId}/dashboard`}>
            <BarChart3 size={16} /> View League Dashboard
          </Link>
        )}
      </div>

      {!routeLeagueId && (
        <div className="filter-bar campus-selectors">
          <label>
            College
            <select
              value={activeCollegeId}
              onChange={(e) => {
                setSelectedCollegeId(e.target.value);
                setSelectedLeagueId("");
              }}
            >
              {colleges.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.myRole})
                </option>
              ))}
            </select>
          </label>
          <label>
            Campus League
            <select
              value={activeLeagueId}
              onChange={(e) => setSelectedLeagueId(e.target.value)}
              disabled={leaguesLoading || !leagues.length}
            >
              {leagues.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.status})
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {activeLeagueId && (
        <form className="form-card campus-invite-form" onSubmit={createInvite}>
          <h3>Generate New Invitation Link</h3>
          <div className="campus-invite-fields">
            <label>
              Label (optional)
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. CSE 3rd Year Batch A"
                maxLength={100}
              />
            </label>
            <label>
              Max Uses (blank = unlimited)
              <input
                type="number"
                min={1}
                max={5000}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="100"
              />
            </label>
            <label>
              Expires At (optional)
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </label>
          </div>
          <button className="button dark" disabled={creating}>
            {creating ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}
            Generate Invite Link
          </button>
        </form>
      )}

      <div className="data-table campus-invites-table" style={{ marginTop: 24 }}>
        <div className="table-head">
          <span>Invitation</span>
          <span>Usage</span>
          <span>Expires</span>
          <span>Status</span>
          <span>Actions</span>
        </div>
        {invitesLoading ? (
          <Skeleton />
        ) : invites.length ? (
          invites.map((inv) => {
            const badge = getInviteBadge(inv);
            return (
              <div className="table-row" key={inv.id}>
                <span>
                  <b>{inv.label || "General Invite"}</b>
                  <small>/join/{inv.code}</small>
                </span>
                <span>
                  {inv.usesCount} / {inv.maxUses ?? "∞"}
                </span>
                <span>
                  {inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString() : "Never"}
                </span>
                <span>
                  <Pill>{badge.label}</Pill>
                </span>
                <span className="admin-actions">
                  <button type="button" onClick={() => copyLink(inv.code)}>
                    <Copy size={13} /> Copy
                  </button>
                  {inv.isActive && (
                    <button
                      type="button"
                      className="row-action"
                      onClick={() => revokeInvite(inv.id)}
                    >
                      <Ban size={13} /> Revoke
                    </button>
                  )}
                </span>
              </div>
            );
          })
        ) : (
          <div className="empty-state">
            No invitations generated yet. Create one above to onboard students.
          </div>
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

export function CampusFacultyDashboard() {
  const { leagueId = "" } = useParams();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  const {
    data: participation,
    isLoading: partLoading,
    isError: partError,
    error: partErrObj,
  } = useData(["campus-participation", leagueId], () => api.campusLeagueParticipation(leagueId));

  const { data: board, isLoading: boardLoading } = useData(
    ["campus-leaderboard", leagueId, selectedWeek],
    () => api.campusLeagueLeaderboard(leagueId, selectedWeek),
  );

  const { data: report } = useData(
    ["campus-report", leagueId],
    () => api.campusLeagueReport(leagueId),
  );

  const canFinalize =
    (participation?.myRole === "COLLEGE_ADMIN" || participation?.myRole === "GLOBAL_ADMIN") &&
    !participation?.isFinalized;

  const handleFinalize = async () => {
    setFinalizing(true);
    try {
      const isEarly =
        participation?.league.endAt
          ? Date.now() < new Date(participation.league.endAt).getTime()
          : false;
      await api.campusFinalizeLeague(leagueId, isEarly);
      setConfirmFinalize(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["campus-participation", leagueId] }),
        queryClient.invalidateQueries({ queryKey: ["campus-report", leagueId] }),
        queryClient.invalidateQueries({ queryKey: ["campus-leaderboard", leagueId] }),
      ]);
      toast.show("Final standings frozen! Report snapshot is now locked.");
    } catch (err) {
      toast.show(extractApiError(err, "Unable to finalize standings."));
    } finally {
      setFinalizing(false);
    }
  };

  if (partLoading) {
    return (
      <section className="page-content">
        <Skeleton />
        <Skeleton />
      </section>
    );
  }

  if (partError || !participation) {
    return (
      <section className="page-content narrow">
        <div className="empty-state">
          {extractApiError(partErrObj, "You do not have faculty access to this Campus League.")}
        </div>
      </section>
    );
  }

  const { league, summary, weeklyTrends, students } = participation;
  const startStr = new Date(league.startAt).toLocaleDateString();
  const endStr = new Date(league.endAt).toLocaleDateString();
  const participationPct =
    summary.totalEnrolled > 0
      ? Math.round((summary.activeStudents / summary.totalEnrolled) * 100)
      : 0;

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>
            <BarChart3 size={13} /> FACULTY LEAGUE DASHBOARD
          </Pill>
          <h1>{league.name}</h1>
          <p>
            <b>{league.college.name}</b> · {startStr} – {endStr} · Status: <b>{league.status}</b>
            {participation.isFinalized && " · Standings Finalized"}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="button ghost" to={`/campus/leagues/${league.id}/invites`}>
            <Link2 size={16} /> Manage Invites
          </Link>
          <a className="button ghost" href={api.campusReportCsvUrl(league.id)}>
            <Download size={16} /> Export CSV
          </a>
          <Link className="button dark" to={`/campus/leagues/${league.id}/report`}>
            <FileText size={16} /> Printable Report
          </Link>
        </div>
      </div>

      {report && (
        <article className="panel campus-report-banner" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            <div>
              <span>
                {report.isFinalized ? "FINALIZED REPORT SNAPSHOT" : "LIVE REPORT PREVIEW"}
              </span>
              <h3>
                {report.isFinalized
                  ? `Standings locked on ${new Date(report.finalizedAt || "").toLocaleDateString()}`
                  : `${participationPct}% participation · ${report.summary.neverSyncedCount} never synced · ${report.summary.staleSyncedCount} stale sync`}
              </h3>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {report.isFinalized ? (
                <Pill>
                  <Lock size={12} /> Finalized Snapshot
                </Pill>
              ) : (
                canFinalize && (
                  <button
                    className="button dark small"
                    onClick={() => setConfirmFinalize(true)}
                  >
                    <Lock size={14} /> Finalize Standings
                  </button>
                )
              )}
            </div>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: "#475467" }}>
            {report.isFinalized
              ? "Later GitHub syncs will not alter this finalized report or CSV export. The live leaderboard below remains active for reference."
              : "Review student sync freshness before finalizing. Students marked Never Synced or Stale may have contributions waiting to sync from GitHub."}
          </p>
        </article>
      )}

      <div className="stat-grid">
        {[
          ["Total enrolled", String(summary.totalEnrolled), `${summary.daysRemaining} days remaining`],
          ["Active students", String(summary.activeStudents), "≥ 1 eligible contribution"],
          ["Inactive students", String(summary.inactiveStudents), "No eligible activity yet"],
          ["League points", summary.totalPoints.toLocaleString(), `${summary.totalContributions} eligible items`],
        ].map(([label, value, meta]) => (
          <article className="stat" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{meta}</small>
          </article>
        ))}
      </div>

      <article className="panel" style={{ marginTop: 20 }}>
        <div className="panel-title">
          <div>
            <span>Weekly participation trends</span>
            <h3>Active students &amp; points per week</h3>
          </div>
          {summary.activeWeekNumber && <Pill>Week {summary.activeWeekNumber} in progress</Pill>}
        </div>
        <div className="chart" style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weeklyTrends}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eaecf0" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#667085" }} />
              <YAxis tick={{ fontSize: 11, fill: "#667085" }} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="totalPoints" name="League points" fill="#1d9a6c" radius={[6, 6, 0, 0]} />
              <Bar dataKey="activeStudents" name="Active students" fill="#101828" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>

      <div className="section-subhead" style={{ marginTop: 28 }}>
        <div>
          <h2>Fair 30-Day League Leaderboard</h2>
          <p>
            Server-computed from eligible external contributions within {startStr} – {endStr}.
            Excludes global scores, quest bonuses, and private roll numbers.
          </p>
        </div>
      </div>

      <div className="filter-bar">
        <div className="segmented" style={{ flexWrap: "wrap" }}>
          <button
            className={selectedWeek === null ? "active" : ""}
            onClick={() => setSelectedWeek(null)}
          >
            All Weeks
          </button>
          {weeklyTrends.map((w) => (
            <button
              key={w.weekNumber}
              className={selectedWeek === w.weekNumber ? "active" : ""}
              onClick={() => setSelectedWeek(w.weekNumber)}
            >
              {w.label}
              {w.isInProgress ? " •" : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="data-table campus-board-table">
        <div className="table-head">
          <span>Rank</span>
          <span>Student</span>
          <span>Contributions</span>
          <span>Points</span>
          <span>Status</span>
        </div>
        {boardLoading ? (
          <Skeleton />
        ) : board?.entries?.length ? (
          board.entries.map((entry) => (
            <div className="table-row" key={entry.userId}>
              <strong>#{entry.rank}</strong>
              <span className="identity">
                <img src={entry.avatarUrl} alt={entry.username} />
                <span>
                  <b>{entry.displayName}</b>
                  <small>@{entry.username}</small>
                </span>
              </span>
              <span>
                {entry.eligibleContributions} ({entry.mergedPrs} merged)
              </span>
              <strong>{entry.leaguePoints.toLocaleString()}</strong>
              <span>
                <Pill>{entry.participationStatus}</Pill>
              </span>
            </div>
          ))
        ) : (
          <div className="empty-state">No students enrolled in this league yet.</div>
        )}
      </div>

      <div className="section-subhead" style={{ marginTop: 28 }}>
        <div>
          <h2>Weekly Participation Matrix</h2>
          <p>Consecutive 7-day periods starting at league start date (final partial week handled automatically).</p>
        </div>
      </div>

      <div className="campus-matrix-wrap">
        <table className="campus-matrix">
          <thead>
            <tr>
              <th>Student</th>
              <th>Sync Freshness</th>
              {weeklyTrends.map((w) => (
                <th key={w.weekNumber}>
                  {w.label}
                  {w.isInProgress && <small className="week-live">In progress</small>}
                </th>
              ))}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {students.length ? (
              students.map((st) => (
                <tr key={st.userId}>
                  <td>
                    <b>{st.displayName}</b>
                    <small>@{st.username}</small>
                  </td>
                  <td>
                    <span
                      className={`sync-pill sync-${(st.syncFreshness || "NEVER_SYNCED").toLowerCase()}`}
                    >
                      {st.syncFreshness === "FRESH"
                        ? "Fresh"
                        : st.syncFreshness === "STALE"
                          ? "Outdated"
                          : "Never synced"}
                    </span>
                    {st.lastSyncedAt && (
                      <small>{new Date(st.lastSyncedAt).toLocaleDateString()}</small>
                    )}
                  </td>
                  {(st.weekly || []).map((ws) => (
                    <td key={ws.weekNumber} className={ws.active ? "cell-active" : "cell-inactive"}>
                      <strong>{ws.points} pts</strong>
                      <small>{ws.contributions} items</small>
                    </td>
                  ))}
                  <td>
                    <strong>{st.leaguePoints} pts</strong>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={weeklyTrends.length + 3} style={{ textAlign: "center", color: "#667085" }}>
                  No enrolled students yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {confirmFinalize && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <Lock />
            <h3>Freeze final standings for {league.name}?</h3>
            <p style={{ fontSize: 13, color: "#475467" }}>
              This creates an immutable report snapshot and marks the league as COMPLETED. Later
              GitHub syncs will not alter the finalized report or CSV export.
            </p>
            {Date.now() < new Date(league.endAt).getTime() && (
              <div className="campus-alert error" style={{ textAlign: "left" }}>
                <AlertCircle size={16} />
                <span>
                  Early finalization: this league runs until {endStr}. Confirming will freeze
                  standings immediately.
                </span>
              </div>
            )}
            <div>
              <button
                className="button ghost"
                disabled={finalizing}
                onClick={() => setConfirmFinalize(false)}
              >
                Cancel
              </button>
              <button
                className="button dark"
                disabled={finalizing}
                onClick={handleFinalize}
              >
                {finalizing ? <Loader2 className="spin" size={14} /> : <Lock size={14} />}
                Confirm Finalization
              </button>
            </div>
          </div>
        </div>
      )}

      {toast.message && (
        <div className="toast">
          <Check /> {toast.message}
        </div>
      )}
    </section>
  );
}

export function CampusPrintableReport() {
  const { leagueId = "" } = useParams();
  const {
    data: report,
    isLoading,
    isError,
    error,
  } = useData(["campus-report", leagueId], () => api.campusLeagueReport(leagueId));

  if (isLoading) {
    return (
      <section className="page-content">
        <Skeleton />
        <Skeleton />
      </section>
    );
  }

  if (isError || !report) {
    return (
      <section className="page-content narrow">
        <div className="empty-state">
          {extractApiError(error, "You do not have access to view this report.")}
        </div>
      </section>
    );
  }

  const startStr = new Date(report.league.startAt).toLocaleDateString();
  const endStr = new Date(report.league.endAt).toLocaleDateString();
  const generatedStr = new Date(report.generatedAt).toLocaleString();

  return (
    <section className="page-content campus-print-page">
      <div className="campus-print-toolbar no-print">
        <Link className="button ghost" to={`/campus/leagues/${leagueId}/dashboard`}>
          ← Back to Dashboard
        </Link>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a className="button ghost" href={api.campusReportCsvUrl(leagueId)}>
            <Download size={16} /> Download CSV
          </a>
          <button className="button dark" onClick={() => window.print()}>
            <Printer size={16} /> Print / Save as PDF
          </button>
        </div>
      </div>

      <article className="campus-print-doc">
        <header className="print-cover">
          <div>
            <span className="print-brand">GITHUB LEAGUE · CAMPUS EDITION</span>
            <h1>{report.league.name}</h1>
            <p className="print-college">
              {report.league.college.name}
              {report.league.college.city ? `, ${report.league.college.city}` : ""}
            </p>
          </div>
          <div className="print-meta">
            <span>
              <b>Duration:</b> {startStr} – {endStr}
            </span>
            <span>
              <b>Status:</b> {report.isFinalized ? "FINALIZED" : `${report.league.status} (Preview)`}
            </span>
            <span>
              <b>Generated:</b> {generatedStr}
            </span>
            {report.finalizedBy && (
              <span>
                <b>Finalized by:</b> @{report.finalizedBy.username}
              </span>
            )}
          </div>
        </header>

        <section className="print-section">
          <h2>Competition Summary</h2>
          <div className="print-kpi-grid">
            <div>
              <span>Enrolled Students</span>
              <strong>{report.summary.totalEnrolled}</strong>
            </div>
            <div>
              <span>Active Participants</span>
              <strong>{report.summary.activeStudents}</strong>
            </div>
            <div>
              <span>Participation Rate</span>
              <strong>{report.summary.participationPct}%</strong>
            </div>
            <div>
              <span>Eligible Contributions</span>
              <strong>{report.summary.totalContributions}</strong>
            </div>
            <div>
              <span>Total League Points</span>
              <strong>{report.summary.totalPoints.toLocaleString()}</strong>
            </div>
          </div>
        </section>

        <section className="print-section">
          <h2>Final Leaderboard</h2>
          <table className="print-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Student Name</th>
                <th>GitHub</th>
                <th>League Pts</th>
                <th>Contributions</th>
                <th>Merged PRs</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {report.standings.length ? (
                report.standings.map((s) => (
                  <tr key={s.userId}>
                    <td>#{s.rank}</td>
                    <td>{s.displayName}</td>
                    <td>@{s.username}</td>
                    <td>
                      <b>{s.leaguePoints.toLocaleString()}</b>
                    </td>
                    <td>{s.eligibleContributions}</td>
                    <td>{s.mergedPrs}</td>
                    <td>{s.participationStatus}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", color: "#667085" }}>
                    No consenting students enrolled in this league.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="print-section">
          <h2>Weekly Participation Summary</h2>
          <table className="print-table">
            <thead>
              <tr>
                <th>Period</th>
                <th>Active Students</th>
                <th>Inactive Students</th>
                <th>Contributions</th>
                <th>Total Points</th>
              </tr>
            </thead>
            <tbody>
              {report.weeklyTrends.map((w) => (
                <tr key={w.weekNumber}>
                  <td>{w.label}</td>
                  <td>{w.activeStudents}</td>
                  <td>{w.inactiveStudents}</td>
                  <td>{w.totalContributions}</td>
                  <td>{w.totalPoints.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <footer className="print-footer">
          <h3>Scoring Methodology &amp; Privacy Notice</h3>
          <p>{report.methodologyNote}</p>
          <small>
            {report.isFinalized
              ? `Official immutable snapshot locked at ${generatedStr}.`
              : `Live preview report generated at ${generatedStr}. Finalize standings to lock official results.`}
          </small>
        </footer>
      </article>
    </section>
  );
}

export function CampusStudentDashboard() {
  const { leagueId = "" } = useParams();
  const { data, isLoading, isError, error } = useData(["campus-league-me", leagueId], () =>
    api.campusLeagueMe(leagueId),
  );

  if (isLoading) {
    return (
      <section className="page-content">
        <Skeleton />
        <Skeleton />
      </section>
    );
  }

  if (isError || !data) {
    return (
      <section className="page-content narrow">
        <div className="empty-state">
          {extractApiError(error, "You are not enrolled in this campus league.")}
        </div>
      </section>
    );
  }

  const { league, daysRemaining, totalEnrolled, student } = data;
  const startStr = new Date(league.startAt).toLocaleDateString();
  const endStr = new Date(league.endAt).toLocaleDateString();

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>
            <Trophy size={13} /> MY CAMPUS LEAGUE
          </Pill>
          <h1>{league.name}</h1>
          <p>
            <b>{league.college.name}</b> · {startStr} – {endStr} · {daysRemaining} days remaining
          </p>
        </div>
        <Link className="button ghost" to="/dashboard">
          Sync GitHub Activity
        </Link>
      </div>

      <div className="stat-grid">
        {[
          ["League rank", `#${student.rank}`, `of ${totalEnrolled} enrolled students`],
          ["League points", student.leaguePoints.toLocaleString(), "Window-scoped score only"],
          ["Eligible items", String(student.eligibleContributions), `${student.mergedPrs} merged PRs`],
          ["Status", student.participationStatus, `${student.reviews} reviews · ${student.issues} issues`],
        ].map(([label, value, meta]) => (
          <article className="stat" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{meta}</small>
          </article>
        ))}
      </div>

      <div className="section-subhead" style={{ marginTop: 28 }}>
        <div>
          <h2>Weekly Participation</h2>
          <p>Every eligible external contribution counts toward exactly one week.</p>
        </div>
      </div>

      <div className="quest-grid">
        {(student.weekly || []).map((w) => (
          <article className={"quest-card " + (w.active ? "done" : "")} key={w.weekNumber}>
            <div className="quest-top">
              <Pill>{w.label}</Pill>
              <span className="quest-reward">
                {w.isInProgress ? "In Progress" : w.active ? "Active" : "No Activity"}
              </span>
            </div>
            <h3>
              <Zap size={16} style={{ verticalAlign: "-2px" }} /> {w.points} pts
            </h3>
            <p>{w.contributions} eligible contributions</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function CampusHubPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: colleges = [], isLoading: colLoading } = useData(
    "campus-my-colleges",
    api.campusMyColleges,
  );
  const { data: enrollments = [], isLoading: enrLoading } = useData(
    "campus-my-enrollments",
    api.campusMyEnrollments,
  );

  const managedAdminColleges = colleges.filter(
    (c) => c.myRole === "COLLEGE_ADMIN" || c.myRole === "GLOBAL_ADMIN",
  );
  const [activeCollegeId, setActiveCollegeId] = useState("");
  const selectedCollegeId = activeCollegeId || managedAdminColleges[0]?.id || "";
  const [facultyUsername, setFacultyUsername] = useState("");

  const { data: staff = [] } = useData(
    ["campus-college-roles", selectedCollegeId],
    async () => (selectedCollegeId ? api.campusCollegeRoles(selectedCollegeId) : []),
  );

  const addFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCollegeId || !facultyUsername.trim()) return;
    try {
      await api.campusAssignFaculty(selectedCollegeId, facultyUsername.trim().replace(/^@/, ""));
      setFacultyUsername("");
      await queryClient.invalidateQueries({ queryKey: ["campus-college-roles", selectedCollegeId] });
      toast.show("Faculty member added");
    } catch (err) {
      toast.show(extractApiError(err, "Could not assign faculty"));
    }
  };

  const removeFaculty = async (roleId: string) => {
    if (!selectedCollegeId) return;
    try {
      await api.campusRemoveFaculty(selectedCollegeId, roleId);
      await queryClient.invalidateQueries({ queryKey: ["campus-college-roles", selectedCollegeId] });
      toast.show("Faculty access removed");
    } catch (err) {
      toast.show(extractApiError(err, "Could not remove faculty"));
    }
  };

  if (colLoading || enrLoading) {
    return (
      <section className="page-content">
        <Skeleton />
        <Skeleton />
      </section>
    );
  }

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>
            <Trophy size={13} /> CAMPUS EDITION
          </Pill>
          <h1>Your Campus Leagues.</h1>
          <p>Access your enrolled 30-day student leagues or manage college faculty operations.</p>
        </div>
        {colleges.length > 0 && (
          <Link className="button dark" to="/campus/invites">
            <Link2 size={16} /> Manage Invites &amp; Dashboards
          </Link>
        )}
      </div>

      {enrollments.length > 0 && (
        <div style={{ marginBottom: 32 }}>
          <h2 style={{ fontSize: 18, marginBottom: 12 }}>Enrolled Student Leagues</h2>
          <div className="quest-grid">
            {enrollments.map((en) => (
              <article className="quest-card done" key={en.id}>
                <div className="quest-top">
                  <Pill>{en.league.college.name}</Pill>
                  <span className="quest-reward">{en.league.status}</span>
                </div>
                <h3>{en.league.name}</h3>
                <p>
                  {new Date(en.league.startAt).toLocaleDateString()} –{" "}
                  {new Date(en.league.endAt).toLocaleDateString()}
                </p>
                <Link className="button dark small" to={`/campus/leagues/${en.league.id}/me`}>
                  Open My League Dashboard
                </Link>
              </article>
            ))}
          </div>
        </div>
      )}

      {colleges.length > 0 && (
        <div style={{ marginBottom: 32 }}>
          <h2 style={{ fontSize: 18, marginBottom: 12 }}>Colleges You Manage</h2>
          <div className="quest-grid">
            {colleges.map((c) => (
              <article className="quest-card" key={c.id}>
                <div className="quest-top">
                  <Pill>{c.myRole}</Pill>
                  <span className="quest-reward">{c.isActive ? "Active" : "Inactive"}</span>
                </div>
                <h3>{c.name}</h3>
                <p>{c._count?.leagues ?? 0} campus league(s)</p>
                <Link className="button ghost small" to="/campus/invites">
                  Open Invites &amp; Leagues
                </Link>
              </article>
            ))}
          </div>
        </div>
      )}

      {managedAdminColleges.length > 0 && (
        <div className="form-card" style={{ gap: 14 }}>
          <h3>Manage Faculty Access</h3>
          {managedAdminColleges.length > 1 && (
            <select
              value={selectedCollegeId}
              onChange={(e) => setActiveCollegeId(e.target.value)}
            >
              {managedAdminColleges.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          )}
          <form onSubmit={addFaculty} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              value={facultyUsername}
              onChange={(e) => setFacultyUsername(e.target.value)}
              placeholder="Faculty GitHub username"
              required
            />
            <button className="button dark small">Add Faculty</button>
          </form>
          <div style={{ display: "grid", gap: 8 }}>
            {staff.map((m) => (
              <div
                key={m.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 10px",
                  border: "1px solid #eaecf0",
                  borderRadius: 10,
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <img src={m.user.avatarUrl} alt={m.user.username} style={{ width: 28, height: 28, borderRadius: 999 }} />
                  <b>@{m.user.username}</b>
                  <Pill>{m.role}</Pill>
                </span>
                {m.role === "FACULTY" && (
                  <button className="row-action" onClick={() => removeFaculty(m.id)}>
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {!enrollments.length && !colleges.length && (
        <div className="empty-state">
          You haven&apos;t joined a Campus League yet. Open your college&apos;s{" "}
          <code>/join/&lt;code&gt;</code> invite link to enroll.
        </div>
      )}

      {toast.message && (
        <div className="toast">
          <Check /> {toast.message}
        </div>
      )}
    </section>
  );
}

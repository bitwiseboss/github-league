import React, { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Activity, ArrowRight, Check, CircleHelp, Github, Loader2, Sparkles } from "lucide-react";
import { api, useAuth, useData } from "../state/auth";
import { Pill } from "../components/ui";

export function Landing() {
  const { role, loading } = useAuth();
  const { data: stats } = useData("public-stats", api.stats);
  const { data: board } = useData("public-top", () => api.leaderboard({ page: 1 }));

  if (!loading && role !== "guest") return <Navigate to="/dashboard" replace />;

  const top = board?.entries?.[0];

  return (
    <section className="hero">
      <div className="hero-copy">
        <Pill>
          <Sparkles size={14} /> Live GitHub OAuth & contribution tracking
        </Pill>
        <h1>
          Make every <em>contribution</em> count.
        </h1>
        <p>
          Connect your real GitHub account, sync pull requests, issues, and code
          reviews across external repositories, and climb the community leaderboard.
        </p>
        <div className="hero-actions">
          <Link className="button lime" to="/login">
            <Github size={18} /> Start with GitHub <ArrowRight size={16} />
          </Link>
          <span className="hero-member-note">100% real GitHub OAuth</span>
        </div>
        <div className="proof">
          {board?.entries && board.entries.length > 0 && (
            <div className="avatars">
              {board.entries.slice(0, 4).map((p) => (
                <img key={p.userId} src={p.avatarUrl} alt={p.username} />
              ))}
            </div>
          )}
          <span>
            <b>{stats?.users ?? 0}</b> developers · <b>{stats?.contributions ?? 0}</b>{" "}
            contributions tracked across <b>{stats?.communities ?? 0}</b> communities
          </span>
        </div>
      </div>
      <div className="hero-art">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="rank-card float">
          <div>
            <Pill>LIVE LEADERBOARD</Pill>
            <span className="up">Real-time sync</span>
          </div>
          <div className="rank-number">#{top?.rank ?? 1}</div>
          <div className="mini-person">
            {top ? (
              <>
                <img src={top.avatarUrl} alt={top.username} />
                <span>
                  <b>{top.displayName || top.username}</b>
                  <small>@{top.username}</small>
                </span>
                <strong>{top.score.toLocaleString()}</strong>
              </>
            ) : (
              <>
                <span className="brand-mark">
                  <Github size={18} />
                </span>
                <span>
                  <b>Claim #1 spot</b>
                  <small>Sign in with GitHub</small>
                </span>
                <strong>0</strong>
              </>
            )}
          </div>
        </div>
        <div className="code-card">
          <span>sync.ts</span>
          <p>
            <i>const</i> impact = <b>sync</b>(githubAccount);
          </p>
          <p>
            <i>return</i> impact.<b>score</b>();
          </p>
        </div>
      </div>
    </section>
  );
}

export function About() {
  return (
    <section className="page-content prose">
      <Pill>OUR MISSION</Pill>
      <h1>Open source should be visible, valued, and shared.</h1>
      <p className="lead">
        GitHub League connects to your GitHub account via OAuth and scores meaningful
        external contributions — pull requests, issues, and code reviews — while
        ignoring self-owned repositories.
      </p>
      <div className="two-col">
        <article>
          <h2>How scoring works</h2>
          <p>
            We count meaningful work across repositories you don’t own. Merged
            pull requests earn the most, followed by closed issues and reviews.
          </p>
          <ul>
            <li>Merged pull request — 10 points (Open PR — 2 points)</li>
            <li>Closed issue — 3 points (Open issue — 1 point)</li>
            <li>Code review — 2 points</li>
          </ul>
        </article>
        <article className="soft-card">
          <Activity />
          <h3>Impact over vanity</h3>
          <p>
            Self-owned repositories are excluded from league points so rankings
            reflect real collaboration on external projects.
          </p>
        </article>
      </div>
      <Link className="button dark" to="/login">
        <Github size={17} /> Start contributing
      </Link>
    </section>
  );
}

export function Contact() {
  const schema = z.object({
    name: z.string().min(2, "Please enter your name"),
    email: z.string().email("Enter a valid email"),
    message: z.string().min(12, "Tell us a little more"),
  });
  type Form = z.infer<typeof schema>;
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitSuccessful },
  } = useForm<Form>({ resolver: zodResolver(schema) });
  return (
    <section className="page-content narrow">
      <Pill>CONTACT</Pill>
      <h1>Let’s make open source stronger.</h1>
      <p>Questions, feedback, or community partnerships — we’d love to hear from you.</p>
      {isSubmitSuccessful ? (
        <div className="success">
          <Check /> Thanks — we’ll get back to you soon.
        </div>
      ) : (
        <form className="form-card" onSubmit={handleSubmit(() => {})}>
          <label>
            Name
            <input {...register("name")} placeholder="Your name" />
            {errors.name && <small>{errors.name.message}</small>}
          </label>
          <label>
            Email
            <input {...register("email")} placeholder="you@example.com" />
            {errors.email && <small>{errors.email.message}</small>}
          </label>
          <label>
            Message
            <textarea {...register("message")} placeholder="How can we help?" rows={5} />
            {errors.message && <small>{errors.message.message}</small>}
          </label>
          <button className="button dark">
            Send message <ArrowRight size={16} />
          </button>
        </form>
      )}
    </section>
  );
}

export function Login() {
  const [loading, setLoading] = useState(false);
  const start = () => {
    setLoading(true);
    api.startGithubLogin();
  };
  return (
    <section className="auth-page">
      <div className="auth-card">
        <Link className="brand" to="/">
          <span className="brand-mark">
            <Github size={18} />
          </span>
          GitHub League
        </Link>
        <Pill>SIGN IN</Pill>
        <h1>Connect your real GitHub account.</h1>
        <p>
          Sign in with GitHub OAuth to import your profile, repositories, and
          external open-source contributions.
        </p>
        <button className="button dark full" onClick={start} disabled={loading}>
          {loading ? <Loader2 className="spin" /> : <Github />}{" "}
          {loading ? "Redirecting to GitHub…" : "Continue with GitHub"}
        </button>
        <div className="auth-note">
          <Check size={15} /> Read-only GitHub OAuth (`read:user`, `user:email`) — no write access requested.
        </div>
        <small>By continuing, you agree to connect your public GitHub profile to the leaderboard.</small>
      </div>
    </section>
  );
}

export function Callback() {
  const nav = useNavigate();
  const { login } = useAuth();
  const params = new URLSearchParams(window.location.search);
  const initialError = params.get("error");
  const [errorMsg, setErrorMsg] = useState(initialError || "");

  React.useEffect(() => {
    if (initialError) return;
    login()
      .then((user) => {
        nav(user.communityId ? "/dashboard" : "/onboarding", { replace: true });
      })
      .catch(() => {
        setErrorMsg("We couldn’t verify your GitHub session. Please try again.");
      });
  }, [initialError, login, nav]);

  return (
    <section className="auth-page">
      <div className="auth-card centered">
        {errorMsg ? (
          <>
            <CircleHelp className="big" />
            <h2>GitHub sign-in didn’t finish</h2>
            <p>{errorMsg}</p>
            <Link className="button dark" to="/login">
              Try again
            </Link>
          </>
        ) : (
          <>
            <Loader2 className="spin big" />
            <h2>Setting up your league profile</h2>
            <p>We’re securely connecting your GitHub account.</p>
          </>
        )}
      </div>
    </section>
  );
}

export function Onboarding() {
  const nav = useNavigate();
  const { refreshUser } = useAuth();
  const { data: communityList = [], isLoading } = useData("communities", api.communities);
  const [selected, setSelected] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const handleJoin = async () => {
    setSaving(true);
    setErr("");
    try {
      if (selected === "new") {
        await api.joinCommunity({ name: name.trim() });
      } else {
        await api.joinCommunity({ communityId: selected });
      }
      await refreshUser();
      await api.sync().catch(() => {});
      nav("/dashboard", { replace: true });
    } catch {
      setErr("Could not save community selection. Please try again.");
      setSaving(false);
    }
  };

  return (
    <section className="auth-page">
      <div className="auth-card">
        <Pill>ONE LAST STEP</Pill>
        <h1>Where do you build?</h1>
        <p>Join your college or developer community to unlock local rankings.</p>
        {isLoading ? (
          <Loader2 className="spin" />
        ) : (
          <div className="community-list">
            {communityList.map((c) => (
              <button
                key={c.id}
                className={selected === c.id ? "selected" : ""}
                onClick={() => {
                  setSelected(c.id);
                  setCreating(false);
                }}
              >
                <span>
                  <b>{c.name}</b>
                  <small>{c.memberCount} builders</small>
                </span>
                {selected === c.id && <Check />}
              </button>
            ))}
          </div>
        )}
        {creating ? (
          <label>
            Community name
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSelected("new");
              }}
              placeholder="e.g. NIT Surathkal"
            />
          </label>
        ) : (
          <button
            className="text-link"
            onClick={() => {
              setCreating(true);
              setSelected("new");
            }}
          >
            + My community isn’t listed
          </button>
        )}
        {err && <small>{err}</small>}
        <button
          className="button dark full"
          disabled={saving || !selected || (selected === "new" && name.trim().length < 2)}
          onClick={handleJoin}
        >
          {saving ? <Loader2 className="spin" /> : null}
          {selected === "new" ? "Create and join" : "Join community"}{" "}
          <ArrowRight size={16} />
        </button>
      </div>
    </section>
  );
}

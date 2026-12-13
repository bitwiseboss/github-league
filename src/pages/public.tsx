import React, { createContext, useContext, useMemo, useState } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import axios from "axios";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Activity, ArrowRight, Bell, Check, ChevronDown, CircleHelp, Copy, Github, LayoutDashboard, Loader2, LogOut, Mail, Menu, MoreHorizontal, Settings, Shield, Sparkles, Trophy, Users, X, Zap } from "lucide-react";
import { communities, me, people } from "../data/mock";
import { api, useAuth } from "../state/auth";
import { Leaderboard, Pill } from "../components/ui";

export function Landing() {
  const { role, loading } = useAuth();
  if (!loading && role !== "guest") return <Navigate to="/dashboard" replace />;
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <Pill>
            <Sparkles size={14} /> The open-source league for students
          </Pill>
          <h1>
            Make every <em>contribution</em> count.
          </h1>
          <p>
            Track your real open-source impact, build your developer reputation,
            and climb the leaderboard with your community.
          </p>
          <div className="hero-actions">
            <Link className="button lime" to="/login">
              <Github size={18} /> Start with GitHub <ArrowRight size={16} />
            </Link>
            <span className="hero-member-note">Join your college community</span>
          </div>
          <div className="proof">
            <div className="avatars">
              {people.slice(0, 4).map((p) => (
                <img key={p.userId} src={p.avatarUrl} />
              ))}
            </div>
            <span>
              Join <b>12,000+ developers</b> building in public
            </span>
          </div>
        </div>
        <div className="hero-art">
          <div className="orb orb-1" />
          <div className="orb orb-2" />
          <div className="rank-card float">
            <div>
              <Pill>LIVE RANKING</Pill>
              <span className="up">↑ 4 spots this week</span>
            </div>
            <div className="rank-number">#12</div>
            <div className="mini-person">
              <img src={me.avatarUrl} />
              <span>
                <b>Dhruv Sharma</b>
                <small>@dhruv-dev</small>
              </span>
              <strong>2,840</strong>
            </div>
          </div>
          <div className="code-card">
            <span>contribution.ts</span>
            <p>
              <i>const</i> impact = <b>build</b>(community);
            </p>
            <p>
              <i>return</i> impact.<b>compounds</b>();
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
export function About() {
  return (
    <section className="page-content prose">
      <Pill>OUR MISSION</Pill>
      <h1>Open source should be visible, valued, and shared.</h1>
      <p className="lead">
        GitHub League gives student developers a home for the work that rarely
        fits in a résumé line — the fixes, reviews, and helpful issues that move
        software forward.
      </p>
      <div className="two-col">
        <article>
          <h2>How scoring works</h2>
          <p>
            We count meaningful work across repositories you don’t own. Merged
            pull requests earn the most, followed by resolved issues and
            constructive code reviews.
          </p>
          <ul>
            <li>Merged pull request — 10 points</li>
            <li>Closed issue — 3 points</li>
            <li>Accepted review — 2 points</li>
          </ul>
        </article>
        <article className="soft-card">
          <Activity />
          <h3>Impact over vanity</h3>
          <p>
            We value collaboration. Your rank comes from helping projects and
            people beyond your own repositories.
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
      <p>
        Questions, feedback, or community partnerships — we’d love to hear from
        you.
      </p>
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
            <textarea
              {...register("message")}
              placeholder="How can we help?"
              rows={5}
            />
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
  const [method, setMethod] = useState("");
  const nav = useNavigate();
  const start = (provider: string) => {
    setMethod(provider);
    setLoading(true);
    api.startGithubLogin();
    setTimeout(() => nav("/auth/callback"), 900);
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
        <Pill>WELCOME BACK</Pill>
        <h1>Find your people. Build in public.</h1>
        <p>
          Sign in to see your contribution story and claim your place in the
          league.
        </p>
        <button
          className="button dark full"
          onClick={() => start("GitHub")}
          disabled={loading}
        >
          {loading ? <Loader2 className="spin" /> : <Github />}{" "}
          {loading ? `Connecting with ${method}…` : "Continue with GitHub"}
        </button>
        <div className="auth-divider"><span>or continue with</span></div>
        <div className="auth-options">
          <button disabled={loading} onClick={() => start("Google")}><span className="google-dot">G</span> Google</button>
          <button disabled={loading} onClick={() => start("email")}><Mail size={17} /> Email demo</button>
        </div>
        <div className="auth-note"><Check size={15} /> Demo mode — no account or GitHub token required.</div>
        <small>By continuing, you agree to our terms and privacy policy.</small>
      </div>
    </section>
  );
}
export function Callback() {
  const nav = useNavigate();
  const { login } = useAuth();
  const [failed, setFailed] = useState(
    new URLSearchParams(location.search).has("error"),
  );
  React.useEffect(() => {
    if (failed) return;
    login()
      .then(() => nav(localStorage.getItem("onboarded") ? "/dashboard" : "/onboarding"))
      .catch(() => setFailed(true));
  }, [failed, login, nav]);
  return (
    <section className="auth-page">
      <div className="auth-card centered">
        {failed ? (
          <>
            <CircleHelp className="big" />
            <h2>GitHub sign-in didn’t finish</h2>
            <p>We couldn’t verify your GitHub account. Please try again.</p>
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
  const [selected, setSelected] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const options = creating
    ? [
        ...communities,
        {
          id: "new",
          name: name || "Your new community",
          memberCount: 0,
          createdAt: "2026-09-18",
        },
      ]
    : communities;
  return (
    <section className="auth-page">
      <div className="auth-card">
        <Pill>ONE LAST STEP</Pill>
        <h1>Where do you build?</h1>
        <p>
          Join your college or developer community to unlock local rankings.
        </p>
        <div className="community-list">
          {options.map((c) => (
            <button
              key={c.id}
              className={selected === c.id ? "selected" : ""}
              onClick={() => setSelected(c.id)}
            >
              <span>
                <b>{c.name}</b>
                <small>{c.memberCount} builders</small>
              </span>
              {selected === c.id && <Check />}
            </button>
          ))}
        </div>
        {creating ? (
          <label>
            Community name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. NIT Surathkal"
            />
          </label>
        ) : (
          <button className="text-link" onClick={() => setCreating(true)}>
            + My community isn’t listed
          </button>
        )}
        <button
          className="button dark full"
          disabled={!selected || (selected === "new" && !name.trim())}
          onClick={() => {
            localStorage.setItem("onboarded", "true");
            nav("/dashboard");
          }}
        >
          {selected === "new" ? "Create and join" : "Join community"}{" "}
          <ArrowRight size={16} />
        </button>
      </div>
    </section>
  );
}

import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Briefcase,
  Check,
  CheckCircle2,
  Compass,
  DollarSign,
  ExternalLink,
  Flame,
  GitPullRequest,
  Github,
  Loader2,
  Plus,
  Search,
  Send,
  Sparkles,
  Target,
  Users,
  Zap,
} from "lucide-react";
import { api, useAuth, useData, type Bounty } from "../state/auth";
import { Pill, Skeleton, useToast } from "../components/ui";

const LANGUAGES = ["All", "TypeScript", "JavaScript", "Python", "C++", "Go", "Rust", "Java"];

export function DiscoverPage() {
  const { user } = useAuth();
  const [lang, setLang] = useState("All");
  const { data: issueData, isLoading: issuesLoading, refetch } = useData(
    ["good-first-issues", lang],
    () => api.goodFirstIssues(lang),
  );
  const { data: quests = [], isLoading: questsLoading } = useData(
    ["quests", user?.id],
    async () => (user ? api.quests() : []),
  );

  const completedQuests = quests.filter((q) => q.completed).length;

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>
            <Compass size={13} /> EXPLORE &amp; QUESTS
          </Pill>
          <h1>Find your next open-source PR.</h1>
          <p>
            Complete guided quests to boost your Proof-of-Work score, or pick a live
            beginner-friendly GitHub issue to contribute today.
          </p>
        </div>
        <button className="button ghost" onClick={() => refetch()}>
          Refresh live issues
        </button>
      </div>

      {user && (
        <div className="quest-section">
          <div className="section-subhead">
            <div>
              <h2>Active Quests</h2>
              <p>
                {completedQuests} of {quests.length} completed — inspired by Quira-style progression.
              </p>
            </div>
            <Pill>
              <Target size={13} /> {completedQuests}/{quests.length} done
            </Pill>
          </div>
          {questsLoading ? (
            <Skeleton />
          ) : (
            <div className="quest-grid">
              {quests.map((q) => {
                const pct = Math.round((q.progress / q.target) * 100);
                return (
                  <article className={"quest-card " + (q.completed ? "done" : "")} key={q.id}>
                    <div className="quest-top">
                      <Pill>{q.category}</Pill>
                      <span className="quest-reward">{q.rewardLabel}</span>
                    </div>
                    <h3>{q.title}</h3>
                    <p>{q.description}</p>
                    <div className="quest-bar">
                      <div style={{ width: `${pct}%` }} />
                    </div>
                    <small>
                      {q.completed ? "Completed" : `${q.progress} / ${q.target} progress`}
                    </small>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="section-subhead" style={{ marginTop: 36 }}>
        <div>
          <h2>Live Good First Issues on GitHub</h2>
          <p>Real unassigned open issues ready for your next external PR.</p>
        </div>
      </div>

      <div className="filter-bar">
        <div className="segmented" style={{ flexWrap: "wrap" }}>
          {LANGUAGES.map((l) => (
            <button key={l} className={lang === l ? "active" : ""} onClick={() => setLang(l)}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {issuesLoading ? (
        <>
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </>
      ) : issueData?.rateLimited ? (
        <div className="empty-state">
          GitHub public search rate limit reached.{" "}
          {!user ? (
            <Link to="/login" className="text-link">
              Sign in with GitHub
            </Link>
          ) : (
            "Please wait a minute and click Refresh."
          )}
        </div>
      ) : issueData?.issues?.length ? (
        <div className="issue-grid">
          {issueData.issues.map((issue) => (
            <a
              href={issue.url}
              target="_blank"
              rel="noreferrer"
              className="issue-card"
              key={issue.id}
            >
              <div className="issue-top">
                <span className="repo-pill">{issue.repoName}</span>
                <ExternalLink size={14} />
              </div>
              <h3>{issue.title}</h3>
              <div className="issue-tags">
                {issue.labels.map((lbl) => (
                  <Pill key={lbl}>{lbl}</Pill>
                ))}
              </div>
              <small>
                #{issue.number} · {issue.comments} comments · Updated {issue.updatedAt}
              </small>
            </a>
          ))}
        </div>
      ) : (
        <div className="empty-state">No open good-first-issues returned for this filter.</div>
      )}
    </section>
  );
}

export function BountiesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState("ALL");
  const [difficulty, setDifficulty] = useState("ALL");
  const [showCreate, setShowCreate] = useState(false);
  const [claiming, setClaiming] = useState<Bounty | null>(null);

  // Create form state
  const [repoFullName, setRepoFullName] = useState("");
  const [issueUrl, setIssueUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [rewardAmount, setRewardAmount] = useState("50");
  const [currency, setCurrency] = useState<"USD" | "INR">("USD");
  const [bountyDiff, setBountyDiff] = useState<"Easy" | "Medium" | "Hard">("Medium");
  const [tagsText, setTagsText] = useState("TypeScript, Bugfix");
  const [submitting, setSubmitting] = useState(false);

  // Claim form state
  const [prUrl, setPrUrl] = useState("");
  const [claimNote, setClaimNote] = useState("");

  const { data: list = [], isLoading } = useData(["bounties", status, difficulty], () =>
    api.bounties({ status, difficulty }),
  );

  const rewardNum = Math.max(0, Number(rewardAmount) || 0);
  const platformFee = Math.round(rewardNum * 0.05 * 100) / 100;

  const createBounty = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createBounty({
        repoFullName,
        issueUrl,
        title,
        description,
        rewardAmount: rewardNum,
        currency,
        difficulty: bountyDiff,
        tags: tagsText
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      await queryClient.invalidateQueries({ queryKey: ["bounties"] });
      setShowCreate(false);
      setRepoFullName("");
      setIssueUrl("");
      setTitle("");
      setDescription("");
      toast.show("Bounty published to the marketplace!");
    } catch {
      toast.show("Check your fields (valid GitHub issue URL & min reward 5 required).");
    } finally {
      setSubmitting(false);
    }
  };

  const submitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claiming) return;
    setSubmitting(true);
    try {
      await api.claimBounty(claiming.id, { prUrl, note: claimNote });
      await queryClient.invalidateQueries({ queryKey: ["bounties"] });
      setClaiming(null);
      setPrUrl("");
      setClaimNote("");
      toast.show("PR claim submitted — sponsor notified!");
    } catch {
      toast.show("Enter a valid Pull Request URL.");
    } finally {
      setSubmitting(false);
    }
  };

  const reviewClaim = async (claimId: string, decision: "APPROVED" | "REJECTED") => {
    await api.reviewBountyClaim(claimId, decision);
    await queryClient.invalidateQueries({ queryKey: ["bounties"] });
    toast.show(decision === "APPROVED" ? "Bounty approved and marked PAID!" : "Claim returned for updates.");
  };

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>
            <DollarSign size={13} /> SPONSORED BOUNTIES
          </Pill>
          <h1>Get rewarded for shipping PRs.</h1>
          <p>
            Maintainers and companies attach real rewards to GitHub issues (Algora-style).
            Solve the issue, link your PR, and earn payouts + league points.
          </p>
        </div>
        {user ? (
          <button className="button dark" onClick={() => setShowCreate(!showCreate)}>
            <Plus size={16} /> {showCreate ? "Close form" : "Post a bounty"}
          </button>
        ) : (
          <Link className="button dark" to="/login">
            <Github size={16} /> Sign in to post or claim
          </Link>
        )}
      </div>

      {showCreate && (
        <form className="form-card" style={{ marginBottom: 28 }} onSubmit={createBounty}>
          <h3>Publish a GitHub Issue Bounty</h3>
          <div className="two-col" style={{ margin: 0, gap: 14 }}>
            <label>
              Repository (owner/repo)
              <input
                value={repoFullName}
                onChange={(e) => setRepoFullName(e.target.value)}
                placeholder="e.g. bitwiseboss/github-league"
                required
              />
            </label>
            <label>
              GitHub Issue URL
              <input
                type="url"
                value={issueUrl}
                onChange={(e) => setIssueUrl(e.target.value)}
                placeholder="https://github.com/owner/repo/issues/12"
                required
              />
            </label>
          </div>
          <label>
            Bounty title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Fix mobile navigation layout & add dark mode toggle"
              required
            />
          </label>
          <label>
            Acceptance criteria &amp; details
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what needs to be solved and how the PR will be verified..."
              required
            />
          </label>
          <div className="bounty-form-row">
            <label>
              Reward amount
              <input
                type="number"
                min={5}
                value={rewardAmount}
                onChange={(e) => setRewardAmount(e.target.value)}
                required
              />
            </label>
            <label>
              Currency
              <select value={currency} onChange={(e) => setCurrency(e.target.value as "USD" | "INR")}>
                <option value="USD">USD ($)</option>
                <option value="INR">INR (₹)</option>
              </select>
            </label>
            <label>
              Difficulty
              <select
                value={bountyDiff}
                onChange={(e) => setBountyDiff(e.target.value as "Easy" | "Medium" | "Hard")}
              >
                <option>Easy</option>
                <option>Medium</option>
                <option>Hard</option>
              </select>
            </label>
          </div>
          <label>
            Tags (comma separated)
            <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
          </label>
          <div className="auth-note">
            <Sparkles size={15} /> Transparent monetization: Developer receives{" "}
            <b>
              {currency} {rewardNum}
            </b>{" "}
            · GitHub League 5% platform fee:{" "}
            <b>
              {currency} {platformFee}
            </b>
          </div>
          <button className="button dark" disabled={submitting}>
            {submitting ? <Loader2 className="spin" /> : <Plus size={16} />} Publish Bounty
          </button>
        </form>
      )}

      <div className="filter-bar">
        <div className="segmented">
          {["ALL", "OPEN", "IN_REVIEW", "PAID"].map((s) => (
            <button key={s} className={status === s ? "active" : ""} onClick={() => setStatus(s)}>
              {s.replace("_", " ")}
            </button>
          ))}
        </div>
        <div className="segmented subtle">
          {["ALL", "Easy", "Medium", "Hard"].map((d) => (
            <button
              key={d}
              className={difficulty === d ? "active" : ""}
              onClick={() => setDifficulty(d)}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <>
          <Skeleton />
          <Skeleton />
        </>
      ) : list.length ? (
        <div className="bounty-grid">
          {list.map((b) => {
            const isCreator = user && (user.id === b.creatorId || user.isAdmin);
            return (
              <article className="bounty-card" key={b.id}>
                <div className="bounty-head">
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Pill>{b.status.replace("_", " ")}</Pill>
                    <Pill>{b.difficulty}</Pill>
                  </div>
                  <strong className="bounty-reward">
                    {b.currency === "INR" ? "₹" : "$"}
                    {b.rewardAmount.toLocaleString()}
                  </strong>
                </div>
                <h3>{b.title}</h3>
                <a href={b.issueUrl} target="_blank" rel="noreferrer" className="repo-link">
                  {b.repoFullName} <ArrowUpRight size={14} />
                </a>
                <p>{b.description}</p>
                {b.tags.length > 0 && (
                  <div className="issue-tags">
                    {b.tags.map((t) => (
                      <Pill key={t}>{t}</Pill>
                    ))}
                  </div>
                )}
                <div className="bounty-foot">
                  <span className="bounty-author">
                    <img src={b.creator.avatarUrl} alt={b.creator.username} />@{b.creator.username}
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <a href={b.issueUrl} target="_blank" rel="noreferrer" className="button ghost small">
                      View Issue
                    </a>
                    {user && (b.status === "OPEN" || b.status === "IN_REVIEW") && (
                      <button className="button dark small" onClick={() => setClaiming(b)}>
                        <GitPullRequest size={14} /> Submit PR
                      </button>
                    )}
                  </div>
                </div>
                {b.claims.length > 0 && (
                  <div className="claims-box">
                    <small>Submitted PR claims ({b.claims.length})</small>
                    {b.claims.map((c) => (
                      <div className="claim-row" key={c.id}>
                        <a href={c.prUrl} target="_blank" rel="noreferrer">
                          @{c.claimant.username} — {c.status} <ExternalLink size={12} />
                        </a>
                        {isCreator && c.status === "PENDING" && (
                          <div className="claim-actions">
                            <button onClick={() => reviewClaim(c.id, "APPROVED")}>Approve</button>
                            <button onClick={() => reviewClaim(c.id, "REJECTED")}>Reject</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty-state">
          No bounties posted for this filter yet. Be the first maintainer or sponsor to post one!
        </div>
      )}

      {claiming && (
        <div className="modal-backdrop">
          <form className="modal" style={{ width: "min(460px, 92vw)" }} onSubmit={submitClaim}>
            <h3>Claim: {claiming.title}</h3>
            <label style={{ display: "grid", gap: 6, fontSize: 13 }}>
              Pull Request URL
              <input
                type="url"
                value={prUrl}
                onChange={(e) => setPrUrl(e.target.value)}
                placeholder="https://github.com/owner/repo/pull/42"
                required
              />
            </label>
            <label style={{ display: "grid", gap: 6, fontSize: 13 }}>
              Summary note (optional)
              <textarea
                rows={3}
                value={claimNote}
                onChange={(e) => setClaimNote(e.target.value)}
                placeholder="Explain your fix or test results..."
              />
            </label>
            <div>
              <button type="button" className="button ghost" onClick={() => setClaiming(null)}>
                Cancel
              </button>
              <button type="submit" className="button dark" disabled={submitting}>
                Submit Claim
              </button>
            </div>
          </form>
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

export function TalentPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [skill, setSkill] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [minScore, setMinScore] = useState(0);
  const [contactTarget, setContactTarget] = useState<{ username: string; displayName: string } | null>(
    null,
  );
  const [company, setCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [compensation, setCompensation] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const { data: candidates = [], isLoading } = useData(
    ["talent", search, skill, openOnly, minScore],
    () => api.talent({ search, skill, openToWork: openOnly, minScore }),
  );

  const sendOutreach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactTarget) return;
    setSending(true);
    try {
      await api.contactTalent(contactTarget.username, {
        company,
        roleTitle,
        compensation,
        message,
      });
      setContactTarget(null);
      setCompany("");
      setRoleTitle("");
      setCompensation("");
      setMessage("");
      toast.show(`Opportunity sent to @${contactTarget.username}!`);
    } catch {
      toast.show("Please enter company, role, and a message (min 10 chars).");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>
            <Briefcase size={13} /> VERIFIED TALENT POOL
          </Pill>
          <h1>Hire developers by Proof-of-Work.</h1>
          <p>
            Every developer here is verified via GitHub OAuth with real external PRs, issues,
            and code reviews — no fake resume claims.
          </p>
        </div>
        {user ? (
          <Link className="button ghost" to="/profile">
            Update my hiring availability
          </Link>
        ) : (
          <Link className="button dark" to="/login">
            <Github size={16} /> Join Talent Pool
          </Link>
        )}
      </div>

      <div className="member-filters">
        <label>
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, @username, or headline"
          />
        </label>
        <input
          style={{ border: "1px solid #dce4df", borderRadius: 9, padding: 11, fontSize: 13 }}
          value={skill}
          onChange={(e) => setSkill(e.target.value)}
          placeholder="Exact skill (e.g. React, C++)"
        />
        <select value={minScore} onChange={(e) => setMinScore(Number(e.target.value))}>
          <option value={0}>Any score</option>
          <option value={10}>10+ pts</option>
          <option value={50}>50+ pts</option>
          <option value={100}>100+ pts</option>
        </select>
        <button
          className={openOnly ? "button dark small" : "button ghost small"}
          onClick={() => setOpenOnly(!openOnly)}
        >
          {openOnly ? <Check size={14} /> : null} Open to Work only
        </button>
      </div>

      {isLoading ? (
        <Skeleton />
      ) : candidates.length ? (
        <div className="member-grid">
          {candidates.map((dev) => (
            <article className="member-card" key={dev.id}>
              <div className="member-top">
                <img src={dev.avatarUrl} alt={dev.username} />
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "end" }}>
                  {dev.openToWork && <span className="availability">Open to work</span>}
                  {dev.plan !== "free" && <Pill>{dev.plan.toUpperCase()}</Pill>}
                </div>
              </div>
              <h3>{dev.displayName}</h3>
              <Link to={"/u/" + dev.username}>@{dev.username}</Link>
              <small>{dev.headline || dev.communityName || "Open-source developer"}</small>
              <p>{dev.bio || "Verified GitHub contributor building in public."}</p>
              {dev.skills?.length > 0 && (
                <div className="member-skills">
                  {dev.skills.slice(0, 5).map((tag) => (
                    <Pill key={tag}>{tag}</Pill>
                  ))}
                </div>
              )}
              <div className="member-footer">
                <span>
                  <Zap size={14} /> {dev.score.toLocaleString()} pts · {dev.totalContributions} synced
                </span>
                {user && user.username !== dev.username ? (
                  <button
                    className="button dark"
                    onClick={() =>
                      setContactTarget({ username: dev.username, displayName: dev.displayName })
                    }
                  >
                    <Send size={13} /> Contact
                  </button>
                ) : (
                  <Link className="button ghost" to={"/u/" + dev.username}>
                    Profile
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">No developers match those filters yet.</div>
      )}

      {contactTarget && (
        <div className="modal-backdrop">
          <form className="modal" style={{ width: "min(460px, 92vw)" }} onSubmit={sendOutreach}>
            <h3>Reach out to {contactTarget.displayName}</h3>
            <input
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company or team name"
              required
            />
            <input
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              placeholder="Role / Internship / Project (e.g. Frontend Intern)"
              required
            />
            <input
              value={compensation}
              onChange={(e) => setCompensation(e.target.value)}
              placeholder="Compensation / Stipend (optional, e.g. $2k/mo)"
            />
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tell them why their GitHub contributions caught your eye..."
              required
            />
            <div>
              <button type="button" className="button ghost" onClick={() => setContactTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="button dark" disabled={sending}>
                Send Opportunity
              </button>
            </div>
          </form>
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

export function PricingPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [selectedPlan, setSelectedPlan] = useState<"pro" | "recruiter" | "sponsor">("pro");
  const [email, setEmail] = useState("");
  const [orgName, setOrgName] = useState("");
  const [notes, setNotes] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.requestMonetizationPlan({
        email,
        plan: selectedPlan,
        orgName,
        notes,
      });
      setSubmitted(true);
      toast.show("Request saved! We will follow up via email.");
    } catch {
      toast.show("Please enter a valid email address.");
    } finally {
      setSubmitting(false);
    }
  };

  const tiers = [
    {
      name: "Developer Free",
      price: "$0",
      period: "forever",
      tagline: "For students & open-source contributors",
      features: [
        "Real GitHub OAuth & PR/Issue/Review sync",
        "Global & campus community leaderboards",
        "Embeddable GitHub README SVG Proof-of-Work badge",
        "Claim open-source bounties & complete quests",
      ],
      cta: "Get started free",
      action: () => (window.location.href = user ? "/dashboard" : "/login"),
      highlight: false,
    },
    {
      name: "Developer Pro",
      price: "$7",
      period: "/ month",
      tagline: "Stand out to recruiters & sponsors",
      features: [
        "Everything in Free + PRO profile badge",
        "Priority placement in the Verified Talent Pool",
        "Profile visitor & recruiter view analytics",
        "Verified Proof-of-Work certificate & custom headline",
      ],
      cta: "Request Pro Access",
      action: () => setSelectedPlan("pro"),
      highlight: true,
    },
    {
      name: "Bounty Sponsors",
      price: "5%",
      period: "per paid bounty",
      tagline: "Like Algora & Polar — pay only on merged work",
      features: [
        "Attach cash rewards to any GitHub issue",
        "Automatic PR claim notifications & verification",
        "Featured placement on the Bounties & Explore feeds",
        "Attract hungry student & OSS builders fast",
      ],
      cta: "Sponsor a Bounty",
      action: () => (window.location.href = "/bounties"),
      highlight: false,
    },
    {
      name: "Recruiter & Campus",
      price: "$49",
      period: "/ month",
      tagline: "Hire pre-vetted engineers by real merged PRs",
      features: [
        "Unlimited filters by skills, score & Open-to-Work",
        "Direct structured outreach to developer inboxes",
        "Verified contribution audit (self-owned repos excluded)",
        "Sponsored college hackathons & quests",
      ],
      cta: "Request Recruiter Seat",
      action: () => setSelectedPlan("recruiter"),
      highlight: false,
    },
  ];

  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <Pill>
            <Flame size={13} /> MONETIZATION &amp; PLANS
          </Pill>
          <h1>Built for developers, funded by hiring &amp; bounties.</h1>
          <p>
            Free for open-source builders forever. Monetize through B2B recruiting,
            5% sponsored bounty fees, and optional Developer Pro upgrades.
          </p>
        </div>
      </div>

      <div className="pricing-grid">
        {tiers.map((tier) => (
          <article className={"pricing-card " + (tier.highlight ? "featured" : "")} key={tier.name}>
            {tier.highlight && <Pill>MOST POPULAR</Pill>}
            <h3>{tier.name}</h3>
            <div className="price-line">
              <strong>{tier.price}</strong>
              <span>{tier.period}</span>
            </div>
            <p className="pricing-tag">{tier.tagline}</p>
            <ul>
              {tier.features.map((f) => (
                <li key={f}>
                  <CheckCircle2 size={15} /> {f}
                </li>
              ))}
            </ul>
            <button
              className={tier.highlight ? "button lime full" : "button dark full"}
              onClick={tier.action}
            >
              {tier.cta}
            </button>
          </article>
        ))}
      </div>

      <div className="form-card" style={{ marginTop: 36 }}>
        <h3>Activate Pro, Recruiter Seat, or Sponsor a Hackathon</h3>
        <p style={{ color: "#667085", fontSize: 13, margin: 0 }}>
          Submit your details below — requests are saved directly to your GitHub League database and
          can be approved in the Admin Console (or connected to Stripe/Razorpay Checkout anytime).
        </p>
        {submitted ? (
          <div className="success">
            <Check /> Your {selectedPlan.toUpperCase()} request has been recorded!
          </div>
        ) : (
          <form onSubmit={submitRequest} style={{ display: "grid", gap: 14 }}>
            <div className="two-col" style={{ margin: 0, gap: 14 }}>
              <label>
                Plan / Partnership
                <select
                  value={selectedPlan}
                  onChange={(e) =>
                    setSelectedPlan(e.target.value as "pro" | "recruiter" | "sponsor")
                  }
                >
                  <option value="pro">Developer Pro ($7/mo)</option>
                  <option value="recruiter">Recruiter &amp; Hiring ($49/mo)</option>
                  <option value="sponsor">Bounty / Quest Sponsor (5% fee)</option>
                </select>
              </label>
              <label>
                Work or Personal Email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  required
                />
              </label>
            </div>
            <label>
              Company / College / Organization (optional)
              <input
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="e.g. Acme Labs or JECRC Tech Club"
              />
            </label>
            <label>
              Notes (e.g. hiring roles, bounty budget, or GitHub handle)
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tell us what you want to launch..."
              />
            </label>
            <button className="button dark" disabled={submitting}>
              {submitting ? <Loader2 className="spin" /> : <Users size={16} />} Submit Request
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

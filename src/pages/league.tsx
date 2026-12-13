import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Award, Check, ChevronRight, Code2, Github, Loader2, MapPin, Search, Star, Users, Zap } from "lucide-react";
import { jecrcLeaderboard, repositories, universityRankings } from "../data/mock";
import { api, useData } from "../state/auth";
import { Pill, Skeleton, useToast } from "../components/ui";

export function Universities() {
  const [query, setQuery] = useState("");
  const rows = universityRankings.filter((u) => u.name.toLowerCase().includes(query.toLowerCase()));
  return <section className="page-content university-page">
    <Pill><MapPin size={13} /> COLLEGE LEAGUE</Pill>
    <div className="page-heading"><div><h1>Universities building in public.</h1><p>See where student communities are making their mark in open source.</p></div><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a university" /></div>
    <div className="university-hero">
      <div><span>JECRC UNIVERSITY</span><h2>#2 in India this month</h2><p>516 builders earned 84,260 community points through meaningful open-source work.</p><Link className="button lime" to="/university/jecrc">Explore JECRC <ChevronRight size={17}/></Link></div>
      <div className="u-score"><strong>84,260</strong><small>league points</small><b>↑ 18% this month</b></div>
    </div>
    <div className="university-table">
      <div className="university-row table-label"><span>Rank</span><span>University</span><span>Builders</span><span>League score</span><span>Momentum</span></div>
      {rows.map((u) => <Link className={'university-row ' + (u.name === 'JECRC University' ? 'featured' : '')} key={u.name} to={u.name === 'JECRC University' ? '/university/jecrc' : '/leaderboard'}><strong>#{u.rank}</strong><span className="university-name"><i style={{background:u.color}} /> <b>{u.name}</b>{u.name === 'JECRC University' && <Pill>Your university</Pill>}</span><span>{u.members}</span><b>{u.score.toLocaleString()}</b><span className="positive">{u.trend}</span></Link>)}
    </div>
  </section>;
}

export function UniversityProfile() {
  return <section className="page-content university-page">
    <Link className="back-link" to="/universities">← All university rankings</Link>
    <div className="college-banner"><div className="college-seal">J</div><div><Pill>JAIPUR, RAJASTHAN</Pill><h1>JECRC University</h1><p>A growing community of student builders shipping their first open-source impact.</p></div><div className="college-actions"><Link className="button ghost" to="/university/jecrc/members"><Users size={16}/> Members</Link><Link className="button dark" to="/university/jecrc/rankings"><Zap size={16}/> JECRC rankings</Link></div></div>
    <div className="stat-grid"><article className="stat"><span>India rank</span><strong>#2</strong><small className="positive">↑ 1 place this month</small></article><article className="stat"><span>Community score</span><strong>84.2k</strong><small className="positive">↑ 18% this month</small></article><article className="stat"><span>Active this week</span><strong>187</strong><small>of 516 builders</small></article><article className="stat"><span>PRs merged</span><strong>1,462</strong><small>this semester</small></article></div>
    <div className="community-spotlight"><div><Pill>COMMUNITY CHALLENGE</Pill><h2>Hacktoberfest sprint</h2><p>43 contributors are on track to unlock the collaborative builder badge. Three days remain.</p><button className="button dark">View challenge <ChevronRight size={16}/></button></div><div className="challenge-ring"><b>72%</b><small>goal complete</small></div></div>
  </section>;
}

export function CollegeRankings() {
  return <section className="page-content college-ranking"><Link className="back-link" to="/university/jecrc">← JECRC University</Link><div className="college-ranking-hero"><div><Pill><Zap size={13}/> JECRC UNIVERSITY</Pill><h1>College leaderboard.</h1><p>These positions are calculated only from work by JECRC University members — they are not global or community-wide ranks.</p></div><div><b>September 2026</b><span>Updated moments ago</span></div></div><div className="college-ranking-note"><span>✦</span> Your campus position is based on eligible open-source contributions this semester.</div><div className="college-ranking-table"><div className="college-rank-row rank-label"><span>JECRC rank</span><span>Builder</span><span>Merged PRs</span><span>College score</span><span>Movement</span></div>{jecrcLeaderboard.map((member) => <Link className={'college-rank-row ' + (member.username === 'dhruv-dev' ? 'your-college-rank' : '')} to={member.username === 'dhruv-dev' ? '/profile' : '/u/' + member.username} key={member.username}><strong className={member.rank < 4 ? 'rank-medal' : ''}>#{member.rank}</strong><span className="college-identity"><img src={member.avatarUrl}/><span><b>{member.displayName}</b><small>@{member.username} · JECRC University</small></span>{member.username === 'dhruv-dev' && <Pill>You</Pill>}</span><span>{member.prs}</span><b>{member.score.toLocaleString()}</b><span className={member.change === '—' ? '' : 'positive'}>{member.change}</span></Link>)}</div></section>;
}

const jecrcMembers = [
  { name: "Akshat Sharma", handle: "akshat-dev", rank: 1, year: "3rd year · CSE", score: 4210, role: "Frontend contributor", bio: "Building accessible interfaces and helping first-time contributors.", skills: ["React", "TypeScript", "UI/UX"], status: "Open to collaborate", avatar: "https://i.pravatar.cc/160?img=13" },
  { name: "Priya Sharma", handle: "priya-oss", rank: 2, year: "4th year · AI & DS", score: 3980, role: "ML open-source contributor", bio: "Working on practical ML tooling, documentation and inclusive tech communities.", skills: ["Python", "ML", "OpenCV"], status: "Mentoring beginners", avatar: "https://i.pravatar.cc/160?img=45" },
  { name: "Rohan Gupta", handle: "rohancode", rank: 3, year: "2nd year · CSE", score: 3460, role: "Backend builder", bio: "APIs, systems design, and good coffee. Looking for hackathon teammates.", skills: ["Node.js", "Go", "Docker"], status: "Open to collaborate", avatar: "https://i.pravatar.cc/160?img=12" },
  { name: "Ananya Jain", handle: "ananya-designs", rank: 4, year: "3rd year · IT", score: 3210, role: "Product designer & dev", bio: "Making developer tools simpler and more delightful to use.", skills: ["Figma", "React", "CSS"], status: "Available for projects", avatar: "https://i.pravatar.cc/160?img=32" },
  { name: "Kabir Singh", handle: "kabir-sec", rank: 5, year: "4th year · CSE", score: 2890, role: "Security researcher", bio: "Web security enthusiast contributing to safer open-source software.", skills: ["Security", "Python", "Linux"], status: "Open to collaborate", avatar: "https://i.pravatar.cc/160?img=11" },
  { name: "Ishita Verma", handle: "ishita-codes", rank: 7, year: "2nd year · AI & DS", score: 2550, role: "Mobile developer", bio: "Android builder learning in public and looking for meaningful projects.", skills: ["Kotlin", "Firebase", "Android"], status: "Learning together", avatar: "https://i.pravatar.cc/160?img=49" },
];
export function Members() {
  const [query, setQuery] = useState(""); const [skill, setSkill] = useState("All skills"); const [connected, setConnected] = useState<string[]>([]); const toast = useToast();
  const skills = ["All skills", ...Array.from(new Set(jecrcMembers.flatMap((member) => member.skills)))];
  const result = jecrcMembers.filter((member) => (`${member.name} ${member.handle} ${member.role} ${member.skills.join(" ")}`).toLowerCase().includes(query.toLowerCase()) && (skill === "All skills" || member.skills.includes(skill)));
  return <section className="page-content members-page"><Link className="back-link" to="/university/jecrc">← JECRC University</Link><div className="members-heading"><div><Pill><Users size={13}/> MEMBER DIRECTORY</Pill><h1>Find your next collaborator.</h1><p>Meet active builders at JECRC University, explore what they work on, and send a connection request.</p></div><div className="member-count"><strong>516</strong><span>builders in the community</span></div></div><div className="member-filters"><label><Search size={17}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, skills, or interest" /></label><select value={skill} onChange={(e) => setSkill(e.target.value)}>{skills.map((item) => <option key={item}>{item}</option>)}</select><span>{result.length} matching builders</span></div><div className="member-grid">{result.map((member) => <article className="member-card" key={member.handle}><div className="member-top"><img src={member.avatar}/><span className="availability">{member.status}</span></div><h3>{member.name}</h3><a href={`https://github.com/${member.handle}`} target="_blank" rel="noreferrer">@{member.handle}</a><small>{member.year} · {member.role}</small><p>{member.bio}</p><div className="member-skills">{member.skills.map((tag) => <Pill key={tag}>{tag}</Pill>)}</div><div className="member-footer"><span><Zap size={14}/> {member.score.toLocaleString()} pts</span><button className={connected.includes(member.handle) ? "button ghost connected" : "button dark"} onClick={() => { if (!connected.includes(member.handle)) { setConnected((old) => [...old, member.handle]); toast.show(`Connection request sent to ${member.name}`); }}}>{connected.includes(member.handle) ? <><Check size={15}/> Request sent</> : 'Connect'}</button></div></article>)}</div>{!result.length && <div className="empty-state">No JECRC members match that search.</div>}{toast.message && <div className="toast"><Check/> {toast.message}</div>}</section>;
}

export function Repositories() {
  const { data, isLoading } = useData("repositories", api.repositories);
  const [items, setItems] = useState(repositories);
  const [syncing, setSyncing] = useState(false);
  const toast = useToast();
  const toggle = (id:string) => setItems((old) => old.map((r) => r.id === id ? {...r, tracked: !r.tracked, lastSync: !r.tracked ? 'Just added' : r.lastSync} : r));
  const list = data ? items : [];
  return <section className="page-content repo-page">
    <div className="page-heading"><div><Pill><Github size={13}/> GITHUB WORKSPACE</Pill><h1>Your connected repositories.</h1><p>Choose public projects to track. Personal repositories never affect your league score.</p></div><button className="button dark" disabled={syncing} onClick={() => {setSyncing(true); setTimeout(()=>{setSyncing(false);toast.show('Repository scan complete — 5 projects found')}, 1700)}}>{syncing ? <Loader2 className="spin"/> : <Github size={17}/>} {syncing ? 'Scanning GitHub…' : 'Scan repositories'}</button></div>
    <div className="sync-status"><span className="pulse"/> GitHub connected as <b>@dhruv-dev</b><span>Last import: 2 min ago</span><button onClick={() => toast.show('Sync queued — contributions will appear shortly')}>Sync contribution activity</button></div>
    <div className="repo-grid">{isLoading ? [1,2,3].map((x)=><Skeleton key={x}/>) : list.map((repo)=><article className="repo-card" key={repo.id}><div className="repo-card-top"><Code2/><button className={repo.tracked ? 'track active' : 'track'} onClick={()=>toggle(repo.id)}>{repo.tracked ? <><Check size={14}/> Tracking</> : 'Track repo'}</button></div><h3>{repo.name}</h3><p>{repo.description}</p><div className="repo-meta"><span><i/> {repo.language}</span><span><Star size={14}/> {repo.stars.toLocaleString()}</span><span>{repo.forks.toLocaleString()} forks</span></div><small>{repo.tracked ? `Synced ${repo.lastSync}` : 'Not currently tracked'}</small></article>)}</div>
    {toast.message && <div className="toast"><Check/> {toast.message}</div>}
  </section>;
}

export function Achievements() {
 const badges = [["First merge","Your first PR accepted","Unlocked"],["Community catalyst","Helped 10 first-time contributors","Unlocked"],["Review champion","25 meaningful code reviews","18 / 25"],["Open source streak","Contribute 14 days in a row","12 / 14"],["University top 10","Reach the top 10 at JECRC","Unlocked"],["Hacktober builder","Complete the October sprint","In progress"]];
 return <section className="page-content"><Pill><Award size={13}/> ACHIEVEMENTS</Pill><h1>Every contribution tells a story.</h1><p className="page-intro">Collect badges as you build, review, and help the JECRC University community grow.</p><div className="achievement-summary"><Award/><div><b>8 of 24 badges unlocked</b><span>You're in the top 18% of builders this semester.</span></div><strong>33%</strong></div><div className="badge-grid">{badges.map(([title, desc, status], i)=><article className={status === 'Unlocked' ? 'badge-card unlocked' : 'badge-card'} key={title}><div className="badge-icon">{i < 2 ? <Award/> : <Zap/>}</div><Pill>{status}</Pill><h3>{title}</h3><p>{desc}</p></article>)}</div></section>
}

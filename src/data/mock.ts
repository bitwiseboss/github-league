export type Role = "guest" | "developer" | "admin";
export type User = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  githubUrl: string;
  communityId: string;
  communityName: string;
  score: number;
  rank: number;
  joinedAt: string;
  isAdmin: boolean;
  isBlocked: boolean;
  visibility: "public" | "private";
  bio?: string;
};
export type Contribution = {
  id: string;
  userId: string;
  repoName: string;
  repoUrl: string;
  type: "PR" | "ISSUE" | "REVIEW";
  status: "OPEN" | "MERGED" | "CLOSED";
  title: string;
  points: number;
  createdAt: string;
  syncedAt: string;
};
export type Community = {
  id: string;
  name: string;
  memberCount: number;
  createdAt: string;
};
export type Entry = {
  rank: number;
  userId: string;
  username: string;
  avatarUrl: string;
  communityName: string;
  score: number;
};
export const me: User = {
  id: "u1",
  username: "dhruv-dev",
  displayName: "Dhruv Sharma",
  avatarUrl: "https://i.pravatar.cc/160?img=15",
  githubUrl: "https://github.com/dhruv-dev",
  communityId: "c1",
  communityName: "JECRC University",
  score: 2840,
  rank: 7,
  joinedAt: "2025-08-13",
  isAdmin: false,
  isBlocked: false,
  visibility: "public",
  bio: "Building thoughtful tools for developer communities.",
};
export const people: Entry[] = [
  {
    rank: 1,
    userId: "u2",
    username: "ananya-codes",
    avatarUrl: "https://i.pravatar.cc/160?img=32",
    communityName: "BITS Pilani",
    score: 6240,
  },
  {
    rank: 2,
    userId: "u3",
    username: "rohanbuilds",
    avatarUrl: "https://i.pravatar.cc/160?img=12",
    communityName: "IIT Bombay",
    score: 5820,
  },
  {
    rank: 3,
    userId: "u4",
    username: "sana-oss",
    avatarUrl: "https://i.pravatar.cc/160?img=44",
    communityName: "NIT Trichy",
    score: 5190,
  },
  {
    rank: 4,
    userId: "u5",
    username: "devansh-k",
    avatarUrl: "https://i.pravatar.cc/160?img=11",
    communityName: "Delhi Tech Community",
    score: 4910,
  },
  {
    rank: 5,
    userId: "u6",
    username: "neha-io",
    avatarUrl: "https://i.pravatar.cc/160?img=45",
    communityName: "JECRC University",
    score: 4380,
  },
  {
    rank: 7,
    userId: "u1",
    username: "dhruv-dev",
    avatarUrl: me.avatarUrl,
    communityName: "JECRC University",
    score: 2840,
  },
  {
    rank: 13,
    userId: "u7",
    username: "tanmay-ai",
    avatarUrl: "https://i.pravatar.cc/160?img=14",
    communityName: "IIIT Hyderabad",
    score: 2750,
  },
  {
    rank: 8,
    userId: "u8",
    username: "tanvi-sh",
    avatarUrl: "https://i.pravatar.cc/160?img=49",
    communityName: "JECRC University",
    score: 2620,
  },
];
export const contributions: Contribution[] = [
  {
    id: "1",
    userId: "u1",
    repoName: "vercel/next.js",
    repoUrl: "#",
    type: "PR",
    status: "MERGED",
    title: "Improve streaming response handling",
    points: 30,
    createdAt: "2026-09-16",
    syncedAt: "2026-09-17",
  },
  {
    id: "2",
    userId: "u1",
    repoName: "facebook/react",
    repoUrl: "#",
    type: "REVIEW",
    status: "MERGED",
    title: "Review: Simplify hydration warning copy",
    points: 10,
    createdAt: "2026-09-14",
    syncedAt: "2026-09-15",
  },
  {
    id: "3",
    userId: "u1",
    repoName: "shadcn-ui/ui",
    repoUrl: "#",
    type: "ISSUE",
    status: "CLOSED",
    title: "Missing keyboard focus state",
    points: 8,
    createdAt: "2026-09-10",
    syncedAt: "2026-09-11",
  },
  {
    id: "4",
    userId: "u1",
    repoName: "tanstack/query",
    repoUrl: "#",
    type: "PR",
    status: "OPEN",
    title: "Add safer default mutation retries",
    points: 0,
    createdAt: "2026-09-08",
    syncedAt: "2026-09-09",
  },
  {
    id: "5",
    userId: "u1",
    repoName: "vitejs/vite",
    repoUrl: "#",
    type: "PR",
    status: "MERGED",
    title: "Document warmup option behavior",
    points: 25,
    createdAt: "2026-09-03",
    syncedAt: "2026-09-04",
  },
  {
    id: "6",
    userId: "u1",
    repoName: "microsoft/TypeScript",
    repoUrl: "#",
    type: "REVIEW",
    status: "MERGED",
    title: "Review: Compiler error documentation",
    points: 12,
    createdAt: "2026-08-29",
    syncedAt: "2026-08-30",
  },
];
export const communities: Community[] = [
  { id: "c1", name: "JECRC University", memberCount: 516, createdAt: "2024-01-12" },
  { id: "c2", name: "BITS Pilani", memberCount: 312, createdAt: "2024-02-20" },
  {
    id: "c3",
    name: "IIIT Hyderabad",
    memberCount: 281,
    createdAt: "2024-03-02",
  },
  {
    id: "c4",
    name: "Delhi Tech Community",
    memberCount: 647,
    createdAt: "2024-05-18",
  },
  { id: "c5", name: "Manipal University Jaipur", memberCount: 244, createdAt: "2024-06-09" },
  { id: "c6", name: "Poornima College of Engineering", memberCount: 176, createdAt: "2024-07-22" },
];

export type Repository = {
  id: string;
  name: string;
  description: string;
  language: string;
  stars: number;
  forks: number;
  lastSync: string;
  tracked: boolean;
};
export const repositories: Repository[] = [
  { id: "r1", name: "vercel/next.js", description: "The React framework for the web.", language: "TypeScript", stars: 132000, forks: 28500, lastSync: "2 min ago", tracked: true },
  { id: "r2", name: "facebook/react", description: "The library for web and native interfaces.", language: "JavaScript", stars: 239000, forks: 49300, lastSync: "2 min ago", tracked: true },
  { id: "r3", name: "tanstack/query", description: "Powerful asynchronous state management.", language: "TypeScript", stars: 46000, forks: 3200, lastSync: "Never", tracked: false },
  { id: "r4", name: "vitejs/vite", description: "Next generation frontend tooling.", language: "TypeScript", stars: 76000, forks: 6800, lastSync: "Yesterday", tracked: true },
  { id: "r5", name: "microsoft/TypeScript", description: "TypeScript is a superset of JavaScript.", language: "TypeScript", stars: 109000, forks: 12800, lastSync: "Never", tracked: false },
];

export const universityRankings = [
  { rank: 1, name: "BITS Pilani", score: 98540, members: 312, trend: "+12%", color: "#7b61c9" },
  { rank: 2, name: "JECRC University", score: 84260, members: 516, trend: "+18%", color: "#e06c48" },
  { rank: 3, name: "IIIT Hyderabad", score: 79820, members: 281, trend: "+9%", color: "#1d9a6c" },
  { rank: 4, name: "IIT Bombay", score: 74230, members: 396, trend: "+7%", color: "#3178c6" },
  { rank: 5, name: "NIT Trichy", score: 68210, members: 267, trend: "+5%", color: "#d9981e" },
  { rank: 6, name: "Manipal University Jaipur", score: 48900, members: 244, trend: "+14%", color: "#c34d8b" },
];

export const jecrcLeaderboard = [
  { rank: 1, username: "akshat-dev", displayName: "Akshat Sharma", score: 4210, prs: 48, avatarUrl: "https://i.pravatar.cc/160?img=13", change: "+2" },
  { rank: 2, username: "priya-oss", displayName: "Priya Sharma", score: 3980, prs: 43, avatarUrl: "https://i.pravatar.cc/160?img=45", change: "+1" },
  { rank: 3, username: "rohancode", displayName: "Rohan Gupta", score: 3460, prs: 38, avatarUrl: "https://i.pravatar.cc/160?img=12", change: "+4" },
  { rank: 4, username: "ananya-designs", displayName: "Ananya Jain", score: 3210, prs: 35, avatarUrl: "https://i.pravatar.cc/160?img=32", change: "—" },
  { rank: 5, username: "kabir-sec", displayName: "Kabir Singh", score: 2890, prs: 29, avatarUrl: "https://i.pravatar.cc/160?img=11", change: "+3" },
  { rank: 6, username: "dhruv-dev", displayName: "Dhruv Sharma", score: 2840, prs: 28, avatarUrl: me.avatarUrl, change: "+2" },
  { rank: 7, username: "ishita-codes", displayName: "Ishita Verma", score: 2550, prs: 24, avatarUrl: "https://i.pravatar.cc/160?img=49", change: "+1" },
  { rank: 8, username: "arjun-creates", displayName: "Arjun Kapoor", score: 2410, prs: 22, avatarUrl: "https://i.pravatar.cc/160?img=14", change: "+2" },
  { rank: 9, username: "sneha-builds", displayName: "Sneha Rao", score: 2230, prs: 21, avatarUrl: "https://i.pravatar.cc/160?img=44", change: "+1" },
  { rank: 10, username: "yash-dev", displayName: "Yash Malhotra", score: 2090, prs: 19, avatarUrl: "https://i.pravatar.cc/160?img=52", change: "+3" },
  { rank: 11, username: "riya-oss", displayName: "Riya Gupta", score: 1980, prs: 17, avatarUrl: "https://i.pravatar.cc/160?img=32", change: "—" },
  { rank: 12, username: "dev-patel", displayName: "Dev Patel", score: 1840, prs: 16, avatarUrl: "https://i.pravatar.cc/160?img=33", change: "+1" },
];
export const trend = [
  { week: "Jul 8", score: 1540 },
  { week: "Jul 15", score: 1680 },
  { week: "Jul 22", score: 1790 },
  { week: "Jul 29", score: 1870 },
  { week: "Aug 5", score: 2050 },
  { week: "Aug 12", score: 2190 },
  { week: "Aug 19", score: 2310 },
  { week: "Aug 26", score: 2460 },
  { week: "Sep 2", score: 2650 },
  { week: "Sep 9", score: 2840 },
];

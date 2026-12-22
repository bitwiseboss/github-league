export const ALLOWED_DISCOVER_LANGUAGES = [
  "All",
  "TypeScript",
  "JavaScript",
  "Python",
  "C++",
  "Go",
  "Rust",
  "Java",
] as const;

export type DiscoverLanguage = (typeof ALLOWED_DISCOVER_LANGUAGES)[number];

export function normalizeDiscoverLanguage(raw?: string): DiscoverLanguage {
  if (!raw) return "All";
  const match = ALLOWED_DISCOVER_LANGUAGES.find(
    (lang) => lang.toLowerCase() === raw.trim().toLowerCase(),
  );
  if (!match) {
    throw new Error(`Unsupported language filter: ${raw}`);
  }
  return match;
}

export function isSafeHttpsUrl(value: string): boolean {
  if (!value || /\s/.test(value)) return false;
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) <= 0x1f) return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

const REPO_NAME_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_ISSUE_RE = /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/issues\/(\d+)\/?$/;
const GITHUB_PR_RE = /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)\/?$/;

export function isValidRepoFullName(value: string): boolean {
  return REPO_NAME_RE.test(value.trim());
}

export function parseGitHubIssueUrl(
  value: string,
): { repoFullName: string; number: number; normalizedUrl: string } | null {
  if (!isSafeHttpsUrl(value)) return null;
  try {
    const u = new URL(value);
    if (u.hostname.toLowerCase() !== "github.com") return null;
    const match = GITHUB_ISSUE_RE.exec(u.pathname);
    if (!match) return null;
    const repoFullName = `${match[1]}/${match[2]}`;
    const number = Number(match[3]);
    return {
      repoFullName,
      number,
      normalizedUrl: `https://github.com/${repoFullName}/issues/${number}`,
    };
  } catch {
    return null;
  }
}

export function parseGitHubPrUrl(
  value: string,
): { repoFullName: string; number: number; normalizedUrl: string } | null {
  if (!isSafeHttpsUrl(value)) return null;
  try {
    const u = new URL(value);
    if (u.hostname.toLowerCase() !== "github.com") return null;
    const match = GITHUB_PR_RE.exec(u.pathname);
    if (!match) return null;
    const repoFullName = `${match[1]}/${match[2]}`;
    const number = Number(match[3]);
    return {
      repoFullName,
      number,
      normalizedUrl: `https://github.com/${repoFullName}/pull/${number}`,
    };
  } catch {
    return null;
  }
}

export function isAllowedOrigin(origin: string | undefined, configuredOrigin: string): boolean {
  if (!origin) return true; // Same-origin navigation / curl / server-to-server
  const allowed = configuredOrigin
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (process.env.NODE_ENV !== "production" && process.env.VERCEL !== "1") {
    allowed.push("http://localhost:5173", "http://127.0.0.1:5173");
  }
  return allowed.includes(origin);
}

const BOT_UA_RE = /bot|crawler|spider|slurp|curl|wget|python-requests|axios|node-fetch|headless|lighthouse|uptime|monitor|facebookexternalhit|twitterbot|slackbot|discordbot|whatsapp/i;

export function isBotUserAgent(ua?: string): boolean {
  if (!ua || !ua.trim()) return true;
  return BOT_UA_RE.test(ua);
}

export function truncateText(value: string, maxLen: number): string {
  const clean = value.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function escXml(v: string): string {
  return String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

import { Octokit } from "@octokit/rest";
import { ContributionStatus, ContributionType, type ScoringRule } from "@prisma/client";
import { prisma } from "./prisma.js";
import { decrypt } from "./crypto.js";

type GitHubContribution = {
  nodeId: string;
  repository: { ownerLogin: string };
  authorLogin: string;
};

export const excludeSelfOwned = <T extends GitHubContribution>(items: T[]) =>
  items.filter(
    (item) => item.repository.ownerLogin.toLowerCase() !== item.authorLogin.toLowerCase(),
  );

export const scoreContribution = (
  rules: Pick<ScoringRule, "contributionType" | "status" | "points">[],
  type: ContributionType,
  status: ContributionStatus,
) =>
  rules.find((r) => r.contributionType === type && r.status === status)?.points ?? 0;

export async function fetchUserRepos(encryptedToken: string) {
  const octokit = new Octokit({ auth: decrypt(encryptedToken) });
  const { data } = await octokit.rest.repos.listForAuthenticatedUser({
    sort: "updated",
    per_page: 50,
    visibility: "public",
  });
  return data.map((repo) => ({
    id: String(repo.id),
    name: repo.full_name,
    description: repo.description || "No description provided.",
    language: repo.language || "Code",
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    url: repo.html_url,
    lastSync: repo.updated_at ? new Date(repo.updated_at).toISOString().slice(0, 10) : "Recently",
    tracked: !repo.fork,
    isOwner: true,
  }));
}

export async function searchGoodFirstIssues(language?: string, encryptedToken?: string) {
  const octokit = encryptedToken
    ? new Octokit({ auth: decrypt(encryptedToken) })
    : new Octokit();
  const langFilter =
    language && language.toLowerCase() !== "all" ? ` language:${language}` : "";
  const { data } = await octokit.rest.search.issuesAndPullRequests({
    q: `label:"good first issue" state:open is:issue no:assignee${langFilter}`,
    sort: "updated",
    order: "desc",
    per_page: 24,
  });

  return data.items.map((item) => {
    const repoName = item.repository_url.split("/").slice(-2).join("/");
    return {
      id: item.node_id,
      number: item.number,
      title: item.title,
      url: item.html_url,
      repoName,
      repoUrl: `https://github.com/${repoName}`,
      comments: item.comments,
      createdAt: item.created_at.slice(0, 10),
      updatedAt: item.updated_at.slice(0, 10),
      labels: item.labels
        .map((l) => (typeof l === "string" ? l : l.name || ""))
        .filter(Boolean)
        .slice(0, 4),
    };
  });
}

export async function syncUser(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const log = await prisma.syncLog.create({
    data: { userId, status: "PENDING" },
  });

  try {
    const octokit = new Octokit({ auth: decrypt(user.accessToken) });

    const authoredRes = await octokit.rest.search.issuesAndPullRequests({
      q: `author:${user.username}`,
      sort: "updated",
      order: "desc",
      per_page: 100,
    });

    const external = excludeSelfOwned(
      authoredRes.data.items.map((i) => ({
        nodeId: i.node_id,
        authorLogin: user.username,
        repository: { ownerLogin: i.repository_url.split("/").at(-2) || "" },
        item: i,
      })),
    );

    const rules = await prisma.scoringRule.findMany();
    let syncedCount = 0;

    for (const entry of external) {
      const i = entry.item;
      const repoName = i.repository_url.split("/").slice(-2).join("/");
      const repoHtmlUrl = `https://github.com/${repoName}`;
      const repository = await prisma.repository.upsert({
        where: { fullName: repoName },
        update: {
          url: repoHtmlUrl,
          ownerLogin: entry.repository.ownerLogin,
        },
        create: {
          fullName: repoName,
          url: repoHtmlUrl,
          ownerLogin: entry.repository.ownerLogin,
        },
      });

      const type = i.pull_request ? ContributionType.PULL_REQUEST : ContributionType.ISSUE;
      const status =
        i.state === "open"
          ? ContributionStatus.OPEN
          : i.pull_request?.merged_at
            ? ContributionStatus.MERGED
            : ContributionStatus.CLOSED;
      const points = scoreContribution(rules, type, status);

      await prisma.contribution.upsert({
        where: { githubNodeId: i.node_id },
        update: {
          status,
          title: i.title,
          url: i.html_url,
          points,
          syncedAt: new Date(),
        },
        create: {
          githubNodeId: i.node_id,
          userId,
          repositoryId: repository.id,
          type,
          status,
          title: i.title,
          url: i.html_url,
          points,
          createdAt: new Date(i.created_at),
          syncedAt: new Date(),
        },
      });
      syncedCount += 1;
    }

    const reviewedRes = await octokit.rest.search.issuesAndPullRequests({
      q: `reviewed-by:${user.username} is:pr`,
      sort: "updated",
      order: "desc",
      per_page: 20,
    });

    for (const pull of excludeSelfOwned(
      reviewedRes.data.items.map((i) => ({
        nodeId: i.node_id,
        authorLogin: user.username,
        repository: { ownerLogin: i.repository_url.split("/").at(-2) || "" },
        item: i,
      })),
    )) {
      const i = pull.item;
      const [owner, repo] = i.repository_url.split("/").slice(-2);
      if (!owner || !repo || !i.number) continue;
      const reviews = await octokit.rest.pulls.listReviews({
        owner,
        repo,
        pull_number: i.number,
        per_page: 50,
      });
      for (const review of reviews.data.filter(
        (r) => r.user?.login?.toLowerCase() === user.username.toLowerCase(),
      )) {
        const repoName = `${owner}/${repo}`;
        const repoHtmlUrl = `https://github.com/${repoName}`;
        const repository = await prisma.repository.upsert({
          where: { fullName: repoName },
          update: { url: repoHtmlUrl, ownerLogin: owner },
          create: { fullName: repoName, url: repoHtmlUrl, ownerLogin: owner },
        });
        const status =
          i.state === "open"
            ? ContributionStatus.OPEN
            : i.pull_request?.merged_at
              ? ContributionStatus.MERGED
              : ContributionStatus.CLOSED;
        const points = scoreContribution(rules, ContributionType.REVIEW, status);

        await prisma.contribution.upsert({
          where: { githubNodeId: `${i.node_id}:review:${review.id}` },
          update: {
            status,
            title: `Review: ${i.title}`,
            url: review.html_url || i.html_url,
            points,
            syncedAt: new Date(),
          },
          create: {
            githubNodeId: `${i.node_id}:review:${review.id}`,
            userId,
            repositoryId: repository.id,
            type: ContributionType.REVIEW,
            status,
            title: `Review: ${i.title}`,
            url: review.html_url || i.html_url,
            points,
            createdAt: new Date(review.submitted_at || i.created_at),
            syncedAt: new Date(),
          },
        });
        syncedCount += 1;
      }
    }

    const sum = await prisma.contribution.aggregate({
      where: { userId },
      _sum: { points: true },
    });
    const newScore = sum._sum.points || 0;

    await prisma.user.update({
      where: { id: userId },
      data: { score: newScore },
    });

    await prisma.syncLog.update({
      where: { id: log.id },
      data: { status: "SUCCESS", finishedAt: new Date() },
    });

    await prisma.notification.create({
      data: {
        userId,
        type: "SYNC",
        message:
          syncedCount > 0
            ? `GitHub sync finished: ${syncedCount} external contributions tracked (${newScore} pts total).`
            : "GitHub sync finished. Author PRs, issues, or reviews on external repos (or claim a bounty!) to earn league points.",
      },
    });

    return { log, syncedCount, score: newScore };
  } catch (error) {
    await prisma.syncLog.update({
      where: { id: log.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        errorMessage: error instanceof Error ? error.message : "Unknown sync error",
      },
    });
    throw error;
  }
}

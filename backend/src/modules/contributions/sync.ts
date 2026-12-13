import { Octokit } from "@octokit/rest";
import { ContributionStatus, ContributionType } from "@prisma/client";
import { prisma } from "../../db/prisma.js";
import { decrypt } from "../../utils/crypto.js";
import { excludeSelfOwned } from "./filter.js";
import { scoreContribution } from "../scoring/engine.js";

export async function syncUser(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const log = await prisma.syncLog.create({
    data: { userId, status: "PENDING" },
  });
  try {
    const octokit = new Octokit({ auth: decrypt(user.accessToken) });
    // Search covers the PRs and issues created by the account in both public
    // and private repositories the user granted access to. GitHub caps search
    // results at 1,000; pagination still imports every result it exposes.
    const authored = await octokit.paginate(octokit.rest.search.issuesAndPullRequests, {
      q: `author:${user.username}`,
      per_page: 100,
    });
    const external = excludeSelfOwned(
      authored.map((i) => ({
        nodeId: i.node_id,
        authorLogin: user.username,
        repository: { ownerLogin: i.repository_url.split("/").at(-2) || "" },
        item: i,
      })),
    );
    const rules = await prisma.scoringRule.findMany();
    for (const entry of external) {
      const i = entry.item;
      const repoName = i.repository_url.split("/").slice(-2).join("/");
      const repository = await prisma.repository.upsert({
        where: { fullName: repoName },
        update: {
          url: i.repository_url,
          ownerLogin: entry.repository.ownerLogin,
        },
        create: {
          fullName: repoName,
          url: i.repository_url,
          ownerLogin: entry.repository.ownerLogin,
        },
      });
      const type = i.pull_request
        ? ContributionType.PULL_REQUEST
        : ContributionType.ISSUE;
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
          createdAt: i.created_at,
          syncedAt: new Date(),
        },
      });
    }
    // A review is represented separately from the pull request so one PR can
    // still count as both an authored PR and a review where appropriate.
    const reviewed = await octokit.paginate(octokit.rest.search.issuesAndPullRequests, {
      q: `reviewed-by:${user.username} is:pr`,
      per_page: 100,
    });
    for (const pull of excludeSelfOwned(
      reviewed.map((i) => ({
        nodeId: i.node_id,
        authorLogin: user.username,
        repository: { ownerLogin: i.repository_url.split("/").at(-2) || "" },
        item: i,
      })),
    )) {
      const i = pull.item;
      const [owner, repo] = i.repository_url.split("/").slice(-2);
      if (!owner || !repo || !i.number) continue;
      const reviews = await octokit.rest.pulls.listReviews({ owner, repo, pull_number: i.number, per_page: 100 });
      for (const review of reviews.data.filter((r) => r.user?.login?.toLowerCase() === user.username.toLowerCase())) {
        const repository = await prisma.repository.upsert({
          where: { fullName: `${owner}/${repo}` },
          update: { url: i.repository_url, ownerLogin: owner },
          create: { fullName: `${owner}/${repo}`, url: i.repository_url, ownerLogin: owner },
        });
        const status = i.state === "open" ? ContributionStatus.OPEN : i.pull_request?.merged_at ? ContributionStatus.MERGED : ContributionStatus.CLOSED;
        const points = scoreContribution(rules, ContributionType.REVIEW, status);
        await prisma.contribution.upsert({
          where: { githubNodeId: `${i.node_id}:review:${review.id}` },
          update: { status, title: `Review: ${i.title}`, url: review.html_url || i.html_url, points, syncedAt: new Date() },
          create: {
            githubNodeId: `${i.node_id}:review:${review.id}`,
            userId,
            repositoryId: repository.id,
            type: ContributionType.REVIEW,
            status,
            title: `Review: ${i.title}`,
            url: review.html_url || i.html_url,
            points,
            createdAt: review.submitted_at || i.created_at,
            syncedAt: new Date(),
          },
        });
      }
    }
    const sum = await prisma.contribution.aggregate({
      where: { userId },
      _sum: { points: true },
    });
    await prisma.user.update({
      where: { id: userId },
      data: { score: sum._sum.points || 0 },
    });
    await prisma.syncLog.update({
      where: { id: log.id },
      data: { status: "SUCCESS", finishedAt: new Date() },
    });
    return log;
  } catch (error) {
    await prisma.syncLog.update({
      where: { id: log.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        errorMessage:
          error instanceof Error ? error.message : "Unknown sync error",
      },
    });
    throw error;
  }
}

import {
  PrismaClient,
  ContributionStatus,
  ContributionType,
} from "@prisma/client";
import crypto from "node:crypto";
const prisma = new PrismaClient();
const token =
  crypto.randomBytes(12).toString("hex") +
  "." +
  crypto.randomBytes(16).toString("hex") +
  "." +
  crypto.randomBytes(16).toString("hex");
async function main() {
  await prisma.contribution.deleteMany();
  await prisma.user.deleteMany();
  await prisma.community.deleteMany();
  await prisma.scoringRule.deleteMany();
  const iit = await prisma.community.create({
    data: {
      name: "IIT Delhi",
      description: "Student open-source community",
      memberCount: 2,
    },
  });
  await prisma.community.create({
    data: { name: "BITS Pilani", memberCount: 1 },
  });
  const mira = await prisma.user.create({
    data: {
      githubId: "1001",
      username: "mira-dev",
      displayName: "Mira Shah",
      avatarUrl: "https://i.pravatar.cc/160?img=47",
      accessToken: token,
      communityId: iit.id,
      score: 2840,
      isAdmin: true,
    },
  });
  const repo = await prisma.repository.upsert({
    where: { fullName: "vercel/next.js" },
    update: {},
    create: {
      fullName: "vercel/next.js",
      url: "https://github.com/vercel/next.js",
      ownerLogin: "vercel",
    },
  });
  await prisma.contribution.create({
    data: {
      githubNodeId: "seed-pr-1",
      userId: mira.id,
      repositoryId: repo.id,
      type: ContributionType.PULL_REQUEST,
      status: ContributionStatus.MERGED,
      title: "Improve streaming response handling",
      url: "https://github.com/vercel/next.js/pull/1",
      points: 10,
      createdAt: new Date(),
    },
  });
  for (const [contributionType, status, points] of [
    [ContributionType.PULL_REQUEST, ContributionStatus.MERGED, 10],
    [ContributionType.PULL_REQUEST, ContributionStatus.OPEN, 2],
    [ContributionType.PULL_REQUEST, ContributionStatus.CLOSED, 0],
    [ContributionType.ISSUE, ContributionStatus.CLOSED, 3],
    [ContributionType.REVIEW, ContributionStatus.MERGED, 2],
  ] as const)
    await prisma.scoringRule.create({
      data: { contributionType, status, points },
    });
}
main().finally(() => prisma.$disconnect());

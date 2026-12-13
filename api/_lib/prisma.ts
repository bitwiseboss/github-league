import { PrismaClient, ContributionStatus, ContributionType } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  __prisma?: PrismaClient;
  __seedPromise?: Promise<void>;
};

export const prisma =
  globalForPrisma.__prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__prisma = prisma;
}

const DEFAULT_RULES: Array<[ContributionType, ContributionStatus, number]> = [
  [ContributionType.PULL_REQUEST, ContributionStatus.MERGED, 10],
  [ContributionType.PULL_REQUEST, ContributionStatus.OPEN, 2],
  [ContributionType.PULL_REQUEST, ContributionStatus.CLOSED, 0],
  [ContributionType.ISSUE, ContributionStatus.CLOSED, 3],
  [ContributionType.ISSUE, ContributionStatus.OPEN, 1],
  [ContributionType.ISSUE, ContributionStatus.MERGED, 3],
  [ContributionType.REVIEW, ContributionStatus.MERGED, 2],
  [ContributionType.REVIEW, ContributionStatus.OPEN, 2],
  [ContributionType.REVIEW, ContributionStatus.CLOSED, 1],
];

const DEFAULT_COMMUNITIES = [
  { name: "JECRC University", description: "Student open-source community in Jaipur" },
  { name: "IIT Delhi", description: "Campus open-source builders" },
  { name: "BITS Pilani", description: "Pilani student engineering collective" },
  { name: "IIIT Hyderabad", description: "Systems & open-source contributors" },
  { name: "Open Source Global", description: "Independent builders worldwide" },
];

export async function ensureSeeded() {
  if (!globalForPrisma.__seedPromise) {
    globalForPrisma.__seedPromise = (async () => {
      const ruleCount = await prisma.scoringRule.count();
      if (ruleCount === 0) {
        await prisma.scoringRule.createMany({
          data: DEFAULT_RULES.map(([contributionType, status, points]) => ({
            contributionType,
            status,
            points,
          })),
          skipDuplicates: true,
        });
      }
      const communityCount = await prisma.community.count();
      if (communityCount === 0) {
        await prisma.community.createMany({
          data: DEFAULT_COMMUNITIES,
          skipDuplicates: true,
        });
      }
    })().catch((err) => {
      globalForPrisma.__seedPromise = undefined;
      throw err;
    });
  }
  return globalForPrisma.__seedPromise;
}

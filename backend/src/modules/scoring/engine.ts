import type {
  ContributionStatus,
  ContributionType,
  ScoringRule,
} from "@prisma/client";
export const scoreContribution = (
  rules: Pick<ScoringRule, "contributionType" | "status" | "points">[],
  type: ContributionType,
  status: ContributionStatus,
) =>
  rules.find((r) => r.contributionType === type && r.status === status)
    ?.points ?? 0;

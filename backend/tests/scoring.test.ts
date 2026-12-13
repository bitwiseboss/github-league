import { describe, expect, it } from 'vitest'
import { ContributionStatus as S, ContributionType as T } from '@prisma/client'
import { scoreContribution } from '../src/modules/scoring/engine.js'
const rules=[{contributionType:T.PULL_REQUEST,status:S.MERGED,points:10},{contributionType:T.PULL_REQUEST,status:S.OPEN,points:2},{contributionType:T.PULL_REQUEST,status:S.CLOSED,points:0},{contributionType:T.ISSUE,status:S.CLOSED,points:3},{contributionType:T.REVIEW,status:S.MERGED,points:2}]
describe('scoring engine',()=>{it.each([[T.PULL_REQUEST,S.MERGED,10],[T.PULL_REQUEST,S.OPEN,2],[T.PULL_REQUEST,S.CLOSED,0],[T.ISSUE,S.CLOSED,3],[T.REVIEW,S.MERGED,2]])('%s %s scores %d', (type,status,points)=>expect(scoreContribution(rules,type,status)).toBe(points));it('returns zero when no rule applies',()=>expect(scoreContribution(rules,T.ISSUE,S.OPEN)).toBe(0))})

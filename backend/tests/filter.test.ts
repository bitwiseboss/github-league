import { describe, expect, it } from 'vitest'
import { excludeSelfOwned } from '../src/modules/contributions/filter.js'
describe('self-owned repository filter',()=>it('keeps only contributions to external repositories',()=>expect(excludeSelfOwned([{nodeId:'1',authorLogin:'mira',repository:{ownerLogin:'mira'}},{nodeId:'2',authorLogin:'mira',repository:{ownerLogin:'vercel'}}]).map(x=>x.nodeId)).toEqual(['2'])))

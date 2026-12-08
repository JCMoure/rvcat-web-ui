import { describe, it, expect } from 'vitest'
import { validateCacheConfig, memoryPortCounts } from './common'

const ok = { nBlocks: 16, blkSize: 64, mPenalty: 12, mIssueTime: 1, nFillBuffers: 16, nWriteBuffers: 16, rThru: 2, nStoreBuffers: 114 }
const vload = [{ type: 'VMEM', oper: 'LOAD', size: 'long', lanes: 4 }]   // 32-byte accesses

describe('cache configuration', () => {
  it('accepts a correct configuration', () => {
    expect(validateCacheConfig(ok)).toEqual({})
  })
  it('checks the limits and integers', () => {
    expect(Object.keys(validateCacheConfig({ ...ok, nBlocks: 33, nFillBuffers: 0, rThru: 1.5 })).sort())
      .toEqual(['nBlocks', 'nFillBuffers', 'rThru'])
  })
  it('limits the prefetch distance to 0 - 16 blocks (0 when a configuration has none)', () => {
    expect(validateCacheConfig({ ...ok, prefetchDistance: 2 })).toEqual({})
    expect(validateCacheConfig({ ...ok, prefetchDistance: 17 }).prefetchDistance.args.max).toBe(16)
  })
  it('limits the store buffer to 1 - 256 entries', () => {
    expect(validateCacheConfig({ ...ok, nStoreBuffers: 300 }).nStoreBuffers.args.max).toBe(256)
    expect(validateCacheConfig({ ...ok, nStoreBuffers: 0 }).nStoreBuffers).toBeTruthy()
  })
  it('does not allow more fill or write buffers than cache lines', () => {
    expect(validateCacheConfig({ ...ok, nBlocks: 4, nFillBuffers: 8, nWriteBuffers: 2 }).nFillBuffers.args.n).toBe(4)
    expect(validateCacheConfig({ ...ok, nBlocks: 4, nFillBuffers: 4, nWriteBuffers: 5 }).nWriteBuffers).toBeTruthy()
    expect(validateCacheConfig({ ...ok, nBlocks: 4, nFillBuffers: 4, nWriteBuffers: 4 })).toEqual({})
  })
  it('requires a penalty not below the issue time', () => {
    expect(validateCacheConfig({ ...ok, mPenalty: 4, mIssueTime: 8 }).mPenalty.args.n).toBe(8)
  })
  it('marks the issue time when it is raised above the penalty', () => {
    const e = validateCacheConfig({ ...ok, mPenalty: 12, mIssueTime: 20 }, [], 'mIssueTime')
    expect(e.mIssueTime.args.n).toBe(12)
    expect(e.mPenalty).toBeUndefined()
  })
  it('requires a block that holds the largest memory access', () => {
    expect(validateCacheConfig({ ...ok, blkSize: 16 }, vload).blkSize.args.sizes).toBe('32, 64, 128')
    expect(validateCacheConfig({ ...ok, blkSize: 32 }, vload)).toEqual({})
  })
  it('ignores the other parameters without a cache', () => {
    expect(validateCacheConfig({ ...ok, nBlocks: 0, mPenalty: 0, blkSize: 3 })).toEqual({})
  })
})

describe('memory ports', () => {
  it('counts the ports that execute LOADs and STOREs (a whole type executes both)', () => {
    expect(memoryPortCounts({ 0: ['INT'], 1: ['MEM.LOAD', 'VMEM.LOAD'], 2: ['MEM'], 3: ['VMEM.STORE'] }))
      .toEqual({ loads: 2, stores: 2 })
    expect(memoryPortCounts({})).toEqual({ loads: 0, stores: 0 })
  })
})

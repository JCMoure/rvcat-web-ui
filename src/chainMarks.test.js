import { describe, expect, it } from 'vitest'
import { chainMarks } from './chainMarks'

const I = (destin, s1 = '', s2 = '', s3 = '') => ({ destin, source1: s1, source2: s2, source3: s3 })
// BSEARCH: 0 h = n >> 1, 1 t = A[b+h], 2 lt = t < key, 3 b_new = b+h, 4 b = lt ? b_new : b
const LIST = [I('h', 'n'), I('t', 'b', 'A', 'h'), I('lt', 't', 'key'), I('b_new', 'b', 'h'), I('b', 'lt', 'b_new', 'b')]

describe('the marks of a cyclic chain', () => {
  it('gives the input and the output of each instruction of the chain', () => {
    expect(chainMarks(LIST, [1, 2, 4])).toEqual({
      1: { in: ['b'], out: 't' },
      2: { in: ['t'], out: 'lt' },
      4: { in: ['lt'], out: 'b' },
    })
  })
  it('gives nothing without a chain', () => {
    expect(chainMarks(LIST, [])).toEqual({})
    expect(chainMarks(null, [1])).toEqual({})
  })
})

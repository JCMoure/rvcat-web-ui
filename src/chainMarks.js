// The marks of a cyclic chain of data dependences in the Program panel: for each instruction of the
// chain (indices, in the order of the cycle), its input in the chain (the variable written by the
// previous instruction of the cycle, if it reads it) and its output (the variable it writes).
// Used for the chain selected in the Static Analysis panel and for the "chain" of a card.
export function chainMarks(list, indices) {
  const marks = {}
  const n = indices?.length ?? 0
  if (!Array.isArray(list) || !n) return marks
  indices.forEach((i, k) => {
    const inst = list[i]
    if (!inst) return
    const prev = list[indices[(k - 1 + n) % n]]
    const reads = [inst.source1, inst.source2, inst.source3].filter(Boolean)
    const input = prev?.destin && reads.includes(prev.destin) ? [prev.destin] : []
    marks[i] = { in: input, out: inst.destin || null }
  })
  return marks
}

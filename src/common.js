
import { t } from '@/i18n'
import { sourceFieldErrors } from '@/programSource'

export const RVCAT_VERSION = '1.19';

export const instructionTypes = ['INT', 'VINT', 'MEM', 'VMEM', 'FLOAT', 'VFLOAT','BRANCH'];
export const MAX_LOGICAL_ELEMENT_COUNT = 5000;
export const CACHE_BLOCK_SIZES = [8, 16, 32, 64, 128];
const MEMORY_DATA_SIZES = { byte: 1, word: 4, long: 8 };

export function createMemoryAddressColorMap(addresses = []) {
  const uniqueAddresses = [...new Set(addresses.filter(Number.isSafeInteger))]
    .sort((a, b) => a - b)

  // (the golden angle between neighbouring blocks, and three levels of lightness: two blocks next
  // to each other, in the addresses or in a row of the timeline, have clearly different colours)
  return new Map(uniqueAddresses.map((address, index) => [address, memoryColor(index)]))
}

const memoryHue = (index) => Math.round(index * 137.508) % 360
const memoryColor = (index) =>
  `hsl(${memoryHue(index)}, ${[78, 62, 70][index % 3]}%, ${[80, 70, 88][index % 3]}%)`
const MIN_HUE_DISTANCE = 60

// The colours of the blocks in the order in which they appear (sequence: the blocks of the requests
// to MM, by time): each new block gets the next colour of the golden-angle series whose hue is far
// (at least MIN_HUE_DISTANCE degrees) from the colours of the requests just before and just after it,
// so that two consecutive requests always have clearly different colours. The other addresses (in
// the cache or the buffers, never requested) get the next colours.
export function createSequenceColorMap(sequence = [], others = []) {
  const indexOf = new Map()
  let next = 0
  const far = (k, neighbour) => {
    if (!indexOf.has(neighbour)) return true
    const d = Math.abs(memoryHue(k) - memoryHue(indexOf.get(neighbour))) % 360
    return Math.min(d, 360 - d) >= MIN_HUE_DISTANCE
  }
  const items = sequence.filter(Number.isSafeInteger)
  items.forEach((address, i) => {
    if (indexOf.has(address)) return
    let k = next
    // (a few tries: the series goes round the circle in steps of 137.5 degrees)
    for (let tries = 0; tries < 8 && !(far(k, items[i - 1]) && far(k, items[i + 1])); tries++) k++
    indexOf.set(address, k)
    next = Math.max(next, k) + 1
  })
  for (const address of [...new Set(others.filter(Number.isSafeInteger))].sort((a, b) => a - b))
    if (!indexOf.has(address)) indexOf.set(address, next++)
  return new Map([...indexOf].map(([address, k]) => [address, memoryColor(k)]))
}

export function getLargestMemoryAccessSize(instructionList = []) {
  return instructionList.reduce((largest, instruction) => {
    if (instruction?.type !== 'MEM' && instruction?.type !== 'VMEM') return largest

    const dataSize = MEMORY_DATA_SIZES[instruction.size]
    if (!dataSize) return largest

    const lanes = instruction.type === 'VMEM'
      ? (Number.isSafeInteger(instruction.lanes) && instruction.lanes > 0
          ? instruction.lanes
          : 1)
      : 1
    return Math.max(largest, dataSize * lanes)
  }, 0)
}

export function getAllowedCacheBlockSizes(instructionList = []) {
  const largestAccessSize = getLargestMemoryAccessSize(instructionList)
  return CACHE_BLOCK_SIZES.filter(size => size >= largestAccessSize)
}

// Parameters of the cache (the window of the Processor panel), with their limits
export const CACHE_FIELDS = [
  { key: 'nBlocks',       label: 'Cache lines',               min: 0, max: 32 },
  { key: 'blkSize',       label: 'Memory block size (bytes)' },
  { key: 'mPenalty',      label: 'Miss penalty (cycles)',     min: 1, max: 99 },
  { key: 'mIssueTime',    label: 'Memory issue time (cycles)', min: 1, max: 99 },
  { key: 'nFillBuffers',  label: 'Fill buffers',              min: 1, max: 32 },
  { key: 'nWriteBuffers', label: 'Write buffers',             min: 1, max: 32 },
  { key: 'nStoreBuffers', label: 'Store buffer (entries)',    min: 1, max: 256 },
  { key: 'rThru',         label: 'Return throughput (per cycle)', min: 1, max: 32 },
  { key: 'prefetchDistance', label: 'Prefetch distance (blocks)', min: 0, max: 16, default: 0 },
]

// Errors of a cache configuration, by field ({} when it is correct). With 0 blocks there is no
// cache and the other parameters are not used. Messages are in English (translated by the caller).
// The miss penalty cannot be less than the memory issue time: the error goes to the field changed
// last (edited: 'mIssueTime' or 'mPenalty').
export function validateCacheConfig(cfg, instructionList = [], edited = 'mPenalty') {
  const errors = {}
  const int = (v) => Number.isInteger(Number(v)) && String(v).trim() !== '' ? Number(v) : null
  for (const f of CACHE_FIELDS) {
    if (f.key === 'blkSize') continue
    if (f.key !== 'nBlocks' && int(cfg.nBlocks) === 0) continue
    const v = int(cfg[f.key] ?? f.default)
    if (v === null) errors[f.key] = { text: 'Write an integer number' }
    else if (v < f.min || v > f.max) errors[f.key] = { text: 'From {min} to {max}', args: { min: f.min, max: f.max } }
  }
  if (int(cfg.nBlocks) > 0) {
    const allowed = getAllowedCacheBlockSizes(instructionList)
    const size = int(cfg.blkSize)
    if (!allowed.length)
      errors.blkSize = { text: "No block size can hold this program's largest {size}-byte memory access", args: { size: getLargestMemoryAccessSize(instructionList) } }
    else if (!allowed.includes(size))
      errors.blkSize = { text: 'One of {sizes} bytes (at least the largest memory access of the program)', args: { sizes: allowed.join(', ') } }
    // a miss takes a line of the cache and a fill buffer (and a dirty victim, a write buffer): more
    // buffers than lines could never be used
    for (const key of ['nFillBuffers', 'nWriteBuffers'])
      if (!errors[key] && !errors.nBlocks && int(cfg[key]) > int(cfg.nBlocks))
        errors[key] = { text: 'It cannot be greater than the number of cache lines ({n})', args: { n: int(cfg.nBlocks) } }
    if (!errors.mPenalty && !errors.mIssueTime && int(cfg.mPenalty) < int(cfg.mIssueTime)) {
      if (edited === 'mIssueTime')
        errors.mIssueTime = { text: 'It cannot be greater than the miss penalty ({n})', args: { n: int(cfg.mPenalty) } }
      else
        errors.mPenalty = { text: 'It cannot be less than the memory issue time ({n})', args: { n: int(cfg.mIssueTime) } }
    }
  }
  return errors
}

// CVT converts to the type and size of the instruction (the destination): INT.CVT float -> int,
// FLOAT.CVT int -> float or single <-> double
export const typeOperations = {
    'INT':    ['ARITH', 'LOGIC', 'SHIFT', 'CVT'],
    'VINT':   ['ARITH', 'LOGIC', 'SHIFT', 'CVT', 'SHUFFLE', 'PERMUTE'],
    'MEM':    ['STORE', 'LOAD'],
    'VMEM':   ['STORE', 'LOAD'],
    'FLOAT':  ['ADD', 'MUL', 'FMA', 'DIV', 'SQRT', 'CVT', 'CMP'],
    'VFLOAT': ['ADD', 'MUL', 'FMA', 'DIV', 'SQRT', 'CVT', 'SHUFFLE', 'PERMUTE', 'CMP'],
    'BRANCH': []
  };

// Operations of the instructions of a program: those of the processor, and PREFETCH (MEM), a software
// prefetch, executed in the ports of MEM.LOAD and with its latency (it is not an operation of a port)
export const instructionOperations = { ...typeOperations, MEM: [...typeOperations.MEM, 'PREFETCH'] }

// Access pattern of a memory instruction (field "access"): "" the element advances a stride per
// iteration; "search" a binary search over the array (the element probed depends on the key of each
// call); a PREFETCH with access "search" requests the probe "ahead" iterations later, along "path"
export const SEARCH_MAX_AHEAD = 4

// SHUFFLE (VINT, VFLOAT) combines the lanes of one or two vector registers within each 128-bit
// block; PERMUTE moves them across 128-bit blocks (x86 AVX).
// Processors written before CVT or SHUFFLE existed get default values:
//   CVT:     3 cycles in the ports of FLOAT.ADD (VFLOAT.ADD for vector conversions)
//   SHUFFLE: 1 cycle in the ports of VINT.LOGIC (the vector integer ALU; float and integer shuffles
//            use the same ports, as in Intel processors)
//   PERMUTE: 3 cycles in the same ports as SHUFFLE
export const DEFAULT_CVT_LATENCY = 3
export const DEFAULT_SHUFFLE_LATENCY = 1
export const DEFAULT_PERMUTE_LATENCY = 3
const FALLBACK = {
  CVT:     { latency: DEFAULT_CVT_LATENCY, op: { INT: 'FLOAT.ADD', FLOAT: 'FLOAT.ADD', VINT: 'VFLOAT.ADD', VFLOAT: 'VFLOAT.ADD' } },
  SHUFFLE: { latency: DEFAULT_SHUFFLE_LATENCY, op: { VINT: 'VINT.LOGIC', VFLOAT: 'VINT.LOGIC' } },
  PERMUTE: { latency: DEFAULT_PERMUTE_LATENCY, op: { VINT: 'VINT.LOGIC', VFLOAT: 'VINT.LOGIC' } },
  // comparison of FLOAT data (result: an INT condition): ports and latency of the FP addition
  CMP:     { latency: null, op: { FLOAT: 'FLOAT.ADD', VFLOAT: 'VFLOAT.ADD' } },
  // software prefetch: ports and latency of the LOAD
  PREFETCH: { latency: null, op: { MEM: 'MEM.LOAD' } },
}

// Latencies of each size were saved by older versions of the processor editor as "TYPE-OPER-size";
// the simulator reads "TYPE.OPER.size". Converts the old keys (in place) and returns the object.
export function normalizeLatencyKeys(latencies) {
  if (!latencies || typeof latencies !== 'object') return latencies
  for (const key of Object.keys(latencies)) {
    const m = /^([A-Z]+)-([A-Z]+)-([a-z]+)$/.exec(key)
    if (!m) continue
    const dotted = `${m[1]}.${m[2]}.${m[3]}`
    if (!(dotted in latencies)) latencies[dotted] = latencies[key]
    delete latencies[key]
  }
  return latencies
}

// ---- Execution ports of a processor ({ "0": ["INT", "FLOAT.ADD", ...], ... }) ----
export const MAX_PORTS = 10

// operations of a port entry: a whole type ("INT") stands for all its operations
const expandPortEntry = (entry) => (entry.includes('.') || !(typeOperations[entry] ?? []).length)
  ? [entry] : typeOperations[entry].map(op => `${entry}.${op}`)

// all the operations of the instruction types ("INT.ARITH", ..., "BRANCH")
export const allOperationNames = () => instructionTypes.flatMap(type =>
  (typeOperations[type] ?? []).length ? typeOperations[type].map(op => `${type}.${op}`) : [type])

// Operations that no port executes. CVT, SHUFFLE, PERMUTE and CMP without a port of their own use
// the ports of another operation (FALLBACK), so they only count when that one has no port either.
export function unassignedOperations(ports = {}) {
  const executed = new Set(Object.values(ports).flatMap(list => (list ?? []).flatMap(expandPortEntry)))
  return allOperationNames().filter(op => {
    if (executed.has(op)) return false
    const [type, oper] = op.split('.')
    const fallbackOp = oper ? FALLBACK[oper]?.op[type] : null
    return !(fallbackOp && executed.has(fallbackOp))
  })
}

// Ports that execute memory instructions: LOADs (scalar or vector) and STOREs. As many LOADs can
// access the cache per cycle, and as many STOREs enter the store buffer per cycle (and are written
// into the cache per cycle when they go to the same block)
export function memoryPortCounts(ports = {}) {
  const ops = Object.values(ports).map(list => new Set((list ?? []).flatMap(expandPortEntry)))
  return {
    loads:  ops.filter(set => set.has('MEM.LOAD') || set.has('VMEM.LOAD')).length,
    stores: ops.filter(set => set.has('MEM.STORE') || set.has('VMEM.STORE')).length,
  }
}

// Ports after removing port `id`: the remaining ports are renumbered P0, P1, ... and the
// operations that only the removed port executed are assigned to P0.
export function removePortFrom(ports, id) {
  const removed  = (ports[id] ?? []).flatMap(expandPortEntry)
  const remaining = Object.keys(ports).filter(p => p !== String(id))
    .sort((a, b) => Number(a) - Number(b)).map(p => [...(ports[p] ?? [])])
  if (!remaining.length) return { ports: { ...ports }, moved: [] }
  const executed = new Set(remaining.flatMap(list => list.flatMap(expandPortEntry)))
  const moved = removed.filter(op => !executed.has(op))
  remaining[0].push(...moved)
  return { ports: Object.fromEntries(remaining.map((list, i) => [String(i), list])), moved }
}

const validLatency = (value) => (Number.isFinite(value) && value >= 1 ? value : undefined)

// Latency and port mask of an instruction in a processor (latencies, opToMask from its ports)
export function instructionTiming(instr, latencies = {}, opToMask = {}) {
  const keyOp = `${instr.type}.${instr.oper}`
  const fallback = FALLBACK[instr.oper]
  const fallbackOp = fallback?.op[instr.type] ?? null
  const latency =
    validLatency(latencies[`${keyOp}.${instr.size}`]) ??
    validLatency(latencies[`${instr.type}-${instr.oper}-${instr.size}`]) ??
    validLatency(latencies[keyOp]) ??
    (fallbackOp ? (fallback.latency ?? validLatency(latencies[fallbackOp]) ?? 1) : undefined) ??
    validLatency(latencies[instr.type]) ??
    1
  const ports = opToMask[keyOp] ?? (fallbackOp ? opToMask[fallbackOp] : undefined) ?? opToMask[instr.type] ?? 0
  return { latency, ports }
}

export const typeSizes = {
    'INT':    ['byte', 'word', 'long'],
    'VINT':   ['byte', 'word', 'long'],
    'MEM':    ['byte', 'word', 'long'],
    'VMEM':   ['byte', 'word', 'long'],
    'FLOAT':  ['single', 'double'],
    'VFLOAT': ['single', 'double'],
    'BRANCH': []
  };

export function normalizeProgramDefaults(program) {
  if (!program || typeof program !== 'object' || Array.isArray(program) ||
      !Array.isArray(program.instruction_list)) {
    return program
  }

  return {
    ...program,
    instruction_list: program.instruction_list.map(instruction => {
      if (!instruction || typeof instruction !== 'object' || Array.isArray(instruction)) {
        return instruction
      }

      const normalized = { ...instruction }
      const isMemory = instruction.type === 'MEM' || instruction.type === 'VMEM'
      if ((isMemory || instruction.type === 'BRANCH') &&
          (normalized.stride === undefined || normalized.stride === null)) {
        normalized.stride = 1
      }
      if (isMemory && (normalized.lanes === undefined || normalized.lanes === null)) {
        normalized.lanes = 1
      }
      return normalized
    })
  }
}

export function validateProgram(program, options = {}) {
  const errors = []
  const addError = (message) => errors.push(message)

  if (!program || typeof program !== 'object' || Array.isArray(program)) {
    return [t('Program must be a JSON object.')]
  }

  if (typeof program.name !== 'string' || !program.name.trim()) {
    addError(t('Program name must be a non-empty string.'))
  }

  if (program.N !== undefined &&
      (!Number.isSafeInteger(program.N) || program.N <= 0 || program.N > MAX_LOGICAL_ELEMENT_COUNT)) {
    addError(t('Program N (algorithmic operations) must be an integer between 1 and {1}.', { 1: MAX_LOGICAL_ELEMENT_COUNT }))
  }

  if (program.description !== undefined && typeof program.description !== 'string') {
    addError(t('Program description (source code of the loop) must be a string.'))
  }
  sourceFieldErrors(program, t).forEach(addError)

  if (program.vlen !== undefined && ![8, 16, 32, 64].includes(program.vlen)) {
    addError(t('Program vlen (vector register width) must be 8, 16, 32 or 64 bytes.'))
  }

  if (program.declarations !== undefined) {
    if (!Array.isArray(program.declarations)) {
      addError(t('Program declarations must be a list.'))
    } else {
      program.declarations.forEach((d, k) => {
        const where = t('Declaration {1}: ', { 1: k + 1 })
        if (!d || typeof d !== 'object' || typeof d.name !== 'string' || !d.name.trim()) {
          addError(where + t('must have a variable name.'))
          return
        }
        if (d.type !== undefined && !['INT', 'FLOAT'].includes(d.type))
          addError(where + t('type of {1} must be INT or FLOAT.', { 1: d.name }))
        const sizes = d.type === 'FLOAT' ? ['single', 'double'] : d.type === 'INT' ? ['byte', 'word', 'long']
                                         : ['byte', 'word', 'long', 'single', 'double']
        if (d.size !== undefined && !sizes.includes(d.size))
          addError(where + t('size of {1} must be one of: {2}.', { 1: d.name, 2: sizes.join(', ') }))
        if (d.lanes !== undefined && !(Number.isSafeInteger(d.lanes) && d.lanes >= 1))
          addError(where + t('lanes of {1} must be a positive integer.', { 1: d.name }))
      })
    }
  }

  if (!Array.isArray(program.instruction_list) || program.instruction_list.length === 0) {
    addError(t('Program must contain a non-empty instruction_list.'))
    return errors
  }

  const textFields = ['text', 'destin', 'source1', 'source2', 'source3', 'constant']
  const branches = []

  program.instruction_list.forEach((instruction, index) => {
    const prefix = t('Instruction {1}: ', { 1: index + 1 })
    const addInstructionError = (message) => addError(prefix + message)

    if (!instruction || typeof instruction !== 'object' || Array.isArray(instruction)) {
      addInstructionError(t('must be an object.'))
      return
    }

    if (typeof instruction.text !== 'string' || !instruction.text.trim()) {
      addInstructionError(t('text must be a non-empty string.'))
    }

    for (const field of textFields.slice(1)) {
      if (instruction[field] !== undefined && typeof instruction[field] !== 'string') {
        addInstructionError(t('{1} must be a string when provided.', { 1: field }))
      }
    }

    if (typeof instruction.type !== 'string' || !instructionTypes.includes(instruction.type)) {
      addInstructionError(t('type must be one of: {1}.', { 1: instructionTypes.join(', ') }))
      return
    }

    const operations = instructionOperations[instruction.type]
    if (instruction.type === 'BRANCH') {
      branches.push(index)
      if (index < program.instruction_list.length - 1) {    // conditional branch "if c skip k"
        const n = program.instruction_list.length
        const k = Number(String(instruction.constant ?? '').trim() || 1)
        if (!Number.isInteger(k) || k < 1 || index + k > n - 2)
          addInstructionError(t('a conditional branch skips k ≥ 1 instructions of the loop body (constant), at most {1}.', { 1: n - 2 - index }))
        for (const field of ['prob', 'mispredict']) {
          const v = instruction[field]
          if (v !== undefined && v !== null && v !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 1))
            addInstructionError(t('{1} of a conditional branch must be a number between 0 and 1.', { 1: field }))
        }
      }
      if (instruction.oper !== undefined && instruction.oper !== '') {
        addInstructionError(t('BRANCH oper must be empty.'))
      }
      if (instruction.size !== undefined && instruction.size !== '') {
        addInstructionError(t('BRANCH size must be empty.'))
      }
    } else {
      if (typeof instruction.oper !== 'string' || !operations.includes(instruction.oper)) {
        addInstructionError(t('oper must be one of: {1}.', { 1: operations.join(', ') }))
      }

      const sizes = typeSizes[instruction.type]
      if (typeof instruction.size !== 'string' || !sizes.includes(instruction.size)) {
        addInstructionError(t('size must be one of: {1}.', { 1: sizes.join(', ') }))
      }
    }

    const stride = instruction.stride === undefined ? 1 : instruction.stride
    if (!Number.isSafeInteger(stride)) {
      addInstructionError(t('stride must be a safe integer.'))
    } else if (instruction.type === 'BRANCH' &&
               (stride <= 0 || stride > MAX_LOGICAL_ELEMENT_COUNT)) {
      addInstructionError(
        t('BRANCH stride must be between 1 and {1}.', { 1: MAX_LOGICAL_ELEMENT_COUNT })
      )
    }

    const lanes = instruction.lanes === undefined ? 1 : instruction.lanes
    if (!Number.isSafeInteger(lanes) || lanes <= 0) {
      addInstructionError(t('lanes must be a positive safe integer.'))
    }

    if (instruction.mask !== undefined && instruction.mask !== '' &&
        (typeof instruction.mask !== 'string' || instruction.type !== 'VMEM' || instruction.oper !== 'STORE')) {
      addInstructionError(t('only a vector store (VMEM.STORE) can have a mask.'))
    }

    if (instruction.type === 'MEM' || instruction.type === 'VMEM') {
      if (typeof instruction.source2 !== 'string' || !instruction.source2.trim()) {
        addInstructionError(t('memory instructions must name an array in source2.'))
      }
      if (instruction.constant !== undefined &&
          instruction.constant !== '' &&
          (typeof instruction.constant !== 'string' ||
           !/^[+-]?\d+$/.test(instruction.constant.trim()) ||
           !Number.isSafeInteger(Number(instruction.constant.trim())))) {
        addInstructionError(t('memory constant must be a safe integer offset.'))
      }
    }

    const access = instruction.access ?? ''
    if (access !== '' && access !== 'search') {
      addInstructionError(t('access must be empty or "search".'))
    } else if (access === 'search' && instruction.type !== 'MEM') {
      addInstructionError(t('only a scalar memory instruction (MEM) can have the access "search".'))
    } else if (access === 'search' && instruction.oper === 'PREFETCH') {
      const ahead = instruction.ahead ?? 0, path = instruction.path ?? ''
      if (!Number.isInteger(ahead) || ahead < 1 || ahead > SEARCH_MAX_AHEAD)
        addInstructionError(t('ahead of a PREFETCH of a search must be an integer between 1 and {1}.', { 1: SEARCH_MAX_AHEAD }))
      else if (typeof path !== 'string' || !new RegExp(`^[LR]{${ahead}}$`).test(path))
        addInstructionError(t('path of a PREFETCH of a search must have {1} letters L or R.', { 1: ahead }))
    }
    if (instruction.oper === 'PREFETCH' && String(instruction.destin ?? '').trim())
      addInstructionError(t('a PREFETCH has no destination.'))
  })

  // the loop branch is the final instruction; other BRANCH instructions are conditional ("if c skip k")
  const finalIsBranch = program.instruction_list.at(-1)?.type === 'BRANCH'
  if (!branches.length) {
    addError(t('Program must contain a BRANCH instruction.'))
  } else if (!finalIsBranch) {
    addError(t('The BRANCH instruction must be the final instruction.'))
  }

  if (options.logicalElementCount !== undefined) {
    // A program with its own N is checked with it (it becomes the current N when uploaded)
    const logicalElementCount = Number.isSafeInteger(program.N) && program.N > 0
      ? program.N : options.logicalElementCount
    if (!Number.isSafeInteger(logicalElementCount) ||
        logicalElementCount <= 0 ||
        logicalElementCount > MAX_LOGICAL_ELEMENT_COUNT) {
      addError(
        t('Logical element count must be between 1 and {1}.', { 1: MAX_LOGICAL_ELEMENT_COUNT })
      )
    } else if (finalIsBranch) {
      const branch = program.instruction_list.at(-1)
      const loopStride = branch.stride === undefined ? 1 : branch.stride
      if (Number.isSafeInteger(loopStride) && loopStride > 0) {
        const effectiveElementCount = Math.max(
          loopStride,
          logicalElementCount - (logicalElementCount % loopStride)
        )
        const iterations = effectiveElementCount / loopStride
        program.instruction_list.forEach((instruction, index) => {
          if (instruction?.type !== 'MEM' && instruction?.type !== 'VMEM') return

          const stride = instruction.stride === undefined ? 1 : instruction.stride
          const lanes = instruction.lanes === undefined ? 1 : instruction.lanes
          const elementSize = MEMORY_DATA_SIZES[instruction.size]
          const constant = instruction.constant === undefined || instruction.constant === ''
            ? 0
            : Number(instruction.constant)
          if (!Number.isSafeInteger(stride) || !Number.isSafeInteger(lanes) || lanes <= 0 ||
              !elementSize || !Number.isSafeInteger(constant)) {
            return
          }

          const firstElement = stride < 0 ? effectiveElementCount - constant : constant
          const lastElement = firstElement + (iterations - 1) * lanes * stride
          const lastLane = Math.max(firstElement, lastElement) + lanes - 1
          if (!Number.isSafeInteger(firstElement) || !Number.isSafeInteger(lastElement) ||
              !Number.isSafeInteger(lastLane)) {
            addError(
              t('Instruction {1}: memory addresses exceed the supported integer range.', { 1: index + 1 })
            )
            return
          }
          if (Math.min(firstElement, lastElement) < 0) {
            addError(
              t('Instruction {1}: memory access for array "{2}" reaches before its base address at N={3}.',
                { 1: index + 1, 2: instruction.source2, 3: effectiveElementCount })
            )
          }
        })
      }
    }
  }

  return errors
}

function createOperationPortMasks(ports) {
  const opToMask = {}

  if (!ports || typeof ports !== 'object' || Array.isArray(ports)) {
    return opToMask
  }

  Object.entries(ports).forEach(([portIdStr, supportedOps]) => {
    const portId = Number(portIdStr)
    if (!Number.isInteger(portId) || portId < 0 || portId > 31 || !Array.isArray(supportedOps)) {
      return
    }

    const bit = (1 << portId)
    supportedOps.forEach(op => {
      if (!opToMask[op]) opToMask[op] = 0
      opToMask[op] |= bit
    })
  })

  return opToMask
}

export function getUnsupportedInstructions(process) {
  if (!Array.isArray(process?.instruction_list)) {
    return []
  }

  const opToMask = createOperationPortMasks(process.ports)
  return process.instruction_list.flatMap((instruction, index) => {
    const portMask = instructionTiming(instruction, process.latencies ?? {}, opToMask).ports
    return portMask === 0 ? [{ index, instruction }] : []
  })
}

export function getLogicalElementCount(instructionList, loopIterations) {
  let loopStride = 1
  for (const instruction of instructionList) {
    if (instruction.type === 'BRANCH' && instruction.stride !== 1) {
      loopStride = instruction.stride ?? 1
    }
  }
  return loopIterations * loopStride
}

// The execution of every instruction is E (loads and stores too): memoryOperation ('Load from',
// 'Store to', 'Prefetch of' or null, from the type of the instruction) tells a memory access
export function charToProcessingState(ch, port, addr, memoryOperation = null) {
  if (port != null) {
    if (memoryOperation === 'Load from')
      return t('Load addr {1} on P{2}', { 1: addr, 2: port })
    else if (memoryOperation === 'Store to')
      return t('Store addr {1} on P{2}', { 1: addr, 2: port })
    else if (memoryOperation === 'Prefetch of')
      return t('Prefetch addr {1} on P{2}', { 1: addr, 2: port })
    else
      return t('Issued to P{1}', { 1: port })
  }
  switch (ch) {
    case "E": return memoryOperation === 'Load from' ? t('Load running')
                   : memoryOperation === 'Store to' ? t('Store running')
                   : memoryOperation === 'Prefetch of' ? t('Prefetch running') : t('Executing');
    case "R": return t('Retire (write register)');
    case "D": return t('Dispatch');
    case "-": return t('Wait for older instr. to retire');
    case "W": return memoryOperation === "Store to"
      ? t('Write result to cache')
      : memoryOperation === 'Prefetch of' ? t('Prefetch done (its block is requested)')
      : t('Write result to ROB');
    case ".": return t('Wait: data dependency');
    case "*": return t('Wait: port conflict');
    case "^": return t('Wait: issue width full');
    case "#": return t('Wait: dirty writeback');
    case ":": return t('Wait: block fill');
    case "!": return t('Wait: cache/MM slot');
    case "2": return t('Wait: matching fill');
    case "@": return t('Wait for cache return: block data ready');
    case "U": return t('Dirty writeback');
    case "x": return t('Squashed: wrong path of a mispredicted branch');
    default:  return null;
  }
}

export const resourceConfig = {
  processor: {
    storagePrefix: 'processor',
    resourceName:  'processor configuration',
    logPrefix:     '💻'
  },
  program: {
    storagePrefix: 'program',
    resourceName:  'program',
    logPrefix:     '📄'
  },
  tutorial: {
    storagePrefix: 'tutorial',
    resourceName:  'tutorial',
    logPrefix:     '👨‍🎓'
  },
  timeline: {
    storagePrefix: 'timeline',
    resourceName:  'timeline',
    logPrefix:     '📈'
  },
  result: {
    storagePrefix: 'results',
    resourceName:  'results',
    logPrefix:     '🕐'
  }
};

export const TUTORIAL_FLOW_VERSION = 2;

export function createTutorialStepId() {
  const id = globalThis.crypto?.randomUUID?.()
    || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `step-${id}`
}

export function migrateTutorialFlow(tutorial) {
  if (!tutorial || !Array.isArray(tutorial.steps)) {
    throw new TypeError('Tutorial must contain a steps array.')
  }

  const isLegacy = tutorial.flowVersion == null || tutorial.flowVersion === 1
  if (!isLegacy && tutorial.flowVersion !== TUTORIAL_FLOW_VERSION) {
    throw new Error(`Unsupported tutorial flow version: ${tutorial.flowVersion}.`)
  }
  const steps = tutorial.steps.map(step => ({ ...step }))
  const ids = new Set()

  steps.forEach((step, index) => {
    if (typeof step.id !== 'string' || !step.id || ids.has(step.id)) {
      if (!isLegacy) {
        throw new Error(`Tutorial step ${index + 1} has a missing or duplicate id.`)
      }
      let id = `step-${index + 1}`
      let suffix = 1
      while (ids.has(id)) id = `step-${index + 1}-${suffix++}`
      step.id = id
    }
    if (step.id === 'end') {
      throw new Error(`Tutorial step ${index + 1} uses the reserved id "end".`)
    }
    ids.add(step.id)
  })

  if (isLegacy) {
    steps.forEach((step, index) => {
      step.next = index < steps.length - 1 ? [steps[index + 1].id] : []
    })
  } else {
    steps.forEach((step, index) => {
      if (step.next == null) step.next = []
      if (!Array.isArray(step.next) || step.next.length > 2) {
        throw new Error(`Tutorial step ${index + 1} must have at most two successor ids.`)
      }
      // optional button texts (nextLabels) stay aligned with their successors
      const keep = step.next.map(targetId => targetId != null && targetId !== '')
      step.next = step.next.filter((_, i) => keep[i])
      if (Array.isArray(step.nextLabels))
        step.nextLabels = step.nextLabels.filter((_, i) => keep[i]).map(l => (l && typeof l === 'object' ? l : String(l ?? '')))   // a label can be { en, es, ca }
      const seenTargets = new Set()
      step.next.forEach(targetId => {
        if (targetId === 'end') {
          if (seenTargets.has(targetId)) {
            throw new Error(`Tutorial step ${index + 1} has a duplicate end destination.`)
          }
          seenTargets.add(targetId)
          return
        }
        if (typeof targetId !== 'string' || !ids.has(targetId)) {
          throw new Error(`Tutorial step ${index + 1} references an unknown successor.`)
        }
        if (targetId === step.id || seenTargets.has(targetId)) {
          throw new Error(`Tutorial step ${index + 1} has a self-link or duplicate successor.`)
        }
        seenTargets.add(targetId)
      })
    })
  }

  return { ...tutorial, flowVersion: TUTORIAL_FLOW_VERSION, steps }
}

// Repetitions of the loop (calls of the function): at most this number of simulated instructions
// in all, Rep × (N/S × instructions of the loop + instructions of the block after each call). The
// same limit as RVCAT: the time of a simulation grows with the simulated instructions.
export const MAX_REP_INSTRUCTIONS = 200000

// The largest Rep allowed: iterations of one call, instructions of the loop and of the block
export function maxRepetitions(iterations, loopInstructions, blockInstructions = 0) {
  const perCall = Math.max(1, iterations) * Math.max(1, loopInstructions) + Math.max(0, blockInstructions)
  return Math.max(1, Math.floor(MAX_REP_INSTRUCTIONS / perCall))
}

// Fields of the repetitions sent to RVCAT with a program: the calls of the loop, whether they are
// independent (they can overlap), the elements that each array advances in each call, and the
// block of instructions after each call (with their latency and ports)
export function repetitionFields(process) {
  return {
    rep:            Math.max(1, Math.round(Number(process?.rep) || 1)),
    repIndependent: process?.repIndependent !== false,
    repStrides:     { ...(process?.repStrides ?? {}) },
    epilogue:       JSON.parse(JSON.stringify(process?.epilogue ?? [])),
  }
}

export function updateProcess(process) {

  const { latencies, ports, instruction_list } = process

  const opToMask = createOperationPortMasks(ports)
  const unsupportedInstructions = []

  // 🔹 Recalcular cada instrucción (también las del bloque tras cada llamada)
  ;[...instruction_list, ...(process.epilogue ?? [])].forEach((instr, index) => {

    // Latency (TYPE.OPER.size, TYPE.OPER, TYPE) and ports (TYPE.OPER, TYPE)
    const timing  = instructionTiming(instr, latencies ?? {}, opToMask)
    instr.latency = timing.latency
    instr.ports   = timing.ports

    if (instr.ports === 0) {
      console.warn(`⚠️ No ports found for instruction ${index} (${instr.type}.${instr.oper}). Check processor configuration.`)
      unsupportedInstructions.push({ index, instruction: instr })
    }
  })

  return unsupportedInstructions
}

/**
 * @param {Object} data +  @param {String} filename + @param {String} resourceType
 */
export async function downloadJSON(data, filename, resourceType) {
  try {
    const jsonString   = JSON.stringify(data, null, 2);
    const config       = resourceConfig[resourceType];
    const fullFilename = `${filename}.json`;

    // File System Access API -> force a Save As...
    if (window.showSaveFilePicker) {
      const handle = await window.showSaveFilePicker({
        suggestedName: fullFilename,
        types: [{
          description: 'JSON files',
          accept: { 'application/json': ['.json'] }
        }],
      });
      const writable = await handle.createWritable();
      await writable.write(jsonString);
      await writable.close();
    } else {
      // Fallback: traditional anchor download
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fullFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    console.log(`${config?.logPrefix}💾✅ Downloaded ${config?.resourceName}: ${filename}`);
    return true;
  } catch (error) {
    if (error?.name !== 'AbortError') {
      console.error(`${resourceConfig[resourceType]?.logPrefix}💾❌ Failed to download:`, error);
    }
    return false;
  }
}

/**
 * uploadJSON  @param {Function} onSuccess (Callback) @param {String} resourceType
 *             @param {Object} validationOptions program validation options
 *             @returns {Promise<Object|null>}
 */
export async function uploadJSON(onSuccess, resourceType, validationOptions = {}) {
  return new Promise((resolve) => {
    const input         = document.createElement('input');
    input.type          = 'file';
    input.accept        = 'application/json';
    input.style.display = 'none';

    input.onchange = async (event) => {
      const file = event.target.files[0];
      if (!file) {
        resolve(null);
        return;
      }

      try {
        const text = await file.text();
        const parsedData = JSON.parse(text);
        const data = resourceType === 'program'
          ? normalizeProgramDefaults(parsedData)
          : parsedData

        if (resourceType === 'program') {
          const validationErrors = validateProgram(data, validationOptions)
          if (validationErrors.length) {
            alert(t('Invalid program:\n{1}', { 1: validationErrors.map(error => `• ${error}`).join('\n') }))
            resolve(null)
            return
          }
        }

        if (!data.name && !data.id) {
          alert(t('The JSON file must contain a \'name\' or \'id\' field.'));
          resolve(null);
          return;
        }

        const config = resourceConfig[resourceType];
        console.log(`${config?.logPrefix}📥✅ Uploaded ${config?.resourceName}:`, data.name || data.id);

        if (onSuccess)
          onSuccess(data, file.name.replace(/\.[^.]+$/, ''));
        resolve(data);
      } catch (error) {
        console.error(`${resourceConfig[resourceType]?.logPrefix}📥❌ Failed to upload&parse JSON:`, error);
        alert(t('Could not load JSON file. Please check the file format.'));
        resolve(null);
      }
    };

    document.body.appendChild(input);
    input.click();
    setTimeout(() => document.body.removeChild(input), 1000);
  });
}

/**
 * saveToLocalStorage @param {String} resourceType + @param {String} id + @param {Object} data + @param {Array} availableList
 *                @returns {Boolean} True si se guardó exitosamente
 */
export function saveToLocalStorage(resourceType, id, data, availableList) {
  try {
    const config = resourceConfig[resourceType];
    if (!config) {
      console.error(`Unknown resource type: ${resourceType}`);
      return false;
    }

    const key        = `${config.storagePrefix}.${id}`;
    const jsonString = JSON.stringify(data, null, 2);
    localStorage.setItem(key, jsonString);

    // Update available list
    if (availableList && !availableList.includes(id)) {
      availableList.push(id);
    }

    console.log(`${config.logPrefix}✅ Saved ${config.resourceName}: ${id}`);
    return true;
  } catch (error) {
    console.error(`${resourceConfig[resourceType]?.logPrefix}❌ Failed to save to localStorage:`, error);
    return false;
  }
}

/**
 * removeFromLocalStorage @param {String} resourceType + @param {String} id + @param {Array} availableList
 *          @returns {Boolean} True si se eliminó exitosamente
 */
export function removeFromLocalStorage(resourceType, id, availableList) {
  try {
    const config = resourceConfig[resourceType];
    if (!config) {
      console.error(`Unknown resource type: ${resourceType}`);
      return false;
    }

    const key = `${config.storagePrefix}.${id}`;
    localStorage.removeItem(key);

    // Remover de la lista de disponibles
    if (availableList) {
      const index = availableList.indexOf(id);
      if (index > -1) {
        availableList.splice(index, 1);
      }
    }

    // Delete related keys
    const relatedKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const storageKey = localStorage.key(i);
      if (storageKey.startsWith(`${key}.`)) {
        relatedKeys.push(storageKey);
      }
    }

    relatedKeys.forEach(relatedKey => {
      localStorage.removeItem(relatedKey);
      console.log(`${config.logPrefix}🗑️ Removed related: ${relatedKey}`);
    });

    console.log(`${config.logPrefix}🧹 Removed ${config.resourceName}: ${id}`);
    return true;
  } catch (error) {
    console.error(`${resourceConfig[resourceType]?.logPrefix}❌ Failed to remove from localStorage:`, error);
    return false;
  }
}

/**
 * loadFromLocalStorage   @param {String} resourceType + @param {String} id
 *       @returns {Object|null}
 */
export function loadFromLocalStorage(resourceType, id) {
  try {
    const config = resourceConfig[resourceType];
    if (!config) {
      console.error(`Unknown resource type: ${resourceType}`);
      return null;
    }

    const key        = `${config.storagePrefix}.${id}`;
    const jsonString = localStorage.getItem(key);

    if (!jsonString) return null;

    const data = JSON.parse(jsonString);
    console.log(`${config.logPrefix}📥 Loaded ${config.resourceName}: ${id}`);
    return data;
  } catch (error) {
    console.error(`${resourceConfig[resourceType]?.logPrefix}❌ Failed to load from localStorage:`, error);
    return null;
  }
}

function getResourceKeys(prefix) {
  const keys = [];

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key.startsWith(prefix)) {
      const id = key.substring(prefix.length);
      keys.push(id);
    }
  }

  return keys;
}

/* ------------------------------------------------------------------
 * Initialize Programs/Processors/Tutorials resources using data from
 *  distribution files if not already in localStorage
 * ------------------------------------------------------------------ */
// Distribution tutorials already offered to this user (key outside the 'tutorial.' prefix)
const DISTRIBUTION_SEEN_KEY = 'tutorialDistributionSeen'

function distributionSeen() {
  try { return new Set(JSON.parse(localStorage.getItem(DISTRIBUTION_SEEN_KEY)) ?? []) }
  catch { return new Set() }
}

function markDistributionSeen(names) {
  const seen = distributionSeen()
  names.forEach(name => seen.add(name))
  localStorage.setItem(DISTRIBUTION_SEEN_KEY, JSON.stringify([...seen]))
}

// Loads the distribution files that are neither stored nor offered before; returns their names
export async function addNewDistributionFiles(storagePrefix, distributionFiles, storedKeys) {
  const seen  = distributionSeen()
  // tutorials stored before this mechanism existed count as already offered
  storedKeys.forEach(name => seen.add(name))
  const added = []
  for (const fileName of distributionFiles) {
    if (seen.has(fileName)) continue
    try {
      const response = await fetch(`./${storagePrefix}/${fileName}.json`)
      if (!response.ok) continue
      const data = JSON.stringify(await response.json())
      localStorage.setItem(`${storagePrefix}.${fileName}`, data)
      localStorage.setItem(`distribution.${storagePrefix}.${fileName}`, data)   // a distribution copy
      added.push(fileName)
    } catch (error) {
      console.warn(`⚠️ Could not load distribution file ${fileName}:`, error)
    }
  }
  markDistributionSeen([...seen, ...added])
  return added
}

// The files of the distribution stored in the browser are updated when the distribution changes
// (e.g. a program with its source code added), unless the user modified them. The last copy of
// the distribution is kept (distribution.<prefix>.<name>) to know it; a copy stored before, with
// no record, is taken as unmodified when it is the same program (same instructions).
async function refreshDistributionFiles(prefix, files, keys) {
  const updated = []
  for (const name of files.filter(n => keys.includes(n))) {
    try {
      const response = await fetch(`./${prefix}/${name}.json`)
      if (!response.ok) continue
      const fresh  = JSON.stringify(await response.json())
      const stored = localStorage.getItem(`${prefix}.${name}`)
      const recKey = `distribution.${prefix}.${name}`
      const record = localStorage.getItem(recKey)
      if (stored === fresh) { if (record !== fresh) localStorage.setItem(recKey, fresh); continue }
      let unmodified = record !== null && stored === record
      if (record === null && prefix === 'program') {
        try {
          unmodified = JSON.stringify(JSON.parse(stored).instruction_list) === JSON.stringify(JSON.parse(fresh).instruction_list)
        } catch { unmodified = false }
      }
      if (!unmodified) continue                     // changed by the user: kept
      localStorage.setItem(`${prefix}.${name}`, fresh)
      localStorage.setItem(recKey, fresh)
      updated.push(name)
    } catch (e) {
      console.warn(`⚠️ Cannot check the distribution file ${prefix}/${name}:`, e)
    }
  }
  return updated
}

// The files that a previous distribution stored in the browser and that the current one does not
// have any more are removed, unless the user modified them (their record of the distribution,
// distribution.<prefix>.<name>, is the same as the stored file). Returns their names.
export function removeDroppedDistributionFiles(prefix, files, keys) {
  const removed = []
  for (const name of keys.filter(n => !files.includes(n))) {
    const recKey = `distribution.${prefix}.${name}`
    const record = localStorage.getItem(recKey)
    if (record === null) continue                   // not from the distribution (or unknown): kept
    if (localStorage.getItem(`${prefix}.${name}`) === record) {
      localStorage.removeItem(`${prefix}.${name}`)
      removed.push(name)
    }
    localStorage.removeItem(recKey)                 // modified copies stay as the user's own files
  }
  return removed
}

export async function initResource (resourceType, optionsObj, currentKey, availableKey) {
  const config = resourceConfig[resourceType];
  if (!config) {
    console.error(`Unknown resource type: ${resourceType}`);
    return
  }
  const storagePrefix = config.storagePrefix;
  const logPrefix     = config.logPrefix;

  console.log(`${logPrefix}🔄 Loading ${resourceType}s ...`);
  try {
    let keys = getResourceKeys(`${storagePrefix}.`);
    let distributionFiles = null;
    let defaultName = null;          // the one selected at first ("defaults" of index.json)
    if (keys.length === 0 || resourceType === 'processor' || resourceType === 'program' ||
        resourceType === 'tutorial') {
      try {
        const response = await fetch('./index.json');
        if (!response.ok) {
          throw new Error(`Failed to load index.json: ${response.status} ${response.statusText}`);
        }
        const data = await response.json();
        distributionFiles = data[storagePrefix];
        defaultName = data.defaults?.[storagePrefix] ?? null;
      } catch (error) {
        if (keys.length === 0) throw error;
        console.warn(`${logPrefix}⚠️ Failed to load index.json; keeping local ${resourceType} order:`, error);
      }
    }

    if (keys.length === 0) {
      if (!Array.isArray(distributionFiles) || distributionFiles.length === 0) {
        console.log(`No ${storagePrefix} found in index.json`);
        keys = []
      } else {
        for (const fileName of distributionFiles) {
          const name     = `./${storagePrefix}/${fileName}.json`;
          const response = await fetch(name)
          const filedata = await response.json()
          console.log(`${logPrefix}📥 loadJSONfile: ${name}`)
          localStorage.setItem(`${storagePrefix}.${fileName}`, JSON.stringify(filedata));
          localStorage.setItem(`distribution.${storagePrefix}.${fileName}`, JSON.stringify(filedata));
        }
        keys = getResourceKeys(`${storagePrefix}.`);
        console.log(`${logPrefix}✅ Loaded ${keys.length} ${resourceType}s from distribution files`);
        if (resourceType === 'tutorial') markDistributionSeen(distributionFiles)
      }
    } else {
      console.log(`${logPrefix}✅ Loaded ${keys.length} ${resourceType}s from localStorage`);
      if (Array.isArray(distributionFiles)) {
        const removed = removeDroppedDistributionFiles(storagePrefix, distributionFiles, keys)
        if (removed.length) {
          keys = getResourceKeys(`${storagePrefix}.`);
          console.log(`${logPrefix}🧹 Removed, no longer in the distribution:`, removed)
        }
        const updated = await refreshDistributionFiles(storagePrefix, distributionFiles, keys)
        if (updated.length) console.log(`${logPrefix}🔄 Updated from the distribution:`, updated)
      }
      if (resourceType === 'tutorial' && Array.isArray(distributionFiles)) {
        // Tutorials added to the distribution later are offered once, even if the user
        // already has tutorials (a tutorial deleted by the user is not added again)
        const added = await addNewDistributionFiles(storagePrefix, distributionFiles, keys)
        if (added.length) {
          keys = getResourceKeys(`${storagePrefix}.`);
          console.log(`${logPrefix}✅ Added new distribution ${resourceType}s:`, added)
        }
      }
    }

    if (Array.isArray(distributionFiles)) {
      const distributionNames = new Set(distributionFiles);
      keys = [
        ...distributionFiles.filter(name => keys.includes(name)),
        ...keys.filter(name => !distributionNames.has(name))
      ];
    } else if (Array.isArray(optionsObj[availableKey])) {
      // (stored results) the order of the list is the one of the user (the order of the keys of
      // the local storage is not); new keys go at the end
      const previous = optionsObj[availableKey].filter(name => keys.includes(name));
      keys = [...previous, ...keys.filter(name => !previous.includes(name))];
    }

    optionsObj[availableKey] = keys;
    if (currentKey && !keys.includes(optionsObj[currentKey])) {
      optionsObj[currentKey] = keys.includes(defaultName) ? defaultName : (keys[0] ?? '');
    }
  } catch (error) {
    console.error(`${logPrefix}❌ Failed to load ${resourceType}s:`, error);
  }
};

/* ------------------------------------------------------------------
 * GraphViz conversion to SVG
 * ------------------------------------------------------------------ */
// One instance of Graphviz for the whole page (each new instance loads its own WebAssembly module and
// memory), and the last graphs drawn: the timeline highlights ports and stages of the processor while
// the pointer moves, and the same graphs come back again and again
let vizInstance = null
const svgCache = new Map()           // dot code -> SVG text (the most recent at the end)
const SVG_CACHE_SIZE = 40
async function renderDot(dotCode) {
  const cached = svgCache.get(dotCode)
  if (cached !== undefined) {
    svgCache.delete(dotCode)
    svgCache.set(dotCode, cached)
    return new DOMParser().parseFromString(cached, 'image/svg+xml').documentElement
  }
  vizInstance ??= new Viz()
  let svg
  try {
    svg = await vizInstance.renderSVGElement(dotCode, { engine: "dot" })
  } catch (error) {
    vizInstance = null                // after an error, an instance of Viz cannot be used again
    throw error
  }
  svgCache.set(dotCode, new XMLSerializer().serializeToString(svg))
  if (svgCache.size > SVG_CACHE_SIZE) svgCache.delete(svgCache.keys().next().value)
  return svg
}

export async function createGraphVizGraph(dotCode) {
  try {
    const svg = await renderDot(dotCode)

    // Make SVG responsive
    let width  = svg.getAttribute("width")
    let height = svg.getAttribute("height")

    if (!svg.getAttribute("viewBox") && width && height) {

      // quitar unidades como "pt"
      width  = parseFloat(width)
      height = parseFloat(height)

      svg.setAttribute("viewBox", `0 0 ${width} ${height}`)
    }

    // dejar que CSS controle el tamaño
    svg.removeAttribute("width")
    svg.removeAttribute("height")
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet")

    return svg;
    } catch(error) {
      console.error("🕸️❌ GraphVizGraph: rendering error.", error);
      throw error;
    }
}

export function fitSvgToContainer(svg, container) {

  const vb        = svg.viewBox.baseVal
  const svgWidth  = vb.width
  const svgHeight = vb.height

  const containerWidth  = container.clientWidth
  const containerHeight = container.clientHeight

  const scale = Math.min(
    containerWidth  / svgWidth,
    containerHeight / svgHeight
  )

  svg.style.transformOrigin = "top left"
  svg.style.transform = `scale(${scale})`

  // ajustar tamaño del wrapper para centrar
  svg.style.width  = svgWidth + "px"
  svg.style.height = svgHeight + "px"
}

// options.collapsed: hide the operation types of the ports (only their headers are shown)
// Usage of the resources of the processor in a simulation (percentages), shown on the diagram of
// the processor: dispatch and retire (IPC / width), each port, the main memory (transfers ×
// issue time / cycles) and the rate of mispredicted conditional branches. null without results.
export function resourceUsage(process, results) {
  if (!process || !results || !(results.total_cycles > 0)) return null
  const pct = (v) => (Number.isFinite(v) ? Math.max(0, v) : null)
  const memory = Number.isFinite(results.MM_usage_percent)
    ? results.MM_usage_percent
    : 100 * ((results.MM_Reads ?? 0) + (results.MM_Writes ?? 0)) * (process.mIssueTime || 1) / results.total_cycles
  const branch = results.branch?.branches > 0 ? 100 * results.branch.mispredictions / results.branch.branches : null
  return {
    dispatch: pct(100 * results.ipc / (process.dispatch || 1)),
    retire:   pct(100 * results.ipc / (process.retire || 1)),
    ports:    Object.fromEntries(Object.keys(process.ports ?? {}).map(p => [p, pct(results.ports?.[p] ?? 0)])),
    memory:   (process.nBlocks || 0) > 0 ? pct(memory) : null,
    branch:   pct(branch),
  }
}

// Color of a usage percentage: grey (idle) → green → ochre → dark red (saturated)
const USAGE_COLORS = [
  "#616161", "#558b2f", "#43a047", "#4caf50", "#43a047", "#388e3c", "#2e7d32", "#2e7d32",
  "#558b2f", "#689f38", "#827717", "#9e9d24", "#a08800", "#b07a00", "#b36a00", "#a35a00",
  "#933f00", "#832600", "#731200", "#630000", "#4a0000", "#4a0000"]
export const usageColor = (pct) => USAGE_COLORS[Math.min(USAGE_COLORS.length - 1, Math.max(0, Math.floor(pct / 5)))]

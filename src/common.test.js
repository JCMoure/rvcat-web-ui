import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTutorialStepId,
  charToProcessingState,
  createMemoryAddressColorMap,
  createSequenceColorMap,
  getAllowedCacheBlockSizes,
  getLargestMemoryAccessSize,
  getUnsupportedInstructions,
  getLogicalElementCount,
  initResource,
  migrateTutorialFlow,
  normalizeProgramDefaults,
  TUTORIAL_FLOW_VERSION,
  validateProgram
} from './common'

describe('default distributed resources', () => {
  beforeEach(() => {
    const values = new Map()
    vi.stubGlobal('localStorage', {
      get length() { return values.size },
      key: index => [...values.keys()][index] ?? null,
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(String(key), String(value)),
      removeItem: key => values.delete(key)
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads processor and program defaults in index order and selects the first', async () => {
    const index = {
      processor: ['B4', 'B2', 'B1'],
      program: ['Base', 'BaseSIMD', 'example']
    }
    vi.stubGlobal('fetch', vi.fn(async path => ({
      ok: true,
      json: async () => path === './index.json'
        ? index
        : { name: path.split('/').pop().replace('.json', '') }
    })))

    const processorOptions = { processorName: '', availableProcessors: [] }
    const programOptions = { currentProgram: '', availablePrograms: [] }
    await initResource('processor', processorOptions, 'processorName', 'availableProcessors')
    await initResource('program', programOptions, 'currentProgram', 'availablePrograms')

    expect(processorOptions.availableProcessors).toEqual(['B4', 'B2', 'B1'])
    expect(processorOptions.processorName).toBe('B4')
    expect(programOptions.availablePrograms).toEqual(['Base', 'BaseSIMD', 'example'])
    expect(programOptions.currentProgram).toBe('Base')
  })

  it('keeps the order of the stored results (not the order of the keys of the storage)', async () => {
    for (const name of ['b', 'c', 'a']) localStorage.setItem(`results.${name}`, '{}')
    const options = { resultName: 'a', availableResults: ['a', 'b', 'c'] }
    await initResource('result', options, 'resultName', 'availableResults')
    expect(options.availableResults).toEqual(['a', 'b', 'c'])
    localStorage.setItem('results.d', '{}')                   // a new result goes at the end
    await initResource('result', options, 'resultName', 'availableResults')
    expect(options.availableResults).toEqual(['a', 'b', 'c', 'd'])
  })

  it('orders installed defaults before user resources while preserving the selection', async () => {
    const index = { processor: ['B4', 'B2', 'B1'] }
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => index
    })))
    localStorage.setItem('processor.B1', '{}')
    localStorage.setItem('processor.Custom', '{}')
    localStorage.setItem('processor.B4', '{}')

    const options = { processorName: 'Custom', availableProcessors: [] }
    await initResource('processor', options, 'processorName', 'availableProcessors')

    expect(options.availableProcessors).toEqual(['B4', 'B1', 'Custom'])
    expect(options.processorName).toBe('Custom')
  })
})

describe('timeline state tooltips', () => {
  it('uses concise English descriptions', () => {
    expect(charToProcessingState('-', null, null)).toBe('Wait for older instr. to retire')
    expect(charToProcessingState('.', null, null)).toBe('Wait: data dependency')
    expect(charToProcessingState('*', null, null)).toBe('Wait: port conflict')
    expect(charToProcessingState('^', null, null)).toBe('Wait: issue width full')
    expect(charToProcessingState('@', null, null)).toBe('Wait for cache return: block data ready')
    expect(charToProcessingState('W', null, null, 'Load from')).toBe('Write result to ROB')
    expect(charToProcessingState('W', null, null, 'Store to')).toBe('Write result to cache')
    expect(charToProcessingState('E', 2, 40, 'Load from')).toBe('Load addr 40 on P2')
    expect(charToProcessingState('E', 1, 8, 'Store to')).toBe('Store addr 8 on P1')
    expect(charToProcessingState('E', 3, null)).toBe('Issued to P3')
    expect(charToProcessingState('E', null, null, 'Load from')).toBe('Load running')
    expect(charToProcessingState('E', null, null)).toBe('Executing')
  })

  it('assigns a stable distinct color to each valid memory address', () => {
    const colors = createMemoryAddressColorMap([16, 0, 8, 16, null])

    expect(colors.get(0)).not.toBe(colors.get(8))
    expect(colors.get(8)).not.toBe(colors.get(16))
    expect(colors.get(0)).toBe(createMemoryAddressColorMap([8, 16, 0]).get(0))
    expect(colors.has(null)).toBe(false)
  })
})

describe('the colours of the requests to MM', () => {
  it('gives consecutive requests clearly different hues', () => {
    const hue = (c) => Number(/hsl\((\d+)/.exec(c)[1])
    const sequence = [64, 0, 192, 64, 128, 0, 320, 256, 64, 448, 384]
    const colors = createSequenceColorMap(sequence, [512, 64])
    for (let i = 1; i < sequence.length; i++) {
      if (sequence[i] === sequence[i - 1]) continue
      const d = Math.abs(hue(colors.get(sequence[i])) - hue(colors.get(sequence[i - 1])))
      expect(Math.min(d, 360 - d)).toBeGreaterThanOrEqual(60)
    }
    expect(colors.has(512)).toBe(true)
    expect(new Set(colors.values()).size).toBe(colors.size)
  })
})

describe('program validation', () => {
  it('calculates the largest scalar and vector memory access in bytes', () => {
    expect(getLargestMemoryAccessSize([
      { type: 'MEM', size: 'long', lanes: 12 },
      { type: 'VMEM', size: 'word', lanes: 6 },
      { type: 'VMEM', size: 'byte', lanes: 32 },
      { type: 'FLOAT', size: 'double', lanes: 100 }
    ])).toBe(32)
  })

  it('only allows cache blocks that fit the largest memory access', () => {
    expect(getAllowedCacheBlockSizes([
      { type: 'MEM', size: 'long' },
      { type: 'VMEM', size: 'word', lanes: 6 }
    ])).toEqual([32, 64, 128])
    expect(getAllowedCacheBlockSizes([
      { type: 'VMEM', size: 'long', lanes: 17 }
    ])).toEqual([])
    expect(getAllowedCacheBlockSizes([])).toEqual([8, 16, 32, 64, 128])
  })

  it('defaults stride and lanes only on memory and branch instructions', () => {
    const program = {
      name: 'Defaults',
      instruction_list: [
        { type: 'MEM' },
        { type: 'VMEM', stride: 0, lanes: 4 },
        { type: 'FLOAT' },
        { type: 'BRANCH' }
      ]
    }

    expect(normalizeProgramDefaults(program).instruction_list).toEqual([
      { type: 'MEM', stride: 1, lanes: 1 },
      { type: 'VMEM', stride: 0, lanes: 4 },
      { type: 'FLOAT' },
      { type: 'BRANCH', stride: 1 }
    ])
    expect(program.instruction_list[0]).toEqual({ type: 'MEM' })
  })

  const validProgram = {
    name: 'SIMD example',
    instruction_list: [
      {
        text: 'tmp = V[i:i+3]',
        type: 'VMEM',
        oper: 'LOAD',
        size: 'word',
        source2: 'V',
        stride: 0,
        lanes: 4,
        constant: '-2'
      },
      {
        text: 'if c go back',
        type: 'BRANCH',
        oper: '',
        size: '',
        source1: 'c',
        stride: 4
      }
    ]
  }

  it('accepts a program with SIMD memory and one final branch', () => {
    expect(validateProgram(validProgram)).toEqual([])
  })

  it('rejects invalid structure, operation fields, and memory parameters', () => {
    const invalidProgram = {
      ...validProgram,
      instruction_list: [
        {
          ...validProgram.instruction_list[0],
          type: 'MEM',
          oper: 'FMA',
          size: 'single',
          source2: ' ',
          stride: 1.5,
          lanes: 0,
          constant: '1.2'
        },
        { ...validProgram.instruction_list[1], stride: 0 },
        { ...validProgram.instruction_list[1], stride: 1 }
      ]
    }

    const errors = validateProgram(invalidProgram)
    expect(errors).toContain('Instruction 1: oper must be one of: STORE, LOAD, PREFETCH.')
    expect(errors).toContain('Instruction 1: size must be one of: byte, word, long.')
    expect(errors).toContain('Instruction 1: memory instructions must name an array in source2.')
    expect(errors).toContain('Instruction 1: stride must be a safe integer.')
    expect(errors).toContain('Instruction 1: lanes must be a positive safe integer.')
    expect(errors).toContain('Instruction 1: memory constant must be a safe integer offset.')
    expect(errors).toContain('Instruction 2: BRANCH stride must be between 1 and 5000.')
    expect(errors).toContain('Instruction 2: a conditional branch skips k ≥ 1 instructions of the loop body (constant), at most 0.')
  })

  it('requires the single branch to be the final instruction', () => {
    const program = {
      ...validProgram,
      instruction_list: [
        validProgram.instruction_list[1],
        validProgram.instruction_list[0]
      ]
    }

    expect(validateProgram(program)).toContain('The BRANCH instruction must be the final instruction.')
  })

  it('rejects loop strides outside the supported logical element range', () => {
    const program = {
      ...validProgram,
      instruction_list: [
        validProgram.instruction_list[0],
        { ...validProgram.instruction_list[1], stride: 5001 }
      ]
    }

    expect(validateProgram(program)).toContain(
      'Instruction 2: BRANCH stride must be between 1 and 5000.'
    )
  })

  it('rejects reverse memory access that passes before the array base', () => {
    const program = {
      ...validProgram,
      instruction_list: [
        { ...validProgram.instruction_list[0], stride: -2, lanes: 1 },
        { ...validProgram.instruction_list[1], stride: 1 }
      ]
    }

    expect(validateProgram(program, { logicalElementCount: 10 })).toContain(
      'Instruction 1: memory access for array "V" reaches before its base address at N=10.'
    )
  })

  it('rejects numeric values outside JavaScript safe integer range', () => {
    const program = {
      ...validProgram,
      instruction_list: [
        {
          ...validProgram.instruction_list[0],
          stride: Number.MAX_SAFE_INTEGER + 1,
          constant: '9007199254740992'
        },
        validProgram.instruction_list[1]
      ]
    }

    const errors = validateProgram(program)
    expect(errors).toContain('Instruction 1: stride must be a safe integer.')
    expect(errors).toContain('Instruction 1: memory constant must be a safe integer offset.')
  })

  it('finds instructions that have no matching processor port', () => {
    const process = {
      ports: { 0: ['VMEM.LOAD', 'BRANCH'] },
      instruction_list: [
        validProgram.instruction_list[0],
        { type: 'FLOAT', oper: 'ADD', size: 'single' },
        validProgram.instruction_list[1]
      ]
    }

    expect(getUnsupportedInstructions(process)).toEqual([
      { index: 1, instruction: process.instruction_list[1] }
    ])
  })
})

describe('logical element count', () => {
  it('uses the loop branch stride to recover the configured element count', () => {
    const scalarProgram = [
      { type: 'MEM', stride: 1, lanes: 1 },
      { type: 'BRANCH', stride: 1 }
    ]
    const simdProgram = [
      { type: 'VMEM', stride: 1, lanes: 4 },
      { type: 'BRANCH', stride: 4 }
    ]

    expect(getLogicalElementCount(scalarProgram, 100)).toBe(100)
    expect(getLogicalElementCount(simdProgram, 25)).toBe(100)
  })

  it('defaults the loop stride to one when there is no non-unit branch stride', () => {
    expect(getLogicalElementCount([{ type: 'BRANCH' }], 100)).toBe(100)
  })
})

describe('tutorial flow migration', () => {
  it('assigns stable ids and linear successors to legacy tutorials', () => {
    const migrated = migrateTutorialFlow({
      steps: [{ title: 'First' }, { title: 'Second' }, { title: 'Last' }]
    })

    expect(migrated.flowVersion).toBe(TUTORIAL_FLOW_VERSION)
    expect(migrated.steps.map(step => step.next)).toEqual([
      [migrated.steps[1].id],
      [migrated.steps[2].id],
      []
    ])
    expect(new Set(migrated.steps.map(step => step.id)).size).toBe(3)
  })

  it('preserves destinations in the current flow format', () => {
    const tutorial = {
      flowVersion: TUTORIAL_FLOW_VERSION,
      steps: [
        { id: 'a', next: ['c'] },
        { id: 'b', next: [] },
        { id: 'c', next: ['a', 'end'] }
      ]
    }

    expect(migrateTutorialFlow(tutorial).steps.map(step => step.next))
      .toEqual([['c'], [], ['a', 'end']])
  })

  it('rejects unknown, self-referencing, or duplicate destinations', () => {
    const makeTutorial = (next) => ({
      flowVersion: TUTORIAL_FLOW_VERSION,
      steps: [{ id: 'a', next }, { id: 'b', next: [] }]
    })

    expect(() => migrateTutorialFlow(makeTutorial(['missing']))).toThrow(/unknown successor/)
    expect(() => migrateTutorialFlow(makeTutorial(['a']))).toThrow(/self-link/)
    expect(() => migrateTutorialFlow(makeTutorial(['b', 'b']))).toThrow(/duplicate successor/)
    expect(() => migrateTutorialFlow(makeTutorial(['end', 'end']))).toThrow(/duplicate end destination/)
  })

  it('rejects unsupported flow versions instead of rewriting their links', () => {
    expect(() => migrateTutorialFlow({
      flowVersion: TUTORIAL_FLOW_VERSION + 1,
      steps: []
    })).toThrow(/Unsupported tutorial flow version/)
  })

  it('creates distinct step ids', () => {
    expect(createTutorialStepId()).not.toBe(createTutorialStepId())
  })
})

describe('maxRepetitions', () => {
  it('limits Rep × (iterations × instructions of the loop + instructions of the block) to MAX_REP_INSTRUCTIONS', async () => {
    const { maxRepetitions, MAX_REP_INSTRUCTIONS } = await import('./common')
    expect(MAX_REP_INSTRUCTIONS).toBe(200000)
    expect(maxRepetitions(500, 7)).toBe(57)          // 57 × 3,500 = 199,500
    expect(maxRepetitions(500, 7, 10)).toBe(56)      // 57 × 3,510 > 200,000
    expect(maxRepetitions(20000, 10)).toBe(1)
    expect(maxRepetitions(100000, 10)).toBe(1)       // at least one call
  })
})

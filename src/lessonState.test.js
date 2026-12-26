import { describe, it, expect } from 'vitest'
import { cardState, restoreActions, timelineActions } from './lessonState'

const steps = [
  { id: 'a', actions: ['selectProgram:Base', 'reveal:processor'] },
  { id: 'b', actions: ['setProcessor:ROBsize=1', 'setProcessor:dispatch=1', 'sidePanel:hide', 'timeline:cycles=29'] },
  { id: 'c', actions: ['revertProcessor', 'reveal:timeline', 'hide:processor', 'programView:perf'] },
  { id: 'd', actions: ['setProcessor:ROBsize=100'] },
]

describe('state of the simulator at a card', () => {
  it('applies the actions of the cards before it, in the order of the file', () => {
    expect(cardState(steps, 0, ['processor', 'timeline']).hidden.sort()).toEqual(['processor', 'timeline'])
    const b = cardState(steps, 2, ['processor', 'timeline'])
    expect(b.hidden).toEqual(['timeline'])
    expect(b.program).toBe('Base')
    expect(b.overrides).toEqual({ ROBsize: 1, dispatch: 1 })
    expect(b.sidePanel).toBe('hide')
    expect(timelineActions(b)).toEqual(['timeline:cycles=29'])
    const d = cardState(steps, 3, ['processor', 'timeline'])
    expect(d.hidden).toEqual(['processor'])
    expect(d.overrides).toEqual({})                   // reverted
    expect(d.programView).toBe('perf')
  })
  it('changes only what differs from the simulator', () => {
    const state = cardState(steps, 2, [])
    const stored = { dispatch: 4, retire: 4, ROBsize: 64, latencies: { INT: 1 }, ports: { 0: ['INT'] } }
    const same = { simulatedProcess: { name: 'Base', dispatch: 1, retire: 4, ROBsize: 1, latencies: { INT: 1 }, ports: { 0: ['INT'] } } }
    expect(restoreActions(state, same, stored)).toEqual(['sidePanel:hide'])
    const other = { simulatedProcess: { name: 'V1', dispatch: 4, retire: 4, ROBsize: 64, latencies: { INT: 1 }, ports: { 0: ['INT'] } } }
    expect(restoreActions(state, other, stored)).toEqual(['selectProgram:Base', 'revertProcessor',
      'setProcessor:ROBsize=1', 'setProcessor:dispatch=1', 'sidePanel:hide'])
  })

  it('keeps the source code strip as the cards left it', () => {
    const cards = [{ id: 'x', actions: ['sourceCode:close'] }, { id: 'y', actions: ['sourceCode:open'] }, { id: 'z' }]
    expect(cardState(cards, 1).sourceCode).toBe('close')
    expect(cardState(cards, 2).sourceCode).toBe('open')
    expect(restoreActions(cardState(cards, 2), {}, null)).toEqual(['sourceCode:open'])
  })

  it('keeps N and Rep set by the cards (a program selected later brings its own ones)', () => {
    const cards = [{ id: 'x', actions: ['selectProgram:A', 'setN:16', 'setRep:2'] }, { id: 'y', actions: ['selectProgram:B'] }, { id: 'z' }]
    expect(restoreActions(cardState(cards, 1), {}, null)).toEqual(['selectProgram:A', 'setN:16', 'setRep:2'])
    expect(restoreActions(cardState(cards, 2), {}, null)).toEqual(['selectProgram:B'])
  })

  it('keeps the Processor panel folded or unfolded as the cards left it', () => {
    const cards = [{ id: 'x', actions: ['processorPanel:fold'] }, { id: 'y' }]
    expect(cardState(cards, 2).processorPanel).toBe('fold')
    expect(restoreActions(cardState(cards, 2), {}, null)).toEqual(['processorPanel:fold'])
  })
})

describe('options of the timeline at a card (a jump, or going back)', () => {
  it('are those of the cards before it: bare=on of a card skipped does not stay', async () => {
    const { timelineOptionsOf } = await import('./tutorialActions')
    const cards = [{ id: 's', actions: ['timeline:bare=on', 'timeline:fill=on', 'timeline:cycles=36'] },
                   { id: 'o', actions: ['timeline:bare=off', 'timeline:fill=off', 'timeline:cycles=30', 'timeline:iterations=2'] },
                   { id: 'q', actions: ['timeline:iterations=3', 'timeline:view=compact', 'timeline:pin=off'] }]
    expect(timelineOptionsOf(timelineActions(cardState(cards, 3)))).toEqual({ bare: false, fill: false, cycles: 30, iterations: 3 })
    expect(timelineOptionsOf(timelineActions(cardState(cards, 1)))).toEqual({ bare: true, fill: true, cycles: 36 })
  })
  it('rows=2-5 (rows emphasised) is only for its card', async () => {
    const { timelineOptionsOf } = await import('./tutorialActions')
    const cards = [{ id: 'q', actions: ['timeline:cycles=30', 'timeline:rows=2-5'] }, { id: 'r', actions: [] }]
    expect(timelineOptionsOf(['timeline:rows=2-5'])).toEqual({ rows: '2-5' })
    expect(timelineOptionsOf(timelineActions(cardState(cards, 2)))).toEqual({ cycles: 30 })
  })
})

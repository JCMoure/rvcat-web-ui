// State of the simulator at a card of a tutorial or lesson, computed from the tutorial file:
// the actions of the cards before it, in the order of the file, give the parts hidden by the
// lesson and the settings of the simulator (processor, program, side panel, program view,
// timeline). Nothing has to be stored, so it cannot get out of step with the file: resuming a
// lesson (or going back to a card) puts the simulator as it should be at that card.
import { actionList, parseAction } from '@/tutorialActions'
import { PROCESSOR_DEFAULTS } from '@/resourceFields'

// The options of the timeline that are only for their card (as the tutorial does when it changes of
// card): the view Step by step, the letters shown, the brace and the rows of some iterations
const CARD_ONLY = ['reveal', 'brace', 'cursor', 'iterations', 'scaleIterations', 'spans', 'marks', 'rows', 'cols']
export function cardState(steps, index, initialHidden = []) {
  const hidden = new Set(initialHidden)
  const st = { program: null, processor: null, overrides: {}, sidePanel: null, programView: null, sourceCode: null, processorPanel: null, N: null, rep: null, timeline: {} }
  for (const step of (steps ?? []).slice(0, Math.max(0, index))) {
    for (const k of CARD_ONLY) delete st.timeline[k]
    if (st.timeline.view === 'step') delete st.timeline.view
    for (const text of actionList(step.actions)) {
      const a = parseAction(text)
      if (!a) continue
      switch (a.type) {
        case 'reveal':          a.arg.split(',').map(s => s.trim()).filter(Boolean).forEach(p => hidden.delete(p)); break
        case 'hide':            a.arg.split(',').map(s => s.trim()).filter(Boolean).forEach(p => hidden.add(p)); break
        case 'selectProgram':   st.program = a.arg; st.N = null; st.rep = null; break   // (its own N and Rep)
        case 'setN':            st.N = a.arg; break
        case 'setRep':          st.rep = a.arg; break
        case 'selectProcessor': st.processor = a.arg; st.overrides = {}; break
        case 'revertProcessor': st.overrides = {}; break
        case 'setProcessor':    if (a.key && Number.isFinite(Number(a.value))) st.overrides[a.key] = Number(a.value); break
        case 'sidePanel':       st.sidePanel = a.arg; break
        case 'programView':     st.programView = a.arg; break
        case 'sourceCode':      st.sourceCode = a.arg; break
        case 'processorPanel':  st.processorPanel = a.arg; break
        case 'timeline':        if (a.key) st.timeline[a.key] = a.value; break
      }
    }
  }
  return { hidden: [...hidden], ...st }
}

// Actions that put the simulator in the state of the card (only what differs from now)
export function restoreActions(state, simState, storedProcessor) {
  const acts = []
  if (state.program && simState.simulatedProcess?.name !== state.program) acts.push(`selectProgram:${state.program}`)
  if (state.processor && simState.processorName !== state.processor) acts.push(`selectProcessor:${state.processor}`)
  // the processor: its stored configuration with the parameters changed by the cards
  if (storedProcessor && simState.simulatedProcess) {
    const expected = { ...storedProcessor, ...state.overrides }
    const keys = [...Object.keys(PROCESSOR_DEFAULTS).filter(k => k !== 'latencies' && k !== 'ports' && storedProcessor[k] !== undefined),
                  ...Object.keys(state.overrides)]
    const value = (v) => (v === undefined || v === null || v === '' ? null : Number(v))
    const same = keys.every(k => value(simState.simulatedProcess[k]) === value(expected[k])) &&
      JSON.stringify(simState.simulatedProcess.latencies ?? {}) === JSON.stringify(storedProcessor.latencies ?? {}) &&
      JSON.stringify(simState.simulatedProcess.ports ?? {}) === JSON.stringify(storedProcessor.ports ?? {})
    if (!same) acts.push('revertProcessor', ...Object.entries(state.overrides).map(([k, v]) => `setProcessor:${k}=${v}`))
  }
  // N and Rep set by the cards (after the program, which brings its own ones)
  if (state.N !== null && state.N !== undefined)     acts.push(`setN:${state.N}`)
  if (state.rep !== null && state.rep !== undefined) acts.push(`setRep:${state.rep}`)
  if (state.sidePanel)   acts.push(`sidePanel:${state.sidePanel}`)
  if (state.programView) acts.push(`programView:${state.programView}`)
  if (state.sourceCode)  acts.push(`sourceCode:${state.sourceCode}`)
  if (state.processorPanel) acts.push(`processorPanel:${state.processorPanel}`)
  return acts
}

export const timelineActions = (state) =>
  Object.entries(state.timeline).map(([k, v]) => `timeline:${k}=${v}`)

// Actions of the tutorial cards on the simulator. A card has
//   actions: [...]   run when the card is shown (preparation: program, processor, N, panel)
//   showMe:  [...]   run by its "▶ Show me" button (exploration: the student can do it instead)
// (the old field "action" is a single action, run when the card is shown).
// Each action is a string "type:argument"; TUTORIAL_ACTIONS describes them (tutorial editor).

export const TUTORIAL_ACTIONS = [
  ['switchTo:PANEL',           'show a panel: simulationComponent, staticAnalysisComponent, timelineComponent, cacheTraceComponent, aboutComponent'],
  ['selectProgram:NAME',       'select a program of the list'],
  ['selectProcessor:NAME',     'select a processor of the list'],
  ['setN:NUMBER',              'set N (algorithmic operations)'],
  ['setRep:NUMBER',            'set Rep (calls of the loop) in the Program panel'],
  ['setOption:KEY=VALUE',      'simulation option: sched=optimal|greedy, speculation=stall|wrong-path'],
  ['runSimulation',            'run the simulation and wait for the results'],
  ['clickChain:VAR',           'select the latency bound of variable VAR (opens the dependence graph)'],
  ['openGraph',                'open the dependence graph window'],
  ['graphOption:KEY=VALUE',    'option of the dependence graph: iters=1..7, nonCyclic, latencies, text (whole instruction text), inputs (constants and inputs) = on|off'],
  ['closeGraph',               'close the dependence graph window'],
  ['timeline:critical=on|off', 'what the timeline shows in the lesson: critical, ports, cache, portRows (unfold the rows of the ports), cacheRows (unfold the cache lines) (on/off), cycles=NUMBER (only the first cycles; all: every cycle), or width=FRACTION (the timeline ends at that fraction of the window width), fill=on (large cells: the cycles of cycles=NUMBER fill the width), bare=on (without the minimap, and with the panel of details folded), reveal=NUMBER (only the letters up to that cycle; off: all) and brace=7-35 (a brace under those cycles), both only for their card; iterations=NUMBER (only the rows of the first iterations, and a row ⋮ under them, as large as the panel allows and with the cycles that fit in its width; only for the cards that ask for it; scaleIterations=2: the cells as large as with 2 iterations, and the rest of the rows with the scroll); view=compact|critical|detailed (the view of the timeline; critical: compact, only the critical path); details=on|off (the panel of details); pin=ROW,CYCLE (pins that cell, as a click; off: releases it); spans=2-9/0,3-13/1,10-13/+ (lines with an arrow at each end under the rows, each from a cycle to another: /0 "Iteration 0: 8 cycles", /+ "+4 cycles", without it "8 cycles"; the overlap of two iterations is shaded; only for its card); marks=19:16-17,17:14-15 (those cells, ROW:FROM-TO, marked in red; only for its card); rows=2-5,17 (those rows of instructions emphasised; only for its card); cols=5,8-9 (those cycles emphasised, the whole column; only for its card); bottomRow=ROW (the rows scrolled so that ROW is the last one seen, with as many as fit above it; only for its card)'],
  ['expandPorts',              '(no effect: the diagram of the processor always shows the operation types of the ports)'],
  ['collapsePorts',            '(no effect: the diagram of the processor always shows the operation types of the ports)'],
  ['setLatency:TYPE.OPER=N',   'change a latency of the current processor (all ports)'],
  ['revertProcessor',          'discard the changes made to the current processor'],
  ['click:SELECTOR',           'click an element of the page'],
  ['waitFor:SELECTOR',         'wait until an element is shown'],
  ['wait:MS',                  'wait some milliseconds'],
  ['restoreState',             'restore the program, processor, N and options of before the tutorial'],
  ['reveal:PART,PART',         'show parts of the simulator hidden by the lesson'],
  ['hide:PART,PART',           'hide parts of the simulator during the lesson'],
  ['setProcessor:FIELD=VALUE', 'change a parameter of the current processor: dispatch, retire, ROBsize, bPenalty, nBlocks...'],
  ['sidePanel:hide|show',      'hide or show the side panel (processor and program), to give room to the right panel'],
  ['programView:type|perf',    'columns of the Program panel: type (type, operation, size) or perf (latency, ports)'],
  ['sourceCode:open|close',    'unfold or fold the source code (C) of the program, above the table of instructions'],
  ['autorun:on|off',           'turn the automatic simulation (after every change of the student) on or off'],
  ['clearStoredResults',       'remove the results of the last simulation and all the stored results (table of the Simulation panel)'],
  ['cacheTrace:step=N',        'Cache panel: step=N (the cache after N accesses; end: all of them), grid=on|off, hex=on|off, mode=global|trace (the totals, or step by step), play=N|off (the accesses one after another, N per second)'],
  ['processorPanel:fold|unfold', 'fold the Processor panel to one line (more room for the program) or show its diagram'],
]

// "type:argument" -> { type, arg, key, value } (key=value arguments are split)
export function parseAction(text) {
  const s = String(text ?? '').trim()
  if (!s) return null
  const i = s.indexOf(':')
  const type = (i < 0 ? s : s.slice(0, i)).trim()
  const arg  = i < 0 ? '' : s.slice(i + 1).trim()
  const eq = arg.indexOf('=')
  return { type, arg, key: eq < 0 ? arg : arg.slice(0, eq).trim(), value: eq < 0 ? '' : arg.slice(eq + 1).trim() }
}

// Lists of actions of a card: an array, or text with one action per line
export function actionList(value) {
  if (Array.isArray(value)) return value.map(String).map(s => s.trim()).filter(Boolean)
  if (typeof value === 'string') return value.split('\n').map(s => s.trim()).filter(Boolean)
  return []
}

export const isKnownAction = (text) => {
  const a = parseAction(text)
  return !!a && TUTORIAL_ACTIONS.some(([pattern]) => pattern.split(':')[0] === a.type)
}

// an option of the timeline of a lesson (simState.timelineLesson): timeline:cycles=30, timeline:critical=off...
const isTimelineOption = (a) => a?.type === 'timeline' && !['view', 'details', 'pin'].includes(a.key)
const timelineValue = (a) => ['cycles', 'width', 'reveal', 'iterations', 'scaleIterations', 'bottomRow'].includes(a.key) ? Number(a.value) || null
  : ['brace', 'spans', 'marks', 'rows', 'cols'].includes(a.key) ? (a.value === 'off' ? null : a.value) : a.value !== 'off'
// The options of the timeline (simState.timelineLesson) that a list of actions sets, and only those
export const timelineOptionsOf = (list) =>
  Object.fromEntries(actionList(list).map(parseAction).filter(isTimelineOption).map(a => [a.key, timelineValue(a)]))

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function waitUntil(condition, timeout = 5000, step = 50) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    try { if (condition()) return true } catch { /* not ready */ }
    await sleep(step)
  }
  return false
}

// Executor of actions. ctx: { simState, switchPanel(name), snapshot: { save, restore } }
export function createActionRunner(ctx) {
  const { simState } = ctx
  const $ = (sel) => document.querySelector(sel)

  function clickElement(el) {
    if (!el) return false
    if (typeof el.click === 'function' && !(el instanceof SVGElement)) el.click()
    else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    return true
  }

  function selectOption(selector, value) {
    const el = $(selector)
    if (!el) return false
    if (![...el.options].some(o => o.value === value)) {
      console.warn(`👨‍🎓⚠️ ${selector} has no option "${value}"`)
      return false
    }
    if (el.value !== value) {
      el.value = value
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    return true
  }

  async function switchPanel(name) {
    ctx.switchPanel(name)
    await sleep(250)
  }

  async function setInput(selector, value) {
    const el = $(selector)
    if (!el) return
    el.value = String(value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    el.dispatchEvent(new Event('blur'))
    await sleep(60)
  }

  const handlers = {
    async switchTo(a)        { await switchPanel(a.arg) },
    async selectProgram(a) {
      if (selectOption('#programs-list', a.arg))
        await waitUntil(() => simState.simulatedProcess?.name === a.arg, 8000)
      await sleep(200)
    },
    async selectProcessor(a) {
      if (selectOption('#processors-list', a.arg))
        await waitUntil(() => simState.processorName === a.arg, 8000)
      await sleep(200)
    },
    async setN(a)            { await setInput('#program-iterations', a.arg) },
    async setRep(a) {
      const el = $('#program-rep')
      if (!el) return
      el.value = String(Math.max(1, Math.round(Number(a.arg)) || 1))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      await sleep(200)
    },
    async setOption(a) {
      if (simState.simulationSettings && a.key in simState.simulationSettings) simState.simulationSettings[a.key] = a.value
    },
    async runSimulation() {
      if (!$('#run-simulation-button')) await switchPanel('simulationComponent')
      if (!await waitUntil(() => $('#run-simulation-button') && !$('#run-simulation-button').disabled, 10000)) return
      const before = simState.executionResults
      clickElement($('#run-simulation-button'))
      await waitUntil(() => simState.executionResults && simState.executionResults !== before, 120000, 100)
      await sleep(700)     // the results diagram is drawn after the results arrive
    },
    async clickChain(a) {
      if (!$('#latency-bounds')) await switchPanel('staticAnalysisComponent')
      const sel = `#latency-bounds [data-chain="${a.arg}"]`
      if (!await waitUntil(() => $(sel), 8000)) return
      if (simState.analysisView?.chain !== a.arg) clickElement($(sel))
      await sleep(600)
    },
    async openGraph() {
      if (!simState.analysisView?.graphOpen && await waitUntil(() => $('#open-dependence-graph')))
        clickElement($('#open-dependence-graph'))
      await sleep(600)
    },
    async graphOption(a) {
      // applied by the Static Analysis panel when it is shown (simState.graphOptionsRequest)
      const KEYS = { iters: 'iters', nonCyclic: 'showIntern', latencies: 'showLaten', text: 'showSmall', inputs: 'showFull' }
      const key = KEYS[a.key]
      if (!key) return
      const value = key === 'iters' ? Math.min(7, Math.max(1, Math.round(Number(a.value)) || 1))
                  : key === 'showSmall' ? a.value === 'off' : a.value !== 'off'
      simState.graphOptionsRequest = { ...(simState.graphOptionsRequest ?? {}), [key]: value }
      await sleep(100)
    },
    async closeGraph() {
      if (simState.analysisView?.graphOpen && $('#open-dependence-graph')) clickElement($('#open-dependence-graph'))
      await sleep(200)
    },
    async timeline(a) {
      // the timeline has no buttons: the lesson sets what it shows (simState.timelineLesson)
      if (isTimelineOption(a) && simState.timelineLesson?.[a.key] === timelineValue(a) && $('#canvas-container')) return
      if (!$('#canvas-container')) await switchPanel('timelineComponent')
      if (a.key === 'view') {             // timeline:view=compact|critical|detailed|step
        // compact, critical (compact, critical path only), step (step by step, with the state) or detailed
        simState.timelineView = a.value === 'compact' || a.value === 'critical' ? 'compact' : a.value === 'step' ? 'step' : 'detailed'
        simState.timelineCriticalOnly = a.value === 'critical'
        await sleep(600)
        return
      }
      if (a.key === 'pin') {              // timeline:pin=ROW,CYCLE (a cell of the timeline, pinned) or off
        const [row, col] = a.value.split(',').map(Number)
        simState.timelinePinRequest = a.value === 'off' ? { off: true } : Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null
        await sleep(300)
        return
      }
      if (a.key === 'details') {          // timeline:details=on|off (the panel of details, detailed view)
        await waitUntil(() => $('#timeline-details') || $('#timeline-details-open'), 4000)
        const button = a.value === 'off' ? $('#timeline-details .details-close') : $('#timeline-details-open')
        if (button) { clickElement(button); await sleep(200) }
        return
      }
      simState.timelineLesson = { ...(simState.timelineLesson ?? {}), [a.key]: timelineValue(a) }
      await sleep(250)
    },
    async cacheTrace(a) {
      if (!$('#cache-trace-root')) await switchPanel('cacheTraceComponent')
      await waitUntil(() => $('#ct-controls') || $('#ct-no-cache'), 8000)
      const value = a.key === 'step' ? (a.value === 'end' ? 'end' : Number(a.value) || 0)
                  : a.key === 'mode' ? (a.value === 'global' ? 'global' : 'trace')
                  : a.key === 'play' ? Number(a.value) || 0 : a.value !== 'off'
      simState.cacheTraceRequest = { ...(simState.cacheTraceRequest ?? {}), [a.key]: value }
      await sleep(200)
    },
    async sidePanel(a) {
      const collapsed = !!$('#side-panel-expand')
      if ((a.arg === 'hide') !== collapsed) {
        const button = collapsed ? $('#side-panel-expand') : $('#side-panel-toggle')
        if (button) { clickElement(button); await sleep(150) }
      }
    },
    async programView(a) {
      // two options, "type" and "perf": the one of the action is clicked unless it is selected
      const group = $('#show-instr-operands')
      if (!group) return
      const option = [...group.querySelectorAll('button')].find(b => b.textContent.trim() === a.arg)
      if (option && !option.classList.contains('on')) { clickElement(option); await sleep(200) }
    },
    async sourceCode(a) {
      // the strip ▸ C of the Program panel: its button is clicked unless it is already as asked
      const strip = $('#program-source')
      if (strip && (a.arg === 'open') !== strip.classList.contains('open')) {
        clickElement($('#program-source-toggle')); await sleep(200)
      }
    },
    async autorun(a) {
      simState.autorunRequest = { value: a.arg === 'on', nonce: Date.now() }
      await sleep(150)
    },
    async clearStoredResults() {
      simState.clearResultsRequest = Date.now()
      await sleep(300)
    },
    async processorPanel(a) {
      const fold = a.arg === 'fold'
      if (simState.processorFolded !== fold) { simState.processorFolded = fold; await sleep(200) }
    },
    async expandPorts()   { await togglePorts(true) },
    async collapsePorts() { await togglePorts(false) },
    async setLatency(a) {
      const lat = simState.simulatedProcess.latencies ??= {}
      const value = Number(a.value)
      if (!a.key || !Number.isFinite(value)) return
      lat[a.key] = value
      for (const key of Object.keys(lat)) if (key.startsWith(`${a.key}.`)) lat[key] = value
      await sleep(300)
    },
    async revertProcessor() {
      clickElement($('#revert-processor-button'))
      await sleep(250)
    },
    async click(a)   { await waitUntil(() => $(a.arg)); clickElement($(a.arg)); await sleep(300) },
    async waitFor(a) { await waitUntil(() => { const el = $(a.arg); return el && el.getClientRects().length > 0 }, 10000) },
    async wait(a)    { await sleep(Number(a.arg) || 300) },
    async restoreState() { await ctx.snapshot?.restore() },
    async reveal(a) { setHidden(a.arg, false) },
    async hide(a)   { setHidden(a.arg, true) },
    async setProcessor(a) {
      // a synchronous change of the state: nothing to wait for (and nothing to do if it has that value)
      const value = Number(a.value)
      if (a.key && Number.isFinite(value) && simState.simulatedProcess && simState.simulatedProcess[a.key] !== value) {
        simState.simulatedProcess[a.key] = value
        await sleep(30)
      }
    },
  }

  // parts hidden by the lesson in progress (outside a lesson there is nothing to show or hide)
  function setHidden(arg, hidden) {
    const lesson = simState.lesson
    if (!lesson) return
    const parts = arg.split(',').map(s => s.trim()).filter(Boolean)
    const now = new Set(lesson.hidden ?? [])
    for (const p of parts) hidden ? now.add(p) : now.delete(p)
    lesson.hidden = [...now]
  }

  async function togglePorts(show) {
    const toggle = $('g[id="a_toggleops"]')
    if (!toggle) return
    const collapsed = /show/.test(toggle.textContent)
    if (collapsed === show) { clickElement(toggle); await sleep(500) }
  }

  // Runs the actions in order; unknown actions are reported and skipped
  return async function run(list) {
    const actions = actionList(list), parsed = actions.map(parseAction)
    const shows = parsed.findIndex(a => a?.type === 'switchTo' && a.arg === 'timelineComponent')
    for (const [k, text] of actions.entries()) {
      const a = parsed[k]
      // the options of the timeline are set before it is shown: it is not drawn first with the old ones
      if (k === shows) {
        const options = parsed.slice(k + 1).filter(isTimelineOption).map(o => [o.key, timelineValue(o)])
        if (options.length) simState.timelineLesson = { ...(simState.timelineLesson ?? {}), ...Object.fromEntries(options) }
      }
      const handler = a && handlers[a.type]
      if (!handler) { console.warn(`👨‍🎓⚠️ Unknown tutorial action: ${text}`); continue }
      try {
        await handler(a)
      } catch (e) {
        console.error(`👨‍🎓❌ Tutorial action ${text} failed:`, e)
      }
    }
    // (the card appears when the timeline is drawn, and not while it changes behind)
    if (actions.length && $('#canvas-container')) {
      await sleep(60)
      await waitUntil(() => !$('#timeline-loading'), 8000)
      await sleep(60)
    }
  }
}

// ---- State of the simulator before a tutorial with actions, restored when it ends ----
const SNAPSHOT_KEY = 'tutorialSnapshot'

export function takeSnapshot(simState, view, processorConfig) {
  const snapshot = {
    program:   simState.simulatedProcess?.name ?? '',
    processor: simState.processorName ?? '',
    N:         document.querySelector('#program-iterations')?.value ?? '',
    settings:  { ...(simState.simulationSettings ?? {}) },
    view,
    processorConfig,          // configuration of the processor (it may have unsaved changes)
  }
  try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot)) } catch { /* ignore */ }
  return snapshot
}

export function savedSnapshot() {
  try { return JSON.parse(localStorage.getItem(SNAPSHOT_KEY) ?? 'null') } catch { return null }
}

export function clearSnapshot() {
  try { localStorage.removeItem(SNAPSHOT_KEY) } catch { /* ignore */ }
}

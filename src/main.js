import { createApp, reactive } from 'vue'
import App                     from './App.vue'

const app = createApp(App)

// Options of the simulation (not of the processor): instruction scheduler, and what the processor does
// after a mispredicted conditional branch ("stall": stop dispatch; "wrong-path": execute the wrong path)
function loadSimulationSettings() {
  const settings = { sched: 'optimal', speculation: 'stall' }
  try { Object.assign(settings, JSON.parse(localStorage.getItem('simulationSettings') ?? '{}')) } catch { /* defaults */ }
  if (!['optimal', 'greedy'].includes(settings.sched)) settings.sched = 'optimal'
  if (!['stall', 'wrong-path'].includes(settings.speculation)) settings.speculation = 'stall'
  return settings
}

// The view of the timeline, remembered between sessions
function loadTimelineView() {
  try { return localStorage.getItem('timelineView') === 'compact' ? 'compact' : 'detailed' } catch { return 'detailed' }
}

// Create reactive state: data shared between components; changes provoke reactions
const SimulationState = reactive({
  // 0: uninitialized, 1: RVCAT imported, 2: processor-loaded, 3: program-loaded, 4: tutorials-loaded, 5: new-tutorial edited
  state:                0,
  processorName:       '',
  instrHighlightedIdx: -1,
  highlightedPort:     -1,
  highlightedPorts:    [],        // ports highlighted from the timeline (the ports an instruction can use)
  timelineReleaseNonce: 0,
  cacheTraceRequest:   null,      // a tutorial card asks the Cache panel for a step, the prediction mode or the grid
  cacheTraceInstr:     null,      // { index, next }: the instruction of the access shown by the Cache panel (Program panel)
  chainCard:           null,      // the instructions of a cyclic chain marked by the card shown ("chain": [1, 2, 4])
  chainSelected:       null,      // the instructions of the chain selected in the Static Analysis panel
  cacheTracePlaying:   false,     // the Cache panel is playing the accesses (▶▶)
  cacheTraceStep:      0,         // the access shown by the Cache panel (0: none or the totals)
  cacheTraceReady:     0,         // incremented by the Cache panel when it has a new trace
  highlightNoDelay:    false,     // the timeline asks the Program and Processor panels to show its highlights at once
  tutorialActing:      false,     // the actions of a tutorial card are changing the simulator (no automatic simulation)
  autorunRequest:      null,      // { value, nonce }: a card turns the automatic simulation on or off        // changed by the Program panel (button type): the timeline releases its pinned cell
  highlightedStage:    null,      // 'dispatch' | 'retire' | 'memory': highlighted in the Processor panel (timeline)
  programViewOverride: null,      // 'perf': the Program panel shows latency and ports while the timeline needs it
  programHighlight:    null,      // { rows, field: 'ports' | 'latency' | [both] }: cells of the Program panel highlighted
  timelineCriticalPathEnabled: false,
  timelineFit:         null,
  timelineLesson:      {},        // a lesson limits the timeline: { cycles, critical, ports, cache, width } (actions timeline:...)
  helpRequest:         null,      // { topic: 'cache', nonce }: open a help (the timeline asks for the help of the cache)
  timelineView:        loadTimelineView(),  // 'detailed' | 'compact' (colours only, many iterations, some instructions)
  timelineCriticalOnly: (() => { try { return localStorage.getItem('timelineCriticalOnly') === 'true' } catch { return false } })(),
                                  // compact view: only the instructions of the critical path, and their links
  timelinePrefetch:    (() => { try { return localStorage.getItem('timelinePrefetch') === 'true' } catch { return false } })(),
                                  // compact view: what each PREFETCH did, and the LOAD that used its block
  timelineShown:       null,      // compact view: the instructions of the program shown, chosen by the user (null: automatic)
  timelineShownNow:    [],        // compact view: the instructions shown now (the user's, or the ones with at least 5% of the critical path)
  dependenceHighlight: null,      // { producers, vars }: instructions and variables a waiting instruction needs (timeline)      // { width, nonce }: zoom of the timeline asked by a tutorial card
  timelineCriticalPathPercentages: null,
  simulatedProcess:    {},
  executionResults:    {},
  performanceAnalysis: null,                               // last static analysis (tutorial live values)
  analysisView:        { graphOpen: false, chain: null },  // dependence graph window and selected chain
  graphWindowPlace:    '',        // corner where the tutorial card shown wants the graph window ('top-right')
  lesson:              null,      // lesson in progress (LessonPanel): resources, locks, tasks, progress
  simulationBlocked:   '',        // reason why a tutorial card does not allow simulating now
  lessonAllow:         [],        // locks lifted by the goal card shown (e.g. "processor.rob")
  lessonLock:          [],        // what the card shown does not let change: program, N, Rep, processorPanel
  processorFolded:     (() => { try { return localStorage.getItem('processorFolded') === '1' } catch { return false } })(),
                                  // Processor panel folded to its header and a summary line (more room for the program)
  clearResultsRequest: null,      // a tutorial card asks to empty the table of stored results
  lessonSimulation:    null,      // simulation options fixed by the card shown (e.g. { speculation })
  lessonTutorial:      null,      // { id, action: start|stop, nonce }: the lesson drives its tutorial
  sideWidthRequest:    null,      // x (px) up to which a card asks the side panel to reach ("sideWidth": "card")
  lessonPart:          null,      // { k, n, onContents }: the part of the lesson of the card shown (a card with "contents")
  lessonReplayCard:    null,      // { card, kind: answer|help, value|help, nonce }: the replay of a record acts on the card
  lessonExitAsk:       0,        // changed when the tutorial of the lesson is finished: the lesson asks to exit
  reloadNonce:         0,         // changed to reload the current program and processor from storage
  programSaved:        null,      // { name, nonce }: program saved in the program editor
  simulationSettings:  loadSimulationSettings()
})

app.provide('simulationState', SimulationState)

app.mount('#app')

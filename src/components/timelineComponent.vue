<script setup>
  import { hasLabels, pathText } from '@/controlFlow'
  import { t, tNames, locale } from '@/i18n'
  import { ref, toRaw, onMounted, nextTick, onUnmounted, onBeforeUnmount,
           watch, inject, reactive, computed}                         from 'vue'
  import HelpComponent                    from '@/components/helpComponent.vue'
  import {
    charToProcessingState,
    createSequenceColorMap,
    getLogicalElementCount,
    getUnsupportedInstructions,
    validateProgram,
    repetitionFields, executionFields
  } from '@/common'
  import { readsText, resultText, stepText } from '@/values'
  import { stateAt, programStep, effectStep, registerWindow } from '@/stepState'
  import { predictionText, outcomeText } from '@/branchPrediction'
  import {
    computeCriticalCycles,
    computeCriticalSteps,
    criticalLinks,
    computeInstructionCriticalPercentages,
    findLastRetiredInstructionIndex
  } from '@/criticalPath'
  import { criticalCauses, criticalOffsets, criticalSummary } from '@/criticalCauses'
  import { useRVCAT_Api }                                     from '@/rvcatAPI'

  const { getTimeline }     = useRVCAT_Api()
  const { registerHandler } = inject('worker')
  import { blockText } from '@/cacheTrace'
  import { setGuideTargets } from '@/guideTargets'
  import { unionRect } from '@/cardGuide'
  import { chainStep } from '@/chainStep'
  import { record as logRecord } from '@/lessonLog'
  const simState            = inject('simulationState')
  // the name of a block with its addresses: B6 (384–447)
  const blockName = (address) => blockText(address, simState.simulatedProcess?.blkSize)

  /* ------------------------------------------------------------------
   * Timeline options (persistent in localStorage)
   * ------------------------------------------------------------------ */
  const STORAGE_KEY = 'timelineOptions'
  const TIMELINE_RETIRE_LIMIT = 200          // detailed view
  const COMPACT_RETIRE_LIMIT  = 600          // compact view: many iterations (memory grows with it)
  const COMPACT_CRITICAL_MIN  = 5            // compact view: instructions shown by default (% of the critical path)

  const defaultOptions = {
    instructions:  20,
    cycles:        30,
    autoFitCycles: true,   // cycles follow the available width until the user sets them
    critical:      false,
    showPorts:     true,
    showCache:     true,
    showText:      true,   // the text of each instruction in the first column
    expandPorts:   false,  // the rows of the resources: a summary row, or the summary and its rows
    expandCache:   false,
    expandFill:    false,
    expandWrite:   false,
    expandMemory:  false,  // the rows of the memory (MM, cache, buffers, SB): one row (the use of the MM bus), or all
    canvasScale:   1,
    zoom:          0,      // zoom of the timeline: 0 fits the panel; each step ±15 % (see cellScale)
    canvasOffsetX: 0,
    canvasOffsetY: 0
  }

  const timelineOptions = reactive(defaultOptions)
  const DETAILS_KEY = 'timelineDetailsOpen'
  // "timeline:bare=on" of a lesson: only the timeline, without the minimap and the panel of details.
  // No cell can be pinned: it is a picture to look at, not a timeline to navigate
  const bare = computed(() => !!simState.lesson && !!simState.timelineLesson?.bare)
  // "timeline:iterations=N" of a card: only the rows of the first N iterations (and a row ⋮ under
  // them), as large as the panel allows, and as many cycles as fit in its width
  const lessonIters = () => (simState.lesson && !isCompact() ? Number(simState.timelineLesson?.iterations) || null : null)
  const lessonFill = computed(() => !!simState.lesson && (!!simState.timelineLesson?.fill || !!lessonIters()))   // "timeline:fill=on"
  const minimapW = () => bare.value ? 0 : MINIMAP_W
  const detailsOpen = ref(true)
  try { detailsOpen.value = localStorage.getItem(DETAILS_KEY) !== 'false' } catch { /* default */ }
  watch(bare, (on) => {
    if (on && pinned.value) releasePin()
    nextTick(() => window.dispatchEvent(new Event('resize')))
  })
  watch(detailsOpen, (v) => {
    try { localStorage.setItem(DETAILS_KEY, String(v)) } catch { /* ignore */ }
    nextTick(() => window.dispatchEvent(new Event('resize')))      // the timeline changes its width
  })

  // Sizes of the cells (px): 14 × 20 at the base size of the text (16 px), scaled with the text of
  // the page (A−/A+). The first column shows the number of the instruction and, with Text, its text.
  const TEXT_CHARS = 16          // longest instruction text shown (longer ones are cut with …)
  // a miss that waits to be admitted (RVCAT): its cells show f until it gets its fill buffer
  const QUEUED_STATES = ['queued_fill', 'queued_line', 'queued_write']
  // The letter shown for a wait of a LOAD / STORE / PREFETCH for the memory (RVCAT gives ! 2 : @),
  // by what it waits for: f a fill buffer (or a line of the cache, or a write buffer: the miss waits
  // to be admitted), b the bus of MM (or the write of the dirty block it replaces), m its block,
  // that comes from memory, s a secondary miss (its first cycle), c its turn in the cache return
  function memoryLetter(ch, state) {
    if (ch === '!') return QUEUED_STATES.includes(state) ? 'f' : state === 'reading' ? 'm' : 'b'
    return { '2': 's', ':': 'm', '@': 'c' }[ch] ?? ch
  }
  // The compact view: cells of 5 × 12, no letters; the first column gives only the number of the
  // instruction (and the names of the resources)
  const isCompact = () => simState.timelineView === 'compact'
  // the view Step by step: the detailed one, with the cursor in program order and the panel State (src/stepState.js)
  const stepView = computed(() => simState.timelineView === 'step')
  // The width of the cells of the compact view (1 to 5 px) adapts to the timeline: the rows that
  // fit in the height of the window fit also in its width (see compactCellWidth)
  let compactCellW = null
  let compactIdChars = 6           // the longest identifier of an instruction (the first column)
  const compactMaxCellW = (k) => Math.max(4, Math.round(8 * k))
  // cells of the compact view: 18 px high; the first column, as wide as the longest identifier of an
  // instruction or "Memory"
  function compactBase(k) {
    const font = Math.round(13 * k)
    return { font, cellH: Math.round(18 * k), labelW: Math.round(font * 0.62 * compactIdChars) + Math.round(10 * k) }
  }
  // The scale of the cells: the one of the text of the page (A−/A+), limited so that at least
  // MIN_INSTR_ROWS rows of instructions fit in the half of the panel that the resources leave (see
  // RES_FRACTION), and multiplied by the zoom of the timeline (− / Fit / +: steps of 15 %). The
  // zoom of the browser does not change the proportions: everything is measured in CSS pixels.
  const MIN_INSTR_ROWS = 12, ZOOM_STEP = 1.15, ZOOM_MIN = -4, ZOOM_MAX = 4
  function cellScale(baseCellH) {
    const k = Math.max(0.75, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16)
    const h = document.getElementById('canvas-container')?.clientHeight || 0
    const fill = fillScale(h)
    if (fill) return Math.max(0.5, fill)      // (the lesson sets the size: without − / Fit / +, and the zoom of the user waits)
    const fit = h > 0 ? Math.max(0.65, Math.min(k, (h * (1 - RES_FRACTION)) / ((MIN_INSTR_ROWS + 1) * baseCellH))) : k
    return Math.min(1.8, Math.max(0.5, fit * ZOOM_STEP ** (lessonFill.value ? 0 : Number(timelineOptions.zoom) || 0)))
  }
  // "timeline:fill=on" of a lesson, with few cycles: the cells are as large as the width allows, and
  // the rows take at most 46 % of the height (its card goes under them, or over the empty part)
  function fillScale(h) {
    const lesson = simState.lesson ? simState.timelineLesson : null
    const wrapper = document.getElementById('canvas-container')
    const iters = lessonIters()
    if (iters && wrapper?.clientWidth && timeline.value) {   // (the rows of the iterations, the header and ⋮: 95 % of the height)
      // ("scaleIterations=2": as large as with 2 iterations; the rest of the rows, with the scroll)
      const sized = Math.min(iters, Number(lesson?.scaleIterations) || iters)
      const rows = (timeline.value.instructions ?? []).filter(i => i[0] < sized).length + 2
      return Math.max(0.65, Math.min(2, (h * 0.95) / (rows * 20)))
    }
    if (!lesson?.fill || !lesson.cycles || isCompact() || !wrapper?.clientWidth || !timeline.value) return null
    const rows = (timeline.value.instructions ?? []).filter(i => i[2] < lesson.cycles).length + 1
    const label = 14 * 0.62 * (TEXT_CHARS + 2) + 8
    const wide = (wrapper.clientWidth - minimapW() - 30) / (label + 14 * lesson.cycles)
    return Math.max(0.65, Math.min(2, wide, (h * 0.46) / (rows * 20)))
  }
  // each card of a lesson starts with the timeline in Fit (− / + change it inside the card)
  watch(() => simState.timelineCardNonce, () => { timelineOptions.zoom = 0 })
  function zoomBy(step) {
    timelineOptions.zoom = step === 0 ? 0 : Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, (Number(timelineOptions.zoom) || 0) + step))
  }
  function timelineGeometry() {
    const k = cellScale(isCompact() ? 18 : 20)
    if (isCompact()) {
      // (the first column: the names of the resources and the identifiers of the instructions)
      const { font, cellH, labelW } = compactBase(k)
      return { k, font, cellW: compactCellW ?? compactMaxCellW(k), cellH, labelW }
    }
    const font = Math.round(14 * k)
    let chars = 8                  // the names of the summary rows of the resources ("▸ Memory")
    if (timelineOptions.showText) {
      const list = [...(simState.simulatedProcess?.instruction_list ?? []), ...(simState.simulatedProcess?.epilogue ?? [])]
      chars = Math.max(chars, 2 + Math.min(TEXT_CHARS, Math.max(0, ...list.map(i => String(i?.text ?? '').length))))
    }
    return {
      k, font,
      cellW:  Math.round(14 * k),
      cellH:  Math.round(20 * k),
      labelW: Math.max(Math.round(40 * k), Math.round(font * 0.62 * chars) + Math.round(8 * k)),
    }
  }
  const labelText = (instrIdx, text) => {
    if (isCompact()) return String(instrIdx)
    if (!timelineOptions.showText) return String(instrIdx % 10)
    const s = String(text ?? '')
    return `${instrIdx % 10} ${s.length > TEXT_CHARS ? s.slice(0, TEXT_CHARS - 1) + '…' : s}`
  }

  // Number of cycles that fit in the visible width of the timeline
  function fitCycles() {
    const wrapper = document.getElementById('canvas-container')
    if (!wrapper || !wrapper.clientWidth) return
    const scale = timelineOptions.canvasScale || 1
    const g = timelineGeometry()
    const fitting = Math.floor(((wrapper.clientWidth - minimapW()) / scale - 2 * 10 - g.labelW) / g.cellW)
    timelineOptions.canvasOffsetX = 0
    // the whole timeline: the window moves along it (it follows the rows)
    timelineOptions.cycles = Math.min(maxCycles(), Math.max(10, fitting, timeline.value?.cycles ?? 0))
  }
  function onResizeFit()   { if (lessonIters()) fitIterationCycles(); else if (timelineOptions.autoFitCycles) fitCycles() }
  // "timeline:iterations=N": the cycles that fill the width with the size of its cells (at least those of cycles=)
  function fitIterationCycles() {
    const wrapper = document.getElementById('canvas-container')
    if (!wrapper?.clientWidth) return
    const g = timelineGeometry()
    const fitting = Math.floor((wrapper.clientWidth - minimapW() - 2 * 10 - g.labelW) / g.cellW)
    const lesson = simState.timelineLesson ?? {}
    timelineOptions.canvasOffsetX = 0
    timelineOptions.cycles = Math.min(maxCycles(), Math.max(10, Number(lesson.cycles) || 0, fitting))
  }
  // Compact view: the width of a cell (1 to 5 px) such that the rows that fit in the height of the
  // window fit also in its width: each row shown starts some cycles after the one above (the slope)
  // and lasts some cycles (a long one: the 75th percentile)
  function compactCellWidth(instructions) {
    const k = cellScale(18)
    const maxW = compactMaxCellW(k)
    const wrapper = timelineCanvas.value?.parentElement
    const real = shownRows.filter(r => r >= 0)
    if (!wrapper || real.length < 2) return maxW
    const first = instructions[real[0]], last = instructions[real[real.length - 1]]
    const slope = Math.max(0, last[2] - first[2]) / (shownRows.length - 1)
    const lengths = real.map(r => instructions[r][4].length).sort((a, b) => a - b)
    const rowLength = lengths[Math.floor(lengths.length * 0.75)] ?? 10
    const { cellH: cellHeight, labelW: labelWidth } = compactBase(k)
    const visible = Math.max(5, Math.floor((wrapper.clientHeight - 20) / cellHeight) - resourceRowCount - 1)
    const available = Math.max(100, wrapper.clientWidth - minimapW() - 20 - labelWidth)
    return Math.max(1, Math.min(maxW, Math.floor(available / Math.max(1, slope * visible + rowLength))))
  }
  // the canvases of the world cannot be wider than about 32,000 pixels: very long timelines
  // (e.g. a tiny cache that misses all the time) show their first cycles
  const MAX_WORLD_PX = 30000
  const MAX_WORLD_AREA = 200e6
  function maxCycles() {
    const g = timelineGeometry()
    return Math.max(10, Math.floor((MAX_WORLD_PX - 2 * 10 - g.labelW) / g.cellW))
  }

  // The timeline shows everything (the text, the critical path, the ports, the cache, all the
  // cycles); a lesson can limit it: its hidden parts and its actions (simState.timelineLesson)
  // A program without STOREs never uses the write buffers or the store buffer: their rows are not shown
  const programHasStores = computed(() => {
    const p = simState.simulatedProcess
    return [...(p?.instruction_list ?? []), ...(p?.epilogue ?? [])].some(i => i?.oper === 'STORE')
  })

  let filled = 'false'          // drawn with timeline:fill, and timeline:bare
  function applyShownParts() {
    const lesson = simState.lesson ? (simState.timelineLesson ?? {}) : {}
    if (lesson.bottomRow === undefined) bottomApplied = null
    const hidden = simState.lesson?.hidden ?? []
    timelineOptions.showText  = true
    timelineOptions.critical  = !hidden.includes('timelineCritical') && lesson.critical !== false
    timelineOptions.showPorts = !hidden.includes('timelineResources') && lesson.ports !== false
    timelineOptions.showCache = !hidden.includes('timelineResources') && !hidden.includes('timelineCache') && lesson.cache !== false
    if (lesson.portRows) timelineOptions.expandPorts = true   // a lesson unfolds the rows of the ports
    if (lesson.cacheRows) {                 // a lesson unfolds the memory and the lines of the cache
      timelineOptions.expandMemory = true
      timelineOptions.expandCache  = true
    }
    const all = timeline.value?.cycles ?? timelineOptions.cycles
    timelineOptions.autoFitCycles = !lesson.cycles
    if (lessonIters()) fitIterationCycles()
    else if (lesson.cycles) timelineOptions.cycles = Math.min(lesson.cycles, all || lesson.cycles, maxCycles())
    else fitCycles()
    const fill = String(lesson.fill || lessonIters() ? `fill ${!!lesson.bare} ${lessonIters()} ${lesson.scaleIterations ?? ''}` : false)
    if (timeline.value && timelineCanvas.value && fill !== filled) { filled = fill; nextTick(() => scheduleDraw(timelineOptions.cycles, timelineOptions.cycles)) }
    nextTick(() => present())
  }
  watch(() => [simState.lesson ? 1 : 0, (simState.lesson?.hidden ?? []).join(','), JSON.stringify(simState.timelineLesson ?? {})],
        () => applyShownParts())

  const loadOptions = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        Object.assign(timelineOptions, JSON.parse(saved))
        console.log('📈load options')
      }
      else {
        saveOptions() // Save defaults if no options were saved before
        console.log('📈default load options')
      }
    } catch (error) {
      console.error('📈❌ Failed to load:', error)
    }
  }

  const saveOptions = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(timelineOptions))
    } catch (error) {
      console.error('📈❌ Failed to save:', error)
    }
  }

  const timeline       = ref(null)
  const timelineError  = ref('')
  const timelineLoading = ref(false)    // a timeline is being simulated (the compact view takes longer)
  const timelineCanvas = ref(null)
  const overlayCanvas  = ref(null)
  const cacheEnabled   = computed(() => Number(simState.simulatedProcess?.nBlocks) > 0)
  // the program has PREFETCH instructions: the compact view can show what each one did (button Prefetch)
  const hasPrefetch    = computed(() => [...(simState.simulatedProcess?.instruction_list ?? []), ...(simState.simulatedProcess?.epilogue ?? [])]
                                          .some(i => i?.oper === 'PREFETCH'))
  const prefetchOn     = computed(() => !!simState.timelinePrefetch && hasPrefetch.value && cacheEnabled.value)

// ============================================================================
// WATCHES: timelineOptions, simulatedProcess, timeline  HANDLERS: getTimeline
// ============================================================================

  let timelinePending  = false
  let rvcatKnowsCacheLines = true     // an older RVCAT (a wheel kept by the browser) does not know cache_lines
  let lastPending      = false

  watch(
    () => {
      const process = simState.simulatedProcess
      return [
        process.iters,
        process.name,
        process.ROBsize,
        process.dispatch,
        process.retire,
        simState.simulationSettings.sched,
        simState.simulationSettings.speculation,
        process.bPenalty,
        process.blkSize,
        process.nBlocks,
        process.nFillBuffers,
        process.nWriteBuffers,
        process.nStoreBuffers,
        process.prefetchDistance,
        process.instruction_list,
        // the repetitions of the loop (Rep, independent calls, strides between calls, the block after it)
        JSON.stringify(repetitionFields(process)),    // (not toRaw: the watch must track them)
        JSON.stringify(executionFields(process))
      ]
    },
    requestTimeline,
    { deep: true, immediate: false }
  )

  watch(
    () => [
      simState.simulatedProcess.mPenalty,
      simState.simulatedProcess.mIssueTime,
      simState.simulatedProcess.nFillBuffers,
      simState.simulatedProcess.prefetchDistance,
      simState.simulatedProcess.nWriteBuffers,
      simState.simulatedProcess.nStoreBuffers,
      simState.simulatedProcess.rThru
    ],
    requestTimeline,
    { flush: 'sync' }
  )

  // The view (detailed / compact): remembered; the compact view simulates more instructions
  watch(() => simState.timelineView, (view) => {
    try { localStorage.setItem('timelineView', view) } catch { /* ignore */ }
    releasePin()
    scrollRow.value = 0
    clearTimelineView()            // the other view simulates another number of instructions
    requestTimeline()
    nextTick(() => window.dispatchEvent(new Event('resize')))     // (the panel of details is shown or hidden)
  })
  // Critical path only (compact view): remembered; the timeline is drawn again
  watch(() => simState.timelineCriticalOnly, (on) => {
    try { localStorage.setItem('timelineCriticalOnly', String(!!on)) } catch { /* ignore */ }
    releasePin()
    scrollRow.value = 0
    if (timeline.value && timelineCanvas.value) scheduleDraw(timelineOptions.cycles, timelineOptions.cycles)
  })
  // PREFETCH (compact view): remembered; the timeline is drawn again
  watch(() => simState.timelinePrefetch, (on) => {
    try { localStorage.setItem('timelinePrefetch', String(!!on)) } catch { /* ignore */ }
    releasePin()
    if (timeline.value && timelineCanvas.value) scheduleDraw(timelineOptions.cycles, timelineOptions.cycles)
  })
  // The instructions of the compact view: the user's choice is forgotten with another program
  watch(() => [simState.simulatedProcess?.name, (simState.simulatedProcess?.instruction_list ?? []).length,
               (simState.simulatedProcess?.epilogue ?? []).length],
        () => { simState.timelineShown = null })
  watch(() => (simState.timelineShown ?? []).join(','), () => {
    if (timeline.value && timelineCanvas.value) scheduleDraw(timelineOptions.cycles, timelineOptions.cycles)
  })

  function requestTimeline() {
    if (simState.state >= 3) {
      const process = simState.simulatedProcess
      const instruction_list = Array.isArray(process?.instruction_list)
        ? process.instruction_list
        : []
      const iters = process?.iters
      const Nloop = getLogicalElementCount(instruction_list, iters)
      const validationErrors = validateProgram(process, {
        logicalElementCount: Nloop
      })
      if (validationErrors.length) {
        timelineError.value = t('Cannot generate timeline for invalid program: {errors}', { errors: validationErrors.join(' ') })
        clearTimelineView()
        console.error('📈❌ Cannot generate timeline for invalid program:', validationErrors)
        return
      }

      const unsupportedInstructions = getUnsupportedInstructions(process)
      if (unsupportedInstructions.length) {
        const instructionList = unsupportedInstructions
          .map(({ index, instruction }) => `#${index + 1} (${instruction.type}.${instruction.oper})`)
          .join(', ')
        timelineError.value =
          t('Cannot generate timeline: the active processor has no execution port for {list}.', { list: instructionList })
        clearTimelineView()
        console.error('📈❌ Cannot generate timeline for unsupported instructions:', unsupportedInstructions)
        return
      }

      timelineError.value = ''
      if (timelinePending) {
        lastPending=true
        return  // skip request if previous request is still pending
      }
      timelinePending = true
      timelineLoading.value = true
      console.log('📈🔄 Request timeline from RVCAT')
      const { name, ROBsize, dispatch, retire,
              blkSize, nBlocks, mPenalty, mIssueTime,
              nFillBuffers, nWriteBuffers, rThru } = process
      const { sched, speculation } = simState.simulationSettings
      getTimeline(JSON.stringify( { name, Nloop, ROBsize, dispatch, retire, sched, speculation,
                                    bPenalty: process.bPenalty ?? 5,
                                    blkSize, nBlocks, mPenalty, mIssueTime,
                                    nFillBuffers: nFillBuffers ?? 2,
                                    prefetchDistance: process.prefetchDistance ?? 0,
                                    nWriteBuffers: nWriteBuffers ?? 2,
                                    nStoreBuffers: process.nStoreBuffers ?? 16,
                                    rThru: rThru ?? 1,
                                    ...repetitionFields(toRaw(process)),
                                    ...executionFields(toRaw(process)),
                                    instruction_list: toRaw(instruction_list)}, null, 2),
                  isCompact() ? COMPACT_RETIRE_LIMIT : TIMELINE_RETIRE_LIMIT,
                  rvcatKnowsCacheLines ? !isCompact() : null)   // the compact view does not show the lines of the cache: not asked
        .catch(error => {
          console.error('📈❌Failed to request timeline:', error)
          finishTimelineRequest()
        })
    }
  }

  const handleTimeline = async (data, dataType) => {
    // Handler for 'get_timeline' message (fired by RVCAT getTimeline function)
    if (dataType === 'error') {
      console.error('📈❌Failed to get timeline:', data)
      if (rvcatKnowsCacheLines && String(data).includes('cache_lines')) {
        rvcatKnowsCacheLines = false               // asked again, without the argument
        lastPending = true
      } else {
        timelineError.value = t('The timeline could not be simulated: {e}', { e: String(data).split('\n').filter(Boolean).pop() ?? '' })
      }
    } else {
      try {
        let timelineRVCAT = JSON.parse(data)
        const graph = timelineRVCAT.critical_path_graph
        if (graph) {
          const computedCriticalCycles = computeCriticalCycles(graph, timelineRVCAT.instructions)
          const mismatchedRows = computedCriticalCycles.reduce((rows, cycles, rowIndex) => {
            if (JSON.stringify(cycles) !== JSON.stringify(timelineRVCAT.instructions[rowIndex][5]))
              rows.push(rowIndex)
            return rows
          }, [])
          if (mismatchedRows.length)
            console.warn('📈⚠️ Python and JavaScript critical-path cells differ for timeline rows:', mismatchedRows.slice(0, 10))
          timelineRVCAT.computedCriticalCycles = computedCriticalCycles
        } else {
          console.error('📈❌ Timeline response is missing critical_path_graph; using Python critical-cycle data.')
        }
        getPortUsage(timelineRVCAT);
        selectedCell.value = null
        timeline.value = timelineRVCAT
        applyShownParts()                                    // the whole new timeline (or the cycles of a lesson)
        timelineOptions.canvasOffsetX = 0
        timelineOptions.canvasOffsetY = 0
        timelineOptions.instructions = 1
        scheduleDraw(timelineOptions.cycles, 0)

      } catch (error) {
        console.error('📈❌Failed to process JSON timeline:', error)
      }
    }
    finishTimelineRequest()
  }

  function finishTimelineRequest() {
    timelinePending = false
    timelineLoading.value = lastPending
    if (lastPending) {
      lastPending = false
      requestTimeline()
    }
  }

  function clearTimelineView() {
    timeline.value = null
    selectedCell.value = null
    for (const canvas of [timelineCanvas.value, overlayCanvas.value]) {
      const context = canvas?.getContext('2d')
      if (context) context.clearRect(0, 0, canvas.width, canvas.height)
    }
  }

// ============================================================================
// LIFECYCLE:  Mount/unMount
// ============================================================================
  let cleanupHandleTimeline = null
  let unwatch               = null

  onMounted(() => {
    cleanupHandleTimeline = registerHandler('get_timeline', handleTimeline)
    loadOptions()
    if (simState.lesson) timelineOptions.zoom = 0     // (a card of a lesson starts in Fit)
    addCanvasWrapper()
    requestTimeline()  // generate timeline using RVCAT (if previous components are mounted)
    window.addEventListener('resize', onResizeFit)
    window.addEventListener('keydown', onKeyDown)
    nextTick(() => {
      if (timelineOptions.autoFitCycles) fitCycles()
      unwatch = watch(
        () => [timelineOptions.instructions, timelineOptions.cycles, timelineOptions.critical,
               timelineOptions.showPorts, timelineOptions.showCache, programHasStores.value, timelineOptions.showText,
               timelineOptions.expandPorts, timelineOptions.expandCache, timelineOptions.expandFill, timelineOptions.expandWrite,
               timelineOptions.expandMemory, timelineOptions.zoom,
               timelineOptions.canvasScale, timelineOptions.canvasOffsetX, timelineOptions.canvasOffsetY ],
            ([, newCycles], [, oldCycles]) => {
              if (!timelineCanvas.value || !timeline.value) return
              scheduleDraw(newCycles,oldCycles)
              saveOptions()
            }
          )
      console.log('📈🎯 Timeline Component mounted')
    })
  })
  onBeforeUnmount(() => {
    simState.timelineCriticalPathEnabled = false
    simState.timelineCriticalPathPercentages = null
    if (unwatch) {
      unwatch();
      unwatch = null;
    }
  })

  onUnmounted(() => {
    window.removeEventListener('resize', onResizeFit)
    window.removeEventListener('keydown', onKeyDown)
    resetSharedHighlights()          // (the Program panel goes back to its own view)
    if (cleanupHandleTimeline) {
      cleanupHandleTimeline()
      cleanupHandleTimeline = null
    }
    console.log('📈👋 Timeline Component unMounted')
  })

/* ------------------------------------------------------------------
* UI actions
* ------------------------------------------------------------------ */

  function toggleCritical()  { timelineOptions.critical = !timelineOptions.critical }

  function getPortUsage(timeline) {
    const inferredUsagePorts = {};
    const usageInstr = Array.from({ length: timeline.cycles }, () => []);
    const recordedPortOwners = timeline.resource_usage?.port_owners
    timeline.portUsageInstrByPort = recordedPortOwners

    for (const [rowIdx, [, , startCycle, port, states, , , flags]] of timeline.instructions.entries()) {
      const Index = states.indexOf("E");             // execution (loads and stores too)
      if (Index < 0 && (flags?.wrong || flags?.eliminated)) continue   // squashed before executing, or a copy done by the renaming
      if (Index < 0) alert(t('Timeline problem: all instructions must traverse an E state'));
      const cycle = startCycle + Index;

      // Verificar que cycle esté dentro del rango
      if (cycle >= 0 && cycle < timeline.cycles) {
        if (!recordedPortOwners)
          usageInstr[cycle].push(rowIdx);
        (inferredUsagePorts[port] ??= []).push(cycle);
      } else {
        console.warn(`Cycle ${cycle} fuera de rango (0-${timeline.cycles-1}) para instrucción ${rowIdx}`);
      }
    }
    if (recordedPortOwners) {
      for (const cycles of Object.values(recordedPortOwners)) {
        cycles.forEach((rows, cycle) => {
          usageInstr[cycle].push(...rows)
        })
      }
    }

    const recordedPortUsage = timeline.resource_usage?.ports ?? {}
    const configuredPorts = Object.keys(simState.simulatedProcess?.ports ?? {})
    const allPorts = new Set([
      ...configuredPorts,
      ...Object.keys(recordedPortUsage),
      ...Object.keys(inferredUsagePorts)
    ])
    const usagePorts = {}
    for (const port of allPorts) {
      const cycles = recordedPortUsage[port]
      usagePorts[port] = Array.isArray(cycles)
        ? cycles.flatMap((used, cycle) => used ? [cycle] : [])
        : (inferredUsagePorts[port] ?? [])
    }
    timeline.portUsagePorts = usagePorts
    timeline.portUsageInstr = usageInstr
    timeline.resourcePortIds = [...allPorts].sort((a, b) => Number(a) - Number(b))
  }

  function addCanvasWrapper () {
    const wrapper = document.getElementById("canvas-container")

    const observer = new ResizeObserver(() => {
      toggleCritical()  // forces watcher to re-draw canvas
      toggleCritical()  // forces watcher to re-draw canvas
    })

    observer.observe(wrapper)

    const canvas = timelineCanvas.value
    canvas.addEventListener("click", onClick)
    canvas.addEventListener("dblclick", onDoubleClick)
    wrapper.addEventListener("mousedown", (e) => { downX = e.clientX; downY = e.clientY })
    wrapper.addEventListener("mousemove", onMouseMove)
    wrapper.addEventListener("mouseleave", onMouseLeave)
    wrapper.addEventListener("wheel", onWheel, { passive: false })
    window.addEventListener("mouseup", onMinimapUp)
  }

/* ------------------------------------------------------------------
 * CANVAS: DRAW timeline
 * ------------------------------------------------------------------ */
  const hoverInfo        = ref(null)
  const selectedCell     = ref(null)
  const interactiveCells = []
  let totalCycles = 0
  let totalInstr  = 0
  let cellW       = 14
  let labelW      = 40
  let cellH       = 20
  let resourceRowCount = 0
  let padX        = 10
  let padY        = 10
  let fontSize    = 14
  let fontXOffset = 2
  let fontYOffset = 3
  let rafPending  = false
  let visibleCriticalPath = null

  // Tooltips of the cells are built when drawing: redrawn in the new language
  watch(locale, () => { if (timeline.value && timelineCanvas.value) scheduleDraw(timelineOptions.cycles, timelineOptions.cycles) })

  function scheduleDraw(cycles, oldCycles) {
    if (rafPending) return
    rafPending = true

    requestAnimationFrame(() => {
      rafPending = false
      if (!timeline.value) return          // cleared meanwhile (another view: a new timeline is coming)
      try {
        drawTimeline(cycles, oldCycles)
        drawSelectedCell()
        present()
        refocusPinned()
        applyPendingFocus()
      } catch (e) {
        console.error('📈❌ Failed to draw the timeline:', e)
        timelineError.value = t('The timeline could not be drawn: {e}', { e: e.message })
      }
    })
  }

  // ---- The window of the timeline: fixed rows (cycles and resources) at the top, fixed first
  // column (the instructions) at the left. The rows of the instructions move up and down (wheel:
  // one row; Page Up / Page Down: one iteration; arrows: one row), and the cycles follow them: the
  // first visible row starts at the left. A minimap at the right shows the whole timeline. ----
  const MINIMAP_W  = 64
  const worldCanvas  = document.createElement('canvas')
  const worldOverlay = document.createElement('canvas')
  const minimapCanvas = ref(null)
  const scrollRow = ref(0)            // first visible row of instructions (a position in shownRows)
  // The rows of instructions drawn, in order (the compact view shows only some instructions of the
  // program), and the position of each row among them (-1: not drawn)
  let shownRows = []                 // (-1: a band of the ROB, critical path only: see gapBands)
  let moreRowsBelow = false          // "timeline:iterations=N": rows not shown under them (a row ⋮)
  let slotOfRow = []
  let bottomApplied = null           // (the row of timeline:bottomRow already shown at the bottom)
  let criticalLinksOfRow = null       // critical path only: the link into each row (see criticalLinks)
  let gapBands = new Map()            // critical path only: slot -> instructions between two rows (ROB)
  const criticalOnlyView = () => isCompact() && !!simState.timelineCriticalOnly
  // PREFETCH (compact view): what each PREFETCH did, and the LOAD that used its block (RVCAT records
  // them: sw_prefetch). { ofPrefetch: row -> { outcome, load }, ofLoad: LOAD row -> { pf, kind },
  // critical: the LOADs of the critical path, added: the PREFETCH rows added to the critical path only }
  let prefetchInfo = null
  const prefetchView = () => isCompact() && prefetchOn.value
  const rowTop = (row) => (slotOfRow[row] >= 0 ? padY + (slotOfRow[row] + resourceRowCount + 1) * cellH : null)
  let view = { scrollX: 0, scrollY: 0, topH: 0, worldTopH: 0, leftW: 0, w: 0, h: 0, gap: 0, sel: null }   // gap: see present
  // (sel: the row and the column of the cursor, larger: { col, slot, ex, ey }, see cursorOf)
  // (topH: the height of the fixed rows on the screen; worldTopH: in the world, where every row is whole)

  const visibleRowCount = () => Math.max(1, Math.floor((view.h - view.topH) / cellH))

  // ---- The rows of the resources take at most RES_FRACTION of the height of the panel. Each
  // folded group (and MM, SB) takes one row; the rows of the unfolded groups (ports, cache lines,
  // fill and write buffers) share the rest: each group gets as many rows as it needs, up to an equal
  // share (the share that a small group does not use goes to the others). A group that does not fit
  // shows a window of full rows, and the rest of its rows above and below compressed into thin strips
  // (only their colours). The window follows the pinned cell, and the rows related to the pointed
  // instruction (after 300 ms); the wheel over the group moves it, and a click on a strip centres it.
  const RES_FRACTION = 0.5
  const groupWindow = {}             // group -> first row of its window (a position among its rows)
  let groupOfRow = []                // resourceLayout index -> its group (unfolded member), or null
  let groupRows = new Map()          // group -> the resourceLayout indices of its rows
  let groupPlans = new Map()         // group -> { from, to, rows } (only the groups with compressed rows)
  let topSegments = []               // [{ sy, sh, wy, wh, ri, group, compressed }]: screen <-> world
  function computeGroups() {
    groupOfRow = resourceLayout.map(() => null)
    groupRows = new Map()
    resourceLayout.forEach((r, ri) => {
      const summary = resourceLayout.find(x => x.summary && x !== r && x.members?.includes(r))
      if (!summary) return
      groupOfRow[ri] = summary.summary
      if (!groupRows.has(summary.summary)) groupRows.set(summary.summary, [])
      groupRows.get(summary.summary).push(ri)
    })
  }
  function computeTopLayout() {
    const headH = padY + cellH
    const segs = [{ sy: 0, sh: headH, wy: 0, wh: headH, ri: -1, group: null, compressed: false }]
    const members = [...groupRows.values()].reduce((n, rows) => n + rows.length, 0)
    const budget = Math.max(0, Math.floor((view.h * RES_FRACTION) / cellH) - 1)
    let avail = Math.max(0, budget - (resourceRowCount - members))
    const alloc = new Map()
    const order = [...groupRows].sort((a, b) => a[1].length - b[1].length)
    order.forEach(([key, rows], i) => {
      const a = Math.min(rows.length, Math.floor(avail / (order.length - i)))
      alloc.set(key, a)
      avail -= a
    })
    groupPlans = new Map()
    const strips = new Map()
    for (const [key, rows] of groupRows) {
      const a = alloc.get(key), n = rows.length
      if (a >= n) continue
      const full = Math.min(n, Math.max(2, a - 1))
      const from = Math.min(Math.max(0, groupWindow[key] ?? 0), n - full)
      groupWindow[key] = from
      groupPlans.set(key, { from, to: from + full, rows })
      strips.set(key, Math.max(2, Math.min(Math.floor(cellH / 3), Math.floor((Math.max(0, a - full) * cellH) / (n - full)))))
    }
    let sy = headH
    resourceLayout.forEach((r, ri) => {
      const key = groupOfRow[ri], plan = key ? groupPlans.get(key) : null
      const j = plan ? plan.rows.indexOf(ri) : -1
      const compressed = !!plan && (j < plan.from || j >= plan.to)
      const sh = compressed ? strips.get(key) : cellH
      segs.push({ sy, sh, wy: padY + (ri + 1) * cellH, wh: cellH, ri, group: key, compressed })
      sy += sh
    })
    topSegments = segs
    return sy
  }
  const segmentAt = (sy) => (sy < view.topH ? topSegments.find(s => sy >= s.sy && sy < s.sy + s.sh) ?? null : null)
  // the window of a group shows its row ri (centred, or moved just enough)
  function showResourceRow(ri, centre = false) {
    const key = groupOfRow[ri], plan = key ? groupPlans.get(key) : null
    if (!plan) return false
    const j = plan.rows.indexOf(ri), full = plan.to - plan.from
    if (!centre && j >= plan.from && j < plan.to) return false
    groupWindow[key] = centre ? j - Math.floor((full - 1) / 2) : (j < plan.from ? j : j - full + 1)
    return true
  }
  // Rows of the resources marked by the last highlights (see markRect), and the follow: at once for
  // the pinned cell, after 300 ms for the cells pointed in the rows of the instructions
  let markedResRows = new Set()
  let followTimer = null
  function followMarked() {
    let moved = false
    const sel = selectedCell.value
    const pinnedRi = sel && Number.isInteger(sel.resourceIndex) ? sel.resourceIndex : null
    if (pinnedRi !== null) moved = showResourceRow(pinnedRi) || moved
    const byGroup = new Map()
    for (const ri of markedResRows) {
      const key = groupOfRow[ri]
      if (!key || !groupPlans.has(key) || (pinnedRi !== null && groupOfRow[pinnedRi] === key)) continue
      if (!byGroup.has(key)) byGroup.set(key, [])
      byGroup.get(key).push(ri)
    }
    for (const rows of byGroup.values()) {
      const plan = groupPlans.get(groupOfRow[rows[0]])
      if (rows.some(ri => { const j = plan.rows.indexOf(ri); return j >= plan.from && j < plan.to })) continue
      moved = showResourceRow(Math.min(...rows)) || moved
    }
    return moved
  }
  function scheduleFollow(now) {
    clearTimeout(followTimer)
    if (now) { if (followMarked()) present(); return }
    followTimer = setTimeout(() => { if (followMarked()) present() }, 300)
  }
  function maxScrollRow() {
    return Math.max(0, shownRows.length - visibleRowCount() + 1)
  }
  function present() {
    const canvas = timelineCanvas.value, overlay = overlayCanvas.value
    const wrapper = canvas?.parentElement
    if (!canvas || !overlay || !wrapper || !timeline.value) return
    let w = Math.max(50, wrapper.clientWidth - minimapW())
    const h = Math.max(50, wrapper.clientHeight)
    // a lesson can end the timeline at a fraction of the window (its cards are at the right)
    const fraction = simState.lesson ? Number(simState.timelineLesson?.width) : 0
    if (fraction > 0 && fraction <= 1)
      w = Math.max(200, Math.min(w, window.innerWidth * fraction - wrapper.getBoundingClientRect().left))
    view.w = w
    view.h = h
    view.worldTopH = padY + (resourceRowCount + 1) * cellH
    view.topH  = computeTopLayout()
    view.leftW = padX + labelW
    // a lesson can scroll the rows so that one of them is the last one seen (timeline:bottomRow=ROW), once
    const bottomRow = simState.lesson ? Number(simState.timelineLesson?.bottomRow) : NaN
    if (bottomRow >= 0 && bottomApplied !== bottomRow && slotOfRow[bottomRow] >= 0) {
      scrollRow.value = slotOfRow[bottomRow] - visibleRowCount() + 1
      bottomApplied = bottomRow
    }
    scrollRow.value = Math.min(Math.max(0, scrollRow.value), maxScrollRow())
    view.scrollY = scrollRow.value * cellH
    // the cycles follow the rows: the first visible row is dispatched near the left border
    const first = timeline.value.instructions?.[shownRows.slice(scrollRow.value).find(r => r >= 0)]
    const worldW = worldCanvas.width
    const startCycle = first ? Math.max(0, first[2] - 2) : 0
    let scrollX = startCycle * cellW
    // a pinned cell moved with the arrows stays in view: the cycles do not move while it is between
    // the third visible column and the third from the end; beyond them, they move just enough to keep
    // it there. Within these limits, they move to show the cells of the instructions related to it
    const sel = selectedCell.value
    if (keepSelectionInView && sel && sel.colIdx >= 0 && (['resource-cycle', 'cycle-header'].includes(sel.cellType) || (!sel.cellType &&
        slotOfRow[sel.rowIdx] >= scrollRow.value && slotOfRow[sel.rowIdx] < scrollRow.value + visibleRowCount()))) {
      const bodyW = w - (padX + labelW)
      const MARGIN = 2 * cellW                                 // two columns before / after the cursor
      const x0 = sel.colIdx * cellW, x1 = x0 + cellW
      const minX = x1 + MARGIN - bodyW, maxX = x0 - MARGIN      // the positions that keep the cursor inside
      scrollX = view.scrollX                                    // (the cycles stay where they were)
      const cols = sel.cellType || stepView.value ? [] : relatedCols(sel)
      if (cols.length) {                                        // the related cells, if they fit with the cursor
        const lo = Math.min(...cols) * cellW, hi = (Math.max(...cols) + 1) * cellW
        if (lo < scrollX) scrollX = lo - cellW
        if (hi > scrollX + bodyW) scrollX = hi - bodyW + cellW
      }
      scrollX = Math.min(Math.max(scrollX, minX), maxX)
    }
    const cursor = cursorOf(), slot = cursor ? slotOfRow[cursor.row] : -1
    const extra = (size) => Math.round(size * (CURSOR_SCALE - 1))
    scrollX = Math.max(0, Math.min(scrollX, worldW + (cursor ? extra(cellW) : 0) - w))
    view.scrollX = scrollX
    const inX = cursor && cursor.col >= 0 && cursor.col * cellW >= scrollX - 1 && (cursor.col + 1) * cellW <= scrollX + w - view.leftW
    const inY = slot >= scrollRow.value && (slot - scrollRow.value + 1) * cellH <= h - view.topH
    // (the cursor in the first column: that column is wider by the extra width of the band of the
    // cursor, so the cells after the first cycle do not move when the cursor goes from one to the other)
    view.gap = cursor && cursor.col < 0 && slot >= 0 ? extra(cellW) : 0
    view.sel = cursor && inY ? { slot, ey: extra(cellH), col: inX ? cursor.col : -1, ex: inX ? extra(cellW) : 0 } : null
    for (const [target, source] of [[canvas, worldCanvas], [overlay, worldOverlay]]) {
      if (target.width !== w || target.height !== h) {
        target.width = w
        target.height = h
        target.style.width = `${w}px`
        target.style.height = `${h}px`
      }
      const c = target.getContext('2d')
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, w, h)
      if (!source.width || !source.height) continue
      const { scrollX, scrollY, topH, worldTopH, leftW, gap } = view
      // (a part of the world, scaled to dw × dh: the compressed rows are thinner)
      const blit = (sx, sy, sw, sh, dx, dy, dw = sw, dh = sh) => {
        const cw = Math.min(sw, source.width - sx), ch = Math.min(sh, source.height - sy)
        if (cw > 0 && ch > 0) c.drawImage(source, sx, sy, cw, ch, dx, dy, dw * cw / sw, dh * ch / sh)
      }
      // (each axis in parts: before the band of the cursor, the band, and after it)
      const parts = (from, to, origin, band) => {             // [position in the world, size, on the screen, size]
        if (!band) return [[origin, to - from, from, to - from]]
        const [b, size, ext] = band, at = (p) => origin + p - from
        return [[origin, b - from, from, b - from], [at(b), size, b, size + ext],
                [at(b + size), to - b - size - ext, b + size + ext, to - b - size - ext]].filter(p => p[1] > 0)
      }
      const xs = parts(leftW + gap, w, leftW + scrollX, bandX()), ys = parts(topH, h, worldTopH + scrollY, bandY())
      for (const [wy, wh, dy, dh] of ys) {
        for (const [wx, ww, dx, dw] of xs) blit(wx, wy, ww, wh, dx, dy, dw, dh)                 // instructions × cycles
        blit(0, wy, leftW, wh, 0, dy, leftW, dh)                                                // first column
      }
      for (const sg of topSegments) {                                                          // cycles and resources
        for (const [wx, ww, dx, dw] of xs) blit(wx, sg.wy, ww, sg.wh, dx, sg.sy, dw, sg.sh)
        if (!sg.compressed || target !== canvas) blit(0, sg.wy, leftW, sg.wh, 0, sg.sy, leftW, sg.sh)
      }
      if (target === canvas) { drawReveal(c); drawRowMarks(c); drawColMarks(c); drawMarks(c); drawSpans(c); drawCursor(c); drawCompressedLabels(c) }
      if (target === canvas) {         // the borders of the fixed parts
        c.strokeStyle = '#7a8aa3'
        c.lineWidth = 2
        c.beginPath()
        c.moveTo(0, topH); c.lineTo(w, topH)
        c.moveTo(leftW + gap, 0); c.lineTo(leftW + gap, h)
        c.stroke()
      }
      if (target === overlay) { drawLabelFocus(c); drawHint(c) }
    }
    drawMinimap()
  }
  // The first column of the compressed rows: a grey band per run, with the number of rows
  // A lesson shows the cycles one after another ("walk" of a stop of its guide, CardGuide.vue): the letters
  // after the cycle "reveal" are not there yet (nor, in that cycle, the ones of the rows under its "cursor"). "brace=7-35":
  // a brace under the rows, with the number of cycles that it embraces
  const BRACE_H = 2.2            // (in rows)
  function hiddenByLesson(cell) {
    const { reveal, cursor } = (simState.lesson && simState.timelineLesson) || {}
    return Number.isFinite(reveal) && (cell.colIdx > reveal || (cell.colIdx === reveal && !!cursor && cell.rowIdx > cursor.row))
  }
  // The larger row and column of the cursor: their letters are written again (the image of a cell, stretched,
  // is blurred), and its cell is the only one with a strong colour
  function drawCursor(c) {
    const cursor = view.sel ? cursorOf() : null
    if (!cursor) return
    const letter = (cell) => (cell.shown === '.' ? '·' : cell.shown)
    const write = (text, { x, y, w, h }, scale, ink, bold = false) => {
      c.font = `${bold ? 'bold ' : ''}${Math.round(fontSize * scale)}px monospace`
      c.fillStyle = ink
      c.fillText(text, x + w / 2, y + h / 2 + 1)
    }
    const bx = bandX(), by = bandY()
    c.save()
    c.beginPath()
    c.rect(view.leftW - 10, 0, view.w - view.leftW + 10, view.h)
    c.clip()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    for (const cell of interactiveCells) {
      if (cell.cellType || cell.colIdx < 0 || cell.rowIdx < 0 || (cell.rowIdx !== cursor.row && cell.colIdx !== cursor.col)) continue
      const r = screenRect(cell)
      if (r.y < view.topH - 1 || r.y > view.h || r.x < view.leftW - 1) continue
      c.fillStyle = cell.bg
      c.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2)
      if (!hiddenByLesson(cell)) write(letter(cell), r, cell.rowIdx === cursor.row ? 1.25 : 1, cell.ink, cell.rowIdx === cursor.row)
    }
    c.fillStyle = 'rgba(255, 193, 7, 0.25)'
    const right = screenX(view.leftW + totalCycles * cellW), bottom = screenY(view.worldTopH + shownRows.length * cellH)
    c.fillRect(view.leftW, by[0], right - view.leftW, by[1] + by[2])
    if (bx) {
      c.fillRect(bx[0], view.topH, bx[1] + bx[2], bottom - view.topH)
      const cell = instrCell(cursor.row, cursor.col), box = { x: bx[0], y: by[0], w: bx[1] + bx[2], h: by[1] + by[2] }
      c.fillStyle = '#ffb300'
      c.fillRect(box.x, box.y, box.w, box.h)
      if (cell) write(letter(cell), box, 1.5, cell.ink, true)
      c.strokeStyle = '#d84300'
      c.lineWidth = 3
      c.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1)
      // the number of its cycle, whole
      c.font = `bold ${Math.round(fontSize * 1.15)}px monospace`
      const w = Math.max(box.w, c.measureText(String(cursor.col)).width + 6)
      const head = { x: box.x + box.w / 2 - w / 2, y: padY, w, h: cellH }
      c.fillStyle = '#fff3c4'
      c.strokeStyle = '#c79100'
      c.lineWidth = 1.5
      c.fillRect(head.x, head.y, head.w, head.h)
      c.strokeRect(head.x, head.y, head.w, head.h)
      write(String(cursor.col), head, 1.15, '#000', true)
    }
    c.restore()
  }
  // The only relation drawn for the pinned cell: a thin arrow, from the result to the instruction that uses it
  function drawHint(c) {
    const cell = selectedCell.value, hint = view.sel?.col >= 0 && !stepView.value ? hintOf(cell) : null
    const other = hint ? instrCell(hint.row, hint.col) : null
    if (!other) return
    const o = screenRect(other), me = screenRect(cell), [a, b] = hint.kind === 'consumer' ? [me, o] : [o, me]
    c.save()
    c.beginPath()
    c.rect(view.leftW - 12, view.topH, view.w, view.h)
    c.clip()
    c.strokeStyle = c.fillStyle = COLORS[hint.kind][1]
    c.lineWidth = 1.5
    c.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2)
    const same = b.x < a.x + a.w - 1                           // in the same cycle (or before): an arc at their left
    const x1 = same ? a.x : a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2
    const bend = same ? cellW * 1.1 : Math.max(10, (x2 - x1) / 2)
    c.beginPath()
    c.moveTo(x1, y1)
    c.bezierCurveTo(same ? x1 - bend : x1 + bend, y1, x2 - bend, y2, x2, y2)
    c.stroke()
    c.beginPath()
    c.moveTo(x2, y2); c.lineTo(x2 - 7, y2 - 4); c.lineTo(x2 - 7, y2 + 4)
    c.closePath()
    c.fill()
    c.restore()
  }
  function drawReveal(c) {
    const lesson = simState.lesson ? simState.timelineLesson : null
    if (!lesson || isCompact()) return
    const X = (col) => screenX(view.leftW + col * cellW)
    for (const cell of interactiveCells) {
      if (cell.cellType || cell.colIdx < 0 || !hiddenByLesson(cell)) continue
      const { x, y, w, h } = screenRect(cell)
      if (y < view.topH - 1) continue
      c.fillStyle = cell.bg
      c.fillRect(x + 1, y + 1, w - 2, h - 2)
    }
    const [from, to] = String(lesson.brace ?? '').split('-').map(Number)
    if (!lesson.brace || !(to >= from)) return
    const x0 = X(from), x1 = X(to + 1), mid = (x0 + x1) / 2, d = cellH * 0.35
    const y = screenY(Math.max(...interactiveCells.filter(k => !k.cellType && k.rowIdx >= 0).map(k => k.y)) + cellH) + 6
    c.save()
    c.strokeStyle = c.fillStyle = '#c62828'
    c.lineWidth = 2.5
    c.beginPath()
    c.moveTo(x0, y); c.quadraticCurveTo(x0, y + d, x0 + d, y + d); c.lineTo(mid - d, y + d)
    c.quadraticCurveTo(mid, y + d, mid, y + 2 * d); c.quadraticCurveTo(mid, y + d, mid + d, y + d)
    c.lineTo(x1 - d, y + d); c.quadraticCurveTo(x1, y + d, x1, y)
    c.stroke()
    c.font = `bold ${Math.round(cellH * 0.8)}px sans-serif`
    c.textAlign = 'center'
    c.textBaseline = 'top'
    c.fillText(t('{n} cycles', { n: to - from + 1 }), mid, y + 2 * d + 4)
    c.restore()
  }
  // "timeline:spans=2-9/0,3-13/1,10-13/+": under the rows (and the row ⋮), a line for each span of cycles, with an
  // arrow at each end and its length (/0: "Iteration 0: 8 cycles"; /+: "+4 cycles"); dashed lines go up from its
  // ends to the header, and the overlap of two consecutive iterations is shaded
  // "timeline:marks=19:16-17,17:14-15": those cells (ROW:FROM-TO) marked in red, e.g. the E of a path of dependences
  function drawMarks(c) {
    const lesson = simState.lesson ? simState.timelineLesson : null
    if (!lesson?.marks || isCompact()) return
    const marks = String(lesson.marks).split(',').map(s => {
      const [row, range = ''] = s.split(':'), [from, to = from] = range.split('-').map(Number)
      return { row: Number(row), from, to }
    }).filter(m => Number.isInteger(m.row) && m.to >= m.from)
    c.save()
    for (const m of marks) {
      const rs = interactiveCells.filter(k => !k.cellType && k.rowIdx === m.row && k.colIdx >= m.from && k.colIdx <= m.to)
        .map(screenRect).filter(r => r.y >= view.topH - 1 && r.y + r.h <= view.h + 1)
      if (!rs.length) continue
      const x0 = Math.min(...rs.map(r => r.x)), x1 = Math.max(...rs.map(r => r.x + r.w)), y = rs[0].y, h = rs[0].h
      c.fillStyle = 'rgba(229, 57, 53, 0.3)'
      c.fillRect(x0, y, x1 - x0, h)
      c.strokeStyle = '#c62828'
      c.lineWidth = 2.5
      c.strokeRect(x0 + 1, y + 1, x1 - x0 - 2, h - 2)
    }
    c.restore()
  }
  // "timeline:rows=2-5,17": those rows of instructions emphasised (a band across the row and its first column
  // framed), e.g. the rows that a question asks about
  function drawRowMarks(c) {
    const lesson = simState.lesson ? simState.timelineLesson : null
    if (!lesson?.rows || isCompact()) return
    const rows = new Set()
    for (const s of String(lesson.rows).split(',')) {
      const [from, to = from] = s.split('-').map(Number)
      if (Number.isInteger(from) && Number.isInteger(to)) for (let r = from; r <= to; r++) rows.add(r)
    }
    // the rows seen, each with its band (up to its last cell drawn); the rows together, in one frame
    const seen = []
    for (const r of [...rows].sort((x, y) => x - y)) {
      const label = interactiveCells.find(k => !k.cellType && k.rowIdx === r && k.colIdx === -1)
      if (!label) continue
      const rect = screenRect(label)
      if (rect.y < view.topH - 1 || rect.y + rect.h > view.h + 1) continue
      const ends = interactiveCells.filter(k => !k.cellType && k.rowIdx === r && k.colIdx >= 0).map(k => screenRect(k)).map(q => q.x + q.w)
      seen.push({ ...rect, right: Math.min(view.w, Math.max(rect.x + rect.w, ...ends)) })
    }
    c.save()
    for (const q of seen) {
      c.fillStyle = 'rgba(255, 179, 0, 0.25)'
      c.fillRect(q.x, q.y, q.right - q.x, q.h)
      c.fillStyle = 'rgba(255, 179, 0, 0.3)'
      c.fillRect(q.x, q.y, q.w, q.h)
    }
    c.strokeStyle = '#e65100'
    c.lineWidth = 2.5
    for (let i = 0; i < seen.length;) {
      let j = i
      while (j + 1 < seen.length && Math.abs(seen[j + 1].y - (seen[j].y + seen[j].h)) < 2) j++
      const x0 = seen[i].x, x1 = Math.max(...seen.slice(i, j + 1).map(q => q.right))
      c.strokeRect(x0 + 1.5, seen[i].y + 1, x1 - x0 - 3, seen[j].y + seen[j].h - seen[i].y - 2)
      i = j + 1
    }
    c.restore()
  }
  // "timeline:cols=5,8-9": those cycles emphasised (a band down the column, from its number to the last row)
  function drawColMarks(c) {
    const lesson = simState.lesson ? simState.timelineLesson : null
    if (!lesson?.cols || isCompact()) return
    const rows = interactiveCells.filter(k => !k.cellType && k.rowIdx >= 0 && k.colIdx === -1).map(screenRect)
    if (!rows.length) return
    const bottom = Math.min(view.h, Math.max(...rows.map(r => r.y + r.h)))
    c.save()
    for (const s of String(lesson.cols).split(',')) {
      const [from, to = from] = s.split('-').map(Number)
      if (!Number.isInteger(from) || !(to >= from)) continue
      const x0 = screenX(view.leftW + from * cellW), x1 = screenX(view.leftW + (to + 1) * cellW)
      if (x1 <= view.leftW + (view.gap ?? 0) || x0 >= view.w) continue
      c.fillStyle = 'rgba(255, 179, 0, 0.25)'
      c.fillRect(x0, 0, x1 - x0, bottom)
      c.strokeStyle = '#e65100'
      c.lineWidth = 2.5
      c.strokeRect(x0 + 1, 1, x1 - x0 - 2, bottom - 2)
    }
    c.restore()
  }
  const SPAN_COLORS = ['#1a4fb3', '#2e7d32', '#6a1b9a']
  function drawSpans(c) {
    const lesson = simState.lesson ? simState.timelineLesson : null
    if (!lesson?.spans || isCompact()) return
    const spans = String(lesson.spans).split(',').map(s => {
      const [range, kind = ''] = s.split('/'), [from, to] = range.split('-').map(Number)
      return { from, to, kind: kind.trim() }
    }).filter(s => s.to >= s.from)
    if (!spans.length) return
    const X = (col) => screenX(view.leftW + col * cellW)
    const rows = interactiveCells.filter(k => !k.cellType && k.rowIdx >= 0)
    if (!rows.length) return
    const bottom = screenY(Math.max(...rows.map(k => k.y)) + cellH) + (moreRowsBelow ? cellH : 0)
    const gapY = Math.max(24, Math.min(cellH * 1.05, (view.h - bottom - 6) / spans.length))
    const ys = spans.map((_, i) => bottom + gapY * (i + 0.55))
    const color = (s, i) => s.kind === '+' ? '#c62828' : SPAN_COLORS[i % SPAN_COLORS.length]
    const labels = []
    c.save()
    for (let i = 1; i < spans.length; i++) {         // the overlap of two iterations
      const a = spans[i - 1], b = spans[i]
      if (!/^\d+$/.test(a.kind) || !/^\d+$/.test(b.kind)) continue
      const from = Math.max(a.from, b.from), to = Math.min(a.to, b.to)
      if (to < from) continue
      c.fillStyle = 'rgba(255, 152, 0, 0.22)'
      c.fillRect(X(from), ys[i - 1], X(to + 1) - X(from), ys[i] - ys[i - 1])
    }
    spans.forEach((s, i) => {
      const x0 = X(s.from), x1 = X(s.to + 1), y = ys[i], col = color(s, i), head = Math.min(9, (x1 - x0) / 3)
      c.strokeStyle = c.fillStyle = col
      c.globalAlpha = 0.55
      c.lineWidth = 1.5
      c.setLineDash([4, 4])
      c.beginPath()
      for (const x of [x0, x1]) { c.moveTo(x, view.topH); c.lineTo(x, y) }
      c.stroke()
      c.setLineDash([])
      c.globalAlpha = 1
      c.lineWidth = 2.5
      c.beginPath()
      c.moveTo(x0, y); c.lineTo(x1, y)
      c.moveTo(x0, y - 7); c.lineTo(x0, y + 7)
      c.moveTo(x1, y - 7); c.lineTo(x1, y + 7)
      c.stroke()
      c.beginPath()
      c.moveTo(x0, y); c.lineTo(x0 + head, y - head * 0.55); c.lineTo(x0 + head, y + head * 0.55); c.closePath()
      c.moveTo(x1, y); c.lineTo(x1 - head, y - head * 0.55); c.lineTo(x1 - head, y + head * 0.55); c.closePath()
      c.fill()
      const n = s.to - s.from + 1
      const text = s.kind === '+' ? t('+{n} cycles', { n }) : /^\d+$/.test(s.kind) ? t('Iteration {i}: {n} cycles', { i: s.kind, n }) : t('{n} cycles', { n })
      c.font = `bold ${Math.round(Math.min(cellH * 0.62, gapY * 0.62))}px sans-serif`
      c.textAlign = 'left'
      c.textBaseline = 'middle'
      labels.push({ text, x: x1 + 10, y, col, font: c.font })
    })
    for (const l of labels) {               // (over the dashed lines)
      c.font = l.font
      const w = c.measureText(l.text).width, h = gapY * 0.8
      c.fillStyle = 'white'
      c.fillRect(l.x - 4, l.y - h / 2, w + 8, h)
      c.fillStyle = l.col
      c.fillText(l.text, l.x, l.y)
    }
    c.restore()
  }
  function drawCompressedLabels(c) {
    c.save()
    let run = null
    const flush = () => {
      if (!run) return
      c.fillStyle = '#e3e8ef'
      c.fillRect(padX, run.y, labelW, run.h)
      c.strokeStyle = '#b8c2cf'
      c.strokeRect(padX + 0.5, run.y + 0.5, labelW - 1, run.h - 1)
      if (run.h >= 8) {
        c.fillStyle = '#4a5568'
        c.font = `${Math.max(8, Math.min(fontSize - 2, run.h - 1))}px sans-serif`
        c.textBaseline = 'middle'
        c.fillText(`⋯ ${run.n}`, padX + fontXOffset + 2, run.y + run.h / 2)
      }
      run = null
    }
    for (const sg of topSegments) {
      if (sg.compressed && run && run.group === sg.group && run.y + run.h === sg.sy) { run.h += sg.sh; run.n++ }
      else { flush(); if (sg.compressed) run = { y: sg.sy, h: sg.sh, n: 1, group: sg.group } }
    }
    flush()
    c.restore()
  }
  // The instruction of the row pointed or pinned: its first cell, enlarged (like the cycle of the
  // header), with the iteration, the call of the loop (repetitions) and the text. It is drawn on the
  // visible canvas: it can be wider than the first column
  let labelFocusRow = null
  // The identifier of a row: [iteration,instruction](repetition), the iteration counted in its call
  // of the loop (from 0 in each repetition); the repetition, only with repetitions (from 0)
  let localIterOfRow = []
  // A program with labels: the iteration of each loop around the instruction (timeline.paths), and a
  // number for each row that changes with them (the colours of the iterations, and the jumps)
  let iterKeys = null
  const iterKey = (row) => iterKeys?.[row] ?? timeline.value?.instructions?.[row]?.[0]
  function instrId(row) {
    const r = timeline.value?.instructions?.[row]
    if (!r) return `#${row}`
    if (iterKeys) {
      const path = pathText(timeline.value.paths[row])
      return path ? `[${path},${r[1]}]` : `[${r[1]}]`
    }
    const rep = r[7]?.rep
    const call = Number.isFinite(rep) && (simState.simulatedProcess?.rep ?? 1) > 1 ? `(${rep})` : ''
    return `[${localIterOfRow[row] ?? r[0]},${r[1]}]${call}`
  }
  // the enlarged first cell: the text of the instruction (detailed view) or its identifier (compact
  // view); the other one goes at the start of the status line
  function rowLabelText(row) {
    if (isCompact()) return instrId(row)
    return interactiveCells.find(c => !c.cellType && c.rowIdx === row && c.colIdx === -1)?.instructionText ?? ''
  }
  function drawLabelFocus(c) {
    const row = labelFocusRow ?? cursorOf()?.row ?? null       // (or the cursor of the guide of a lesson)
    if (row === null || slotOfRow[row] === undefined || slotOfRow[row] < 0) return
    const y = screenY(rowTop(row)), h = screenY(rowTop(row) + cellH) - y
    if (y < view.topH || y > view.h - h) return
    const text = rowLabelText(row)
    c.save()
    c.font = `bold ${fontSize}px monospace`
    c.textBaseline = 'top'
    // (as wide as the first column: the timeline does not move; a long text is cut with …)
    const w = labelW + (view.gap ?? 0)
    let shown = text
    while (shown.length > 1 && c.measureText(shown).width > w - 8) shown = shown.slice(0, -2) + '…'
    c.fillStyle = '#fff3c4'
    c.strokeStyle = '#c79100'
    c.lineWidth = 1.5
    c.fillRect(padX, y, w, h)
    c.strokeRect(padX, y, w, h)
    c.fillStyle = '#000'
    c.fillText(shown, padX + 4, y + fontYOffset + (h - cellH) / 2)
    c.restore()
  }

  // screen point (in the visible canvas) -> point of the world
  // ---- The cursor: the row and the column of the pinned cell (or the one of the guide of a lesson) are larger.
  // The others keep their size: when the cursor moves, they do not move ----
  const CURSOR_SCALE = 1.5
  function cursorOf() {
    if (isCompact()) return null
    const cell = selectedCell.value
    if (cell) return cell.cellType || cell.rowIdx < 0 ? null : { row: cell.rowIdx, col: cell.colIdx }
    const lesson = simState.lesson ? simState.timelineLesson : null
    return Number.isFinite(lesson?.reveal) ? lesson.cursor ?? null : null
  }
  // of an axis: the position of the larger band, its size and its extra size; where a point (of the world,
  // already moved to the screen) is, and the opposite
  const bandX = () => view.sel?.col >= 0 ? [view.leftW + (view.gap ?? 0) + view.sel.col * cellW - view.scrollX, cellW, view.sel.ex] : null
  const bandY = () => view.sel ? [view.topH + view.sel.slot * cellH - view.scrollY, cellH, view.sel.ey] : null
  const widen  = (p, band) => !band || p <= band[0] ? p : p >= band[0] + band[1] ? p + band[2] : band[0] + (p - band[0]) * (band[1] + band[2]) / band[1]
  const narrow = (p, band) => !band || p <= band[0] ? p : p >= band[0] + band[1] + band[2] ? p - band[2] : band[0] + (p - band[0]) * band[1] / (band[1] + band[2])
  const screenX = (worldX) => worldX < view.leftW ? worldX : widen(worldX - view.scrollX + (view.gap ?? 0), bandX())
  const screenY = (worldY) => widen(worldY - view.worldTopH + view.topH - view.scrollY, bandY())
  function screenRect(cell) {               // (a cell of the rows of the instructions)
    const x = screenX(cell.x), y = screenY(cell.y)
    const x1 = cell.colIdx === -1 ? cell.x + (cell.width ?? cellW) : screenX(cell.x + cellW)
    return { x, y, w: x1 - x, h: screenY(cell.y + cellH) - y }
  }
  function toWorld(sx, sy) {
    sx = sx < view.leftW ? sx : narrow(sx, bandX())
    sy = sy < view.topH ? sy : narrow(sy, bandY())
    const x = sx < view.leftW ? sx : sx - (view.gap ?? 0) + view.scrollX
    if (sy >= view.topH) return { x, y: sy - view.topH + view.worldTopH + view.scrollY }
    const sg = segmentAt(sy)
    return { x, y: sg ? sg.wy + ((sy - sg.sy) * sg.wh) / sg.sh : sy }
  }

  // after a move with the arrows, the selected cell is kept in view; the wheel, the keys of the
  // page and the minimap move the cycles with the rows again
  let keepSelectionInView = false
  function scrollTo(row) {
    keepSelectionInView = false
    const next = Math.min(Math.max(0, Math.round(row)), maxScrollRow())
    if (next === scrollRow.value) return
    scrollRow.value = next
    present()
  }
  // the first row of the next / previous iteration
  function iterationStep(direction) {
    const rows = timeline.value?.instructions ?? []
    let r = scrollRow.value
    const iterOf = (i) => (rows[shownRows[i]] ? iterKey(shownRows[i]) : undefined)
    if (direction > 0) {
      const it = iterOf(r)
      while (r < shownRows.length - 1 && iterOf(r) === it) r++
    } else {
      if (r > 0) r--
      const it = iterOf(r)
      while (r > 0 && iterOf(r - 1) === it) r--
    }
    scrollTo(r)
  }
  function onWheel(e) {
    e.preventDefault()
    if (e.deltaY === 0) return
    // over a group with compressed rows: its window moves
    const rect = timelineCanvas.value?.getBoundingClientRect()
    const sg = rect ? segmentAt(e.clientY - rect.top) : null
    const plan = sg?.group ? groupPlans.get(sg.group) : null
    if (plan) {
      groupWindow[sg.group] = plan.from + Math.sign(e.deltaY)
      present()
      return
    }
    if (rect && e.clientY - rect.top < view.topH) return
    scrollTo(scrollRow.value + Math.sign(e.deltaY))
  }

  // ---- Minimap: the whole timeline (a line per instruction, from dispatch to retire), and the
  // visible window; a click (or a drag) moves the window there ----
  function drawMinimap() {
    const canvas = minimapCanvas.value
    if (!canvas || !timeline.value) return
    if (bare.value) return
    const h = view.h, w = MINIMAP_W - 6
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
    }
    canvas.style.left  = `${view.w + 2}px`
    canvas.style.right = 'auto'
    const c = canvas.getContext('2d')
    c.clearRect(0, 0, w, h)
    c.fillStyle = '#f6f8fb'
    c.fillRect(0, 0, w, h)
    // (a new timeline may arrive before it is drawn: the rows of the last drawing that it has)
    const rows = shownRows.map(r => timeline.value.instructions?.[r])      // (undefined: a band)
    if (!rows.some(Boolean) || !totalCycles) return
    const sy = h / rows.length, sx = w / totalCycles
    const lineH = Math.max(1, Math.min(4, sy - 0.5))
    for (const [i, row] of rows.entries()) {
      if (!row) continue
      const [loopIter, , start, , states, , , flags] = row
      const iter = iterKeys?.[shownRows[i]] ?? loopIter
      c.fillStyle = flags?.wrong ? '#bdbdbd' : `hsl(${(iter * 80) % 360}, 55%, 55%)`
      c.fillRect(start * sx, i * sy, Math.max(1, states.length * sx), lineH)
    }
    // the visible window
    c.strokeStyle = '#1a4fb3'
    c.lineWidth = 2
    const x0 = (view.scrollX / cellW) * sx
    const vw = ((view.w - view.leftW) / cellW) * sx
    c.strokeRect(Math.max(1, x0), scrollRow.value * sy + 1, Math.max(4, Math.min(w - 2, vw)), Math.max(4, visibleRowCount() * sy) - 2)
  }
  let minimapDrag = false
  function minimapJump(e) {
    const canvas = minimapCanvas.value
    if (!canvas || !shownRows.length) return
    const y = e.clientY - canvas.getBoundingClientRect().top
    scrollTo((y / view.h) * shownRows.length - visibleRowCount() / 2)
  }
  function onMinimapDown(e) { minimapDrag = true; minimapJump(e) }
  function onMinimapMove(e) { if (minimapDrag) minimapJump(e) }
  function onMinimapUp() { minimapDrag = false }

  function drawTimeline(newCycles, oldCycles) {

    // a drawing requested just before the panel was closed: there is nothing to draw on
    const wrapper = timelineCanvas.value?.parentElement
    if (!wrapper) return
    const viewportWidth = wrapper.clientWidth
    const viewportHeight = wrapper.clientHeight

    const { cycles, instructions, portUsageInstr, portUsageInstrByPort } = timeline.value
    // the iteration of each row in its call of the loop (repetitions): from 0 in each one
    {
      const firstIter = new Map()
      for (const [it, , , , , , , flags] of instructions) {
        const k = flags?.rep ?? 0
        if (it >= 0 && (!firstIter.has(k) || it < firstIter.get(k))) firstIter.set(k, it)
      }
      localIterOfRow = instructions.map(([it, , , , , , , flags]) => (it >= 0 ? it - (firstIter.get(flags?.rep ?? 0) ?? 0) : it))
      iterKeys = null
      if (timeline.value.paths && hasLabels(simState.simulatedProcess?.instruction_list)) {
        let key = 0, before = null
        iterKeys = timeline.value.paths.map(p => {
          const now = pathText(p)
          if (before !== null && now !== before) key++
          before = now
          return key
        })
      }
      compactIdChars = Math.max(6, ...instructions.map((_, r) => instrId(r).length))
    }
    const portByInstructionCycle = new Map()
    for (const [port, cycleRows] of Object.entries(portUsageInstrByPort ?? {})) {
      cycleRows.forEach((rows, cycle) => {
        for (const rowIndex of rows)
          portByInstructionCycle.set(`${rowIndex}:${cycle}`, Number(port))
      })
    }
    const waitDetails = new Map(
      (timeline.value.wait_details ?? []).map(detail => [
        `${detail.instruction_index}:${detail.cycle}`,
        detail
      ])
    )
    // The cycles shown (never more than the timeline has) and the instructions dispatched in them.
    // Always computed from this timeline: the previous one (other processor, cache…) may be longer
    totalCycles = newCycles != oldCycles && newCycles != 0 ? newCycles : timelineOptions.cycles
    totalCycles = Math.max(1, Math.min(totalCycles, cycles))
    const countInstr = () => {
      totalInstr = 0
      while (totalInstr < instructions.length && instructions[totalInstr][2] < totalCycles) totalInstr++
    }
    countInstr()
    // The canvases of the world have a maximum area (Chrome: about 268 million pixels; beyond it they
    // stay blank): fewer cycles if needed. The rows are estimated from the instructions shown in the
    // last drawing (the compact view shows only some of them)
    {
      const g = timelineGeometry()
      const staticN = Math.max(1, (simState.simulatedProcess.instruction_list?.length ?? 0) + (simState.simulatedProcess.epilogue?.length ?? 0))
      const fraction = isCompact() ? Math.min(1, Math.max(1, simState.timelineShownNow?.length ?? staticN) / staticN) : 1
      for (let k = 0; k < 6; k++) {
        const area = (2 * 10 + g.labelW + totalCycles * g.cellW) * (2 * 10 + (totalInstr * fraction + 16) * g.cellH)
        if (area <= MAX_WORLD_AREA) break
        totalCycles = Math.max(10, Math.floor(totalCycles * MAX_WORLD_AREA / area * 0.95))
        countInstr()
      }
    }
    timelineOptions.instructions = totalInstr
    timelineOptions.cycles = totalCycles
    const cacheState = timeline.value.resource_usage?.cache_state
    const fillBufferState = timeline.value.resource_usage?.fill_buffers
    const writeBufferState = timeline.value.resource_usage?.write_buffers
    const storeBufferState = timeline.value.resource_usage?.store_buffer
    const storeBufferByCycle = Array.from({ length: totalCycles }, () => null)
    for (const snapshot of storeBufferState?.snapshots ?? [])
      if (snapshot.cycle >= 0 && snapshot.cycle < totalCycles) storeBufferByCycle[snapshot.cycle] = snapshot
    const memoryRequests = timeline.value.resource_usage?.mm_requests ?? []
    const bufferSlotsByCycle = bufferState => {
      const byCycle = Array.from({ length: totalCycles }, () => [])
      for (const snapshot of bufferState?.snapshots ?? []) {
        if (snapshot.cycle >= 0 && snapshot.cycle < totalCycles)
          byCycle[snapshot.cycle] = snapshot.slots
      }
      return byCycle
    }
    const fillBuffersByCycle = bufferSlotsByCycle(fillBufferState)
    const writeBuffersByCycle = bufferSlotsByCycle(writeBufferState)
    const cacheAddresses = (cacheState?.snapshots ?? [])
      .flatMap(snapshot => snapshot.lines)
      .filter(line => line.valid)
      .map(line => line.address)
    const bufferAddresses = [
      ...fillBuffersByCycle.flatMap(slots => slots),
      ...writeBuffersByCycle.flatMap(slots => slots)
    ].filter(slot => slot?.valid).map(slot => slot.address)
    // (consecutive requests of the row MM: clearly different colours)
    const memoryAddressColors = createSequenceColorMap(
      [...memoryRequests].sort((a, b) => a.cycle - b.cycle).map(request => request.address),
      [...cacheAddresses, ...bufferAddresses])
    const cacheStatesByCycle = []
    let cacheSnapshotIndex = 0
    let cacheLines = []
    for (let cycle = 0; cycle < totalCycles; cycle++) {
      while (cacheSnapshotIndex < (cacheState?.snapshots?.length ?? 0) &&
             cacheState.snapshots[cacheSnapshotIndex].cycle <= cycle) {
        cacheLines = cacheState.snapshots[cacheSnapshotIndex].lines
        cacheSnapshotIndex++
      }
      cacheStatesByCycle[cycle] = cacheLines
    }

    const resourceRows = [
      ...(timelineOptions.showPorts
        ? timeline.value.resourcePortIds.map(port => ({
            label: `P${port}`,
            cycles: timeline.value.resource_usage?.ports?.[port] ?? [],
            port,
            requests: []
          }))
        : []),
      ...(timelineOptions.showCache && cacheEnabled.value &&
          Array.isArray(timeline.value.resource_usage?.mm)
        ? [{
            label: 'MM',
            cycles: timeline.value.resource_usage.mm,
            port: null,
            requests: timeline.value.resource_usage.mm_requests ?? []
          }]
        : []),
      ...(timelineOptions.showCache && cacheEnabled.value && cacheState
        ? Array.from({ length: cacheState.line_count }, (_, cacheLineIndex) => ({
            label: `C${cacheLineIndex}`,
            cacheLineIndex,
            cycles: [],
            requests: []
          }))
        : []),
      ...(timelineOptions.showCache && cacheEnabled.value && fillBufferState
        ? Array.from({ length: fillBufferState.capacity }, (_, bufferIndex) => ({
            label: `F${bufferIndex}`,
            bufferType: 'fill',
            bufferIndex,
            cycles: fillBuffersByCycle.map(slots => Boolean(slots[bufferIndex]?.valid)),
            bufferStates: fillBuffersByCycle
          }))
        : []),
      // (the write buffers and the store buffer only matter to programs with STOREs)
      ...(timelineOptions.showCache && programHasStores.value && cacheEnabled.value && writeBufferState
        ? Array.from({ length: writeBufferState.capacity }, (_, bufferIndex) => ({
            label: `W${bufferIndex}`,
            bufferType: 'write',
            bufferIndex,
            cycles: writeBuffersByCycle.map(slots => Boolean(slots[bufferIndex]?.valid)),
            bufferStates: writeBuffersByCycle
          }))
        : []),
      ...(timelineOptions.showCache && programHasStores.value && cacheEnabled.value && storeBufferState
        ? [{
            label: 'SB',
            storeBuffer: true,
            capacity: storeBufferState.capacity,
            cycles: storeBufferByCycle.map(snap => Boolean(snap && (snap.stores + snap.retired.length) > 0)),
            snapshots: storeBufferByCycle,
          }]
        : [])
    ]
    // Groups of resource rows: a summary row (folded), or the summary and its rows (unfolded)
    const GROUPS = [
      { key: 'ports', option: 'expandPorts', name: t('Ports'), test: r => r.port !== undefined && r.port !== null },
      { key: 'cache', option: 'expandCache', name: t('Cache'), test: r => r.cacheLineIndex !== undefined },
      { key: 'fill',  option: 'expandFill',  name: 'Fill',     test: r => r.bufferType === 'fill' },
      { key: 'write', option: 'expandWrite', name: 'Write',    test: r => r.bufferType === 'write' },
    ]
    const detailedRows = resourceRows.splice(0)
    // (the compact view shows only the summary rows: the ports and the use of the MM bus)
    const expanded = (option) => !isCompact() && !!timelineOptions[option]
    const memoryOpen = expanded('expandMemory')
    for (const r of detailedRows) {
      if (r.port === null && r.label === 'MM') {         // the memory: folded, only the use of the MM bus
        Object.assign(r, memoryOpen ? { foldLabel: '▾ MM', foldOption: 'expandMemory', noLetters: false }
                                    : { foldLabel: isCompact() ? t('Memory') : `▸ ${t('Memory')}`, foldOption: 'expandMemory', noLetters: true })
        resourceRows.push(r)
        continue
      }
      if (!memoryOpen && (r.cacheLineIndex !== undefined || r.bufferType || r.storeBuffer)) continue
      const g = GROUPS.find(group => group.test(r))
      if (!g) { resourceRows.push(r); continue }
      let summary = resourceRows.find(x => x.summary === g.key)
      if (!summary) {
        summary = { summary: g.key, option: g.option, name: g.name, members: [], cycles: [], counts: [] }
        resourceRows.push(summary)
      }
      summary.members.push(r)
      if (expanded(g.option)) resourceRows.push(r)
    }
    for (const summary of resourceRows.filter(r => r.summary)) {
      summary.capacity = summary.members.length
      for (let col = 0; col < totalCycles; col++) {
        const n = summary.members.filter(m => m.cacheLineIndex !== undefined
          ? !!cacheStatesByCycle[col]?.[m.cacheLineIndex]?.valid        // lines with a block (or receiving one)
          : !!m.cycles[col]).length
        summary.counts.push(n)
        summary.cycles.push(n > 0)
      }
    }
    resourceRowCount = resourceRows.length
    resourceLayout   = resourceRows
    resourceDetail   = detailedRows
    computeGroups()
    cacheLinesByCycle = cacheStatesByCycle


    const graph = timeline.value.critical_path_graph
    let visibleCriticalCycles = timeline.value.computedCriticalCycles
    if (graph) {
      const visibleRetiredIndex = findLastRetiredInstructionIndex(
        instructions.slice(0, totalInstr),
        totalCycles
      )
      if (visibleRetiredIndex === null) {
        visibleCriticalCycles = instructions.map(() => [])
        visibleCriticalPath = { graph, target: null, cycles: visibleCriticalCycles }
      } else {
        if (visibleCriticalPath?.graph !== graph || visibleCriticalPath.target !== visibleRetiredIndex) {
          // the critical path from the causes that RVCAT records (who held each instruction back);
          // an older RVCAT, without them: the longest path of its graph
          const causes = Array.isArray(timeline.value.dispatch_stalls) ? criticalCauses(timeline.value, visibleRetiredIndex) : null
          visibleCriticalPath = {
            graph,
            target: visibleRetiredIndex,
            causes,
            // (the other views: the link that reaches each cell of the path, see causeOfCell)
            linkAt: causes ? new Map(causes.links.map(l => [`${l.to.row}:${l.to.col}`, l])) : null,
            cycles: causes ? criticalOffsets(timeline.value, causes) : computeCriticalCycles(graph, instructions, visibleRetiredIndex)
          }
        }
        visibleCriticalCycles = visibleCriticalPath.cycles
      }
    }
    const criticalPercentages = timelineOptions.critical
      ? computeInstructionCriticalPercentages(
          instructions,
          visibleCriticalCycles,
          totalCycles,
          totalInstr,
          simState.simulatedProcess.instruction_list.length + (simState.simulatedProcess.epilogue?.length ?? 0)
        )
      : null
    simState.timelineCriticalPathPercentages = criticalPercentages
    simState.timelineCriticalPathEnabled = criticalPercentages !== null

    // PREFETCH (compact view): what each PREFETCH did, and the LOAD that used its block
    prefetchInfo = null
    if (prefetchView() && Array.isArray(timeline.value.sw_prefetch)) {
      const ofPrefetch = new Map(), ofLoad = new Map(), critical = new Set()
      for (const p of timeline.value.sw_prefetch) {
        if (!(p.index < totalInstr)) continue
        const load = Number.isInteger(p.load) && p.load < totalInstr ? p.load : null
        ofPrefetch.set(p.index, { outcome: p.outcome, load })
        if (load !== null) {
          ofLoad.set(load, { pf: p.index, kind: p.outcome })
          if ((visibleCriticalCycles?.[load] ?? []).length) critical.add(load)
        }
      }
      prefetchInfo = { ofPrefetch, ofLoad, critical, added: new Set() }
    }

    // The rows drawn: all of them, or (compact view) the instructions chosen by the user, or else
    // the ones with at least COMPACT_CRITICAL_MIN % of the critical path (all, without it); with
    // PREFETCH, also the PREFETCH instructions and the LOADs that use their blocks
    const staticCount = (simState.simulatedProcess.instruction_list?.length ?? 0) + (simState.simulatedProcess.epilogue?.length ?? 0)
    let shownInstr = null
    if (isCompact()) {
      shownInstr = simState.timelineShown
        ?? (criticalPercentages
              ? [...Array(staticCount).keys()].filter(i => (criticalPercentages[i] ?? 0) >= COMPACT_CRITICAL_MIN)
              : [...Array(staticCount).keys()])
      if (!shownInstr.length) shownInstr = [...Array(staticCount).keys()]
      if (prefetchInfo) {
        const more = new Set(shownInstr)
        for (const [pf, x] of prefetchInfo.ofPrefetch) {
          more.add(instructions[pf][1])
          if (x.load !== null) more.add(instructions[x.load][1])
        }
        shownInstr = [...more].sort((a, b) => a - b)
      }
    }
    simState.timelineShownNow = shownInstr ?? [...Array(staticCount).keys()]
    const shownSet = shownInstr ? new Set(shownInstr) : null
    shownRows = []
    slotOfRow = new Array(totalInstr).fill(-1)
    criticalLinksOfRow = null
    gapBands = new Map()
    if (criticalOnlyView() && graph && Number.isInteger(visibleCriticalPath?.target)) {
      // Compact view, critical path only: its rows in order; before a row that waits for an entry of
      // the ROB, a band says how many instructions are between them (they are not shown)
      if (!visibleCriticalPath.links) pathLinksOf(visibleCriticalPath, instructions)
      criticalLinksOfRow = visibleCriticalPath.links
      let rows = visibleCriticalPath.rows.filter(r => r < totalInstr)
      if (prefetchInfo) {                    // PREFETCH: the ones that bring the blocks of its LOADs
        const onPath = new Set(rows)
        for (const [load, x] of prefetchInfo.ofLoad)
          if (onPath.has(load) && !onPath.has(x.pf) && x.pf < totalInstr) prefetchInfo.added.add(x.pf)
        rows = [...rows, ...prefetchInfo.added].sort((a, b) => a - b)
      }
      for (const r of rows) {
        const link = criticalLinksOfRow.get(r)
        if (link?.kind === 'rob' && r - link.from.row > 1) { gapBands.set(shownRows.length, r - link.from.row - 1); shownRows.push(-1) }
        slotOfRow[r] = shownRows.length
        shownRows.push(r)
      }
    } else {
      const iters = criticalOnlyView() ? null : lessonIters()
      for (let r = 0; r < totalInstr; r++)
        if ((!shownSet || shownSet.has(instructions[r][1])) && !(iters && instructions[r][0] >= iters)) { slotOfRow[r] = shownRows.length; shownRows.push(r) }
      moreRowsBelow = !!iters && instructions.slice(0, totalInstr).some(i => i[0] >= iters)
    }

    // Compact view: the width of the cells for these rows (a new width changes the cycles that fit)
    if (isCompact()) {
      const w = compactCellWidth(instructions)
      if (w !== compactCellW) {
        compactCellW = w
        nextTick(() => { if (timelineOptions.autoFitCycles) fitCycles() })
      }
      totalCycles = Math.min(totalCycles, maxCycles())
    }

    // sizes in pixels, scaled with the text of the page (the A−/A+ control of the header)
    const g = timelineGeometry(), k = g.k
    cellW = g.cellW
    labelW = g.labelW
    cellH = g.cellH
    padX  = 10
    padY  = 10
    fontSize   = g.font
    fontXOffset = Math.round(2 * k)
    fontYOffset = isCompact() ? Math.max(0, Math.round((cellH - fontSize) / 2) - 1) : Math.round(3 * k)
    hoverInfo.value = null
    focusedCell = null
    if (oldCycles === 0) { scrollRow.value = 0; bottomApplied = null }

    // The whole timeline is drawn on hidden canvases (the "world"); the visible canvases show a
    // window of it (see present)
    void viewportWidth; void viewportHeight
    const canvasWidth  = Math.ceil(padX*2 + labelW + totalCycles*cellW)
    // (the last safety of the maximum area: the last rows are not drawn)
    const maxRows = Math.floor((MAX_WORLD_AREA / canvasWidth - padY * 2) / cellH) - resourceRowCount - 1
    if (shownRows.length > maxRows)
      for (const r of shownRows.splice(Math.max(0, maxRows))) slotOfRow[r] = -1
    const canvasHeight = Math.ceil(padY*2 + (shownRows.length+resourceRowCount+1+(moreRowsBelow ? 1 : 0))*cellH)
    // (a new size allocates new memory for the canvas: only when it changes; they are cleared below)
    for (const canvas of [worldCanvas, worldOverlay]) {
      if (canvas.width  !== canvasWidth)  canvas.width  = canvasWidth
      if (canvas.height !== canvasHeight) canvas.height = canvasHeight
    }

    const ctxOverlay = worldOverlay.getContext('2d')
    ctxOverlay.setTransform(1,0,0,1,0,0)
    ctxOverlay.clearRect(0, 0, worldOverlay.width, worldOverlay.height)

    const ctx = worldCanvas.getContext('2d')
    ctx.setTransform(1,0,0,1,0,0)
    ctx.clearRect(0, 0, worldCanvas.width, worldCanvas.height)

    ctx.font                  = `${fontSize}px monospace`;
    ctx.textBaseline          = 'top';
    ctx.imageSmoothingEnabled = false;

    interactiveCells.length = 0   // empty list

    // Cycle header
    let   x = padX
    const y = padY
    const initRowList = []
    const lengthRowList = []

    // First cell is empty (top-left corner)
    ctx.fillStyle   = "#ffffff"
    ctx.strokeStyle = "#bbb"
    ctx.lineWidth   = 1
    ctx.fillRect    (x, y, labelW, cellH)
    ctx.strokeRect  (x, y, labelW, cellH)

    ctx.fillStyle = "#000"
    ctx.fillText    (' ', x + fontXOffset, y + fontYOffset)
    x += labelW

    for (let i = 0; i < totalCycles; ) {
      if (isCompact()) {
        // compact view: the cells are too narrow for a digit; the number of some cycles (every 10,
        // 20, 50… cycles: at least about 34 px apart)
        const step = [10, 20, 50, 100, 200, 500, 1000, 2000].find(n => n * cellW >= 34) ?? 5000
        if (i === 0) {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(x, y, totalCycles * cellW, cellH)
        }
        if (i % step === 0) {
          ctx.fillStyle = '#b8c4d6'
          ctx.fillRect(x, y, 1, cellH)
          ctx.fillStyle = '#000'
          ctx.fillText(String(i), x + 2, y + fontYOffset)
        }
      } else {
        let ch          = String(i % 10)
        ctx.fillStyle   = "#ffffff"
        ctx.strokeStyle = "#bbb"
        ctx.lineWidth   = 1
        ctx.fillRect    (x, y, cellW, cellH)
        ctx.strokeRect  (x, y, cellW, cellH)

        ctx.fillStyle = "#000"
        ctx.fillText    (ch, x + fontXOffset, y + fontYOffset)
      }

      // calculate column init and column length for this cycle i
      let initRow   = 0
      while (initRow < totalInstr && (instructions[initRow][2] + instructions[initRow][4].length <= i))
        initRow++
      // no instruction in flight (e.g. cycles in which only the memory works): an empty ROB
      let lengthRow = initRow < totalInstr ? 1 : 0
      let ROBused = lengthRow
      if (lengthRow && instructions[initRow][2] + instructions[initRow][4].length === i+1) {
        ROBused = 0
      }
      while (initRow+lengthRow < totalInstr && instructions[initRow+lengthRow][2] <= i) {
        if (instructions[initRow+lengthRow][2] + instructions[initRow+lengthRow][4].length > i+1) {
          ROBused++
        }
        lengthRow++
      }

      interactiveCells.push({
        x, y, colIdx: i, rowIdx: -1,   /* indicates 1st row of cycles */
        initCol: i,
        lengthCol: 1,
        initRow, lengthRow,
        cellType: 'cycle-header',
        tooltip: `ROB usage: ${ROBused}`
      })

      initRowList.push(initRow)
      lengthRowList.push(lengthRow)

      i++
      x += cellW
    }

    // The first column of the rows of the resources (and the corner): a summary of the whole row
    // (title and brief statistics, for the status line) and what the row shows (panel of details)
    const C = totalCycles
    const rowId = (r) => instrId(r)
    // a row that waits for its block in a cycle (f b s m c): the lists of waiting instructions give only
    // the ones that have already missed (not the ones that will miss later); a STORE that has retired
    // waits in the store buffer
    const waitingAt = (r, c) => {
      const row = instructions[r]
      if (!row) return false
      const k = c - row[2]
      return k >= 0 && (k >= row[4].length ? instrKind(row[1]) === 'store' : '!2:@'.includes(row[4][k]))
    }
    const pctOf = (n, d = C) => `${(d > 0 ? 100 * n / d : 0).toFixed(1)}%`
    const countCycles = (f) => { let n = 0; for (let c = 0; c < C; c++) if (f(c)) n++; return n }
    const blocksIn = (address) => {          // blocks that enter: a valid address that changes
      let n = 0, prev = null
      for (let c = 0; c < C; c++) { const a = address(c); if (a !== null && a !== prev) n++; prev = a }
      return n
    }
    const GROUP_EXPLAIN = {
      ports: t('The execution ports, folded: the bar of each cycle shows how many ports start to execute an instruction. Its name shows or hides one row per port.'),
      cache: t('The lines of the cache, folded: the bar of each cycle shows how many lines hold a block (or are receiving one). Its name shows or hides one row per line.'),
      fill:  t('The fill buffers, folded: the bar of each cycle shows how many are busy. Its name shows or hides one row per buffer.'),
      write: t('The write buffers, folded: the bar of each cycle shows how many are busy. Its name shows or hides one row per buffer.'),
    }
    function rowSummary(resource) {
      if (resource.summary) {
        const busy = resource.counts.slice(0, C).reduce((a, b) => a + b, 0)
        const all  = countCycles(c => resource.capacity > 0 && (resource.counts[c] ?? 0) >= resource.capacity)
        return { title: resource.name, explain: GROUP_EXPLAIN[resource.summary],
                 stats: [t('{a} of {m} busy on average ({p})', { a: (C ? busy / C : 0).toFixed(1), m: resource.capacity, p: pctOf(busy, C * resource.capacity) }),
                         t('all busy in {p} of the cycles', { p: pctOf(all) })] }
      }
      if (resource.port === null) {          // the main memory: the use of its bus
        const active = (c, write) => resource.requests.some(r => (r.operation === 'write') === write && c >= r.cycle && c < r.cycle + r.duration)
        const n = (write) => resource.requests.filter(r => (r.operation === 'write') === write && r.cycle < C).length
        const folded = isCompact() || !timelineOptions.expandMemory
        return { title: folded ? t('Memory') : 'MM',
                 explain: (folded ? t('All the rows of the memory, folded: only the use of the bus, a colour per block. Its name shows the rows of the memory (MM, cache lines, buffers and store buffer).') + ' ' : '') +
                          t('MM: the bus between the processor and the main memory. R: a block read from MM (a fill, after a miss); W: a dirty block written into MM (an update, after it is evicted). Each transfer keeps the bus busy during the memory issue time.'),
                 stats: [t('bus busy {p}', { p: pctOf(countCycles(c => !!resource.cycles[c])) }),
                         t('reads (fills) {p}, {n} blocks', { p: pctOf(countCycles(c => active(c, false))), n: n(false) }),
                         t('writes (dirty blocks) {p}, {n} blocks', { p: pctOf(countCycles(c => active(c, true))), n: n(true) })] }
      }
      if (resource.port !== undefined) {     // an execution port
        const used = countCycles(c => !!resource.cycles[c])
        return { title: resource.label,
                 explain: t('Execution port {p}: X marks the cycles in which an instruction starts to execute in it.', { p: resource.label }),
                 stats: [t('used in {u} of {n} cycles ({p})', { u: used, n: C, p: pctOf(used) })] }
      }
      if (resource.cacheLineIndex !== undefined) {
        const line = (c) => cacheStatesByCycle[c]?.[resource.cacheLineIndex]
        return { title: t('Cache line {i}', { i: resource.cacheLineIndex }),
                 explain: t('A line of the cache. C: a clean block; D: a dirty block (written by a STORE); r / w: a block arriving from MM, for a LOAD / a STORE. Each block has the same colour in all the rows.'),
                 stats: [t('holds a block {p}', { p: pctOf(countCycles(c => !!line(c)?.valid)) }),
                         t('dirty {p}', { p: pctOf(countCycles(c => !!(line(c)?.valid && line(c)?.dirty))) }),
                         t('{n} blocks', { n: blocksIn(c => (line(c)?.valid ? line(c).address : null)) })] }
      }
      if (resource.bufferType) {
        const entry = (c) => resource.bufferStates[c]?.[resource.bufferIndex]
        const fill = resource.bufferType === 'fill'
        return { title: `${fill ? 'Fill buffer' : 'Write buffer'} ${resource.bufferIndex}`,
                 explain: fill
                   ? t('A fill buffer holds a missing block from its request to MM until every instruction waiting for it has received its data. The misses to the same block share the fill buffer.')
                   : t('A write buffer holds an evicted dirty block until it is written into MM.'),
                 stats: [t('busy {p}', { p: pctOf(countCycles(c => !!entry(c)?.valid)) }),
                         t(fill ? '{n} fills' : '{n} dirty blocks written', { n: blocksIn(c => (entry(c)?.valid ? entry(c).address : null)) })] }
      }
      if (resource.storeBuffer) {
        const used = (c) => { const s = resource.snapshots[c]; return s ? s.stores + s.retired.length : 0 }
        let sum = 0, max = 0
        for (let c = 0; c < C; c++) { sum += used(c); max = Math.max(max, used(c)) }
        return { title: 'SB',
                 explain: t('The store buffer ({n} entries): each STORE takes an entry when it is dispatched and frees it when its data is written into the cache, after it retires (in program order). The bar shows how full it is. The letter tells what the oldest store waits for: f a free fill buffer (or a line, a write buffer), b the bus of MM, m its block, coming from MM; F: full, and the dispatch of a STORE waits.', { n: resource.capacity }),
                 stats: [t('{a} of {m} entries on average', { a: (C ? sum / C : 0).toFixed(1), m: resource.capacity }),
                         t('at most {n}', { n: max }),
                         t('full {p}', { p: pctOf(countCycles(c => used(c) >= resource.capacity)) })] }
      }
      return { title: resource.label ?? '', explain: '', stats: [] }
    }
    const summaryCell = (s) => ({ title: s.title, explain: s.explain, stats: s.stats,
                                  tooltip: [s.title, ...s.stats].join(' · ') })

    // The corner: statistics of the whole timeline. Cycles per iteration: the cycle in which the last
    // complete iteration retires (its last instruction of the loop body), over the iterations retired
    {
      const bodyLast = (simState.simulatedProcess.instruction_list?.length ?? 0) - 1
      let retired = 0, lastRetire = -1, iterations = 0, iterationsEnd = -1
      for (let r = 0; r < totalInstr; r++) {
        const k = String(instructions[r][4] ?? '').indexOf('R')
        const at = instructions[r][2] + k
        if (k < 0 || at >= C) continue
        retired++
        lastRetire = Math.max(lastRetire, at)
        if (instructions[r][1] === bodyLast && !instructions[r][7]?.wrong) { iterations++; iterationsEnd = Math.max(iterationsEnd, at) }
      }
      const stats = [t('{c} cycles', { c: C }), t('{n} instructions retired', { n: retired }),
                     t('IPC {ipc}', { ipc: lastRetire >= 0 ? (retired / (lastRetire + 1)).toFixed(2) : '0.00' })]
      if (iterKeys) iterations = 0             // (several loops: no cycles per iteration)
      if (iterations) stats.push(t('{c} cycles/iteration', { c: ((iterationsEnd + 1) / iterations).toFixed(2) }))
      const compactView = isCompact()
      if (criticalOnlyView() && criticalLinksOfRow) stats.push(t('critical path: {n} instructions', { n: shownRows.filter(r => r >= 0 && !prefetchInfo?.added.has(r)).length }))
      else if (compactView) stats.push(t('{n} of {m} instr. shown', { n: simState.timelineShownNow.length, m: staticCount }))
      if (prefetchInfo) {                    // PREFETCH: what they did
        const n = (o, crit = null) => [...prefetchInfo.ofPrefetch.values()].filter(x => x.outcome === o &&
          (crit === null || (x.load !== null && prefetchInfo.critical.has(x.load)) === crit)).length
        stats.push(t('PREFETCH: {u} in time ({c} for LOADs of the critical path), {l} late, {n} not used, {x} cancelled, {r} redundant',
                     { u: n('useful'), c: n('useful', true), l: n('late'), n: n('unused'), x: n('cancelled'), r: n('redundant') }))
      }
      // what the time of the critical path goes to (from the causes): brief in the status line, in
      // detail (per iteration, by instruction or port) in the panel of details
      const pathLines = []
      const summary = visibleCriticalPath?.causes ? criticalSummary(timeline.value, visibleCriticalPath.causes) : null
      if (summary?.total) {
        const pct = (c) => Math.round(100 * c / summary.total)
        const main = summary.groups.filter(g => pct(g.cycles) >= 5).slice(0, 3)
        stats.push(t('path: {list}', { list: main.map(g => `${pathGroupName(g.kind)} ${pct(g.cycles)}%`).join(', ') }))
        // (the parts add up to the cycles per iteration of the corner: the same fraction of them)
        const perIteration = (c) => (iterations ? ` (${t('{c} cycles/iteration', { c: (c / summary.total * (iterationsEnd + 1) / iterations).toFixed(2) })})` : '')
        pathLines.push([{ text: t('The critical path ({c} cycles) goes to:', { c: summary.total }), kind: 'note' }])
        for (const g of summary.groups.filter(x => pct(x.cycles) >= 1)) {
          pathLines.push([{ text: `${pathGroupName(g.kind)}: ${pct(g.cycles)}%${perIteration(g.cycles)}`, kind: 'perf', chip: PATH_CHIPS[g.kind] ?? 'blocker' }])
          if (['execution', 'memory', 'port', 'prefetch'].includes(g.kind))
            for (const part of g.parts.filter(x => pct(x.cycles) >= 3).slice(0, 4))
              pathLines.push([{ text: `   ${g.kind === 'port' ? `P${part.key}` : `${part.key} ${instrAt(part.key)?.text ?? ''}`}: ${pct(part.cycles)}%${perIteration(part.cycles)}`, kind: 'instr' }])
        }
      }
      interactiveCells.push({
        x: padX, y: padY, width: labelW, colIdx: -1, rowIdx: -1, cellType: 'corner',
        ...summaryCell({ title: t('Timeline'), stats,
          explain: t('The whole timeline: the simulation of the first instructions of the program (at most {n} retired). IPC: instructions retired per cycle, up to the last one retired. Cycles per iteration: up to the last iteration retired, over the iterations retired (the first ones include the time to fill the pipeline).', { n: compactView ? COMPACT_RETIRE_LIMIT : TIMELINE_RETIRE_LIMIT }) +
            (compactView ? ' ' + t('Compact view: only the instructions ticked in the Program panel are shown (by default, the ones with at least {p}% of the critical path).', { p: COMPACT_CRITICAL_MIN }) : '') }),
        tooltip: stats.join(' · '),        // (the status line: only the statistics)
        pathLines,
      })
    }
    // the oldest store of the store buffer: what it waits for (head_state of RVCAT)
    const SB_HEAD_MARK = { queued_fill: 'f', queued_line: 'f', queued_write: 'f', waiting_writeback: 'b', waiting_mm: 'b', reading: 'm' }
    const SB_HEAD_TEXT = {
      queued_fill:       'the oldest store {s} waits for a free fill buffer',
      queued_line:       'the oldest store {s} waits for a free line of the cache',
      queued_write:      'the oldest store {s} waits for a free write buffer',
      waiting_writeback: 'the oldest store {s} waits until a dirty block is written into MM',
      waiting_mm:        'the oldest store {s} waits for the MM bus',
      reading:           'the block of the oldest store {s} is coming from MM',
    }
    const inset = isCompact() ? 0 : 1          // (the compact view: cells of 1 to 5 px, no margin)
    // the height of an occupancy bar: 5 levels (0, 25, 50, 75 and 100 %); a resource in use shows at least 25 %
    const occupancyHeight = (n, capacity) => n <= 0 ? 0
      : Math.round((cellH - 2) * Math.min(4, Math.ceil((4 * n) / Math.max(1, capacity))) / 4)
    const SUMMARY_COLORS = { ports: '#f0a35e', cache: '#9fb4d6', fill: '#c9a0dc', write: '#e79a9a' }
    for (const [resourceRowIndex, resource] of resourceRows.entries()) {
      const resourceY = padY + (resourceRowIndex + 1) * cellH
      if (resource.summary) {          // folded group: how many are busy in each cycle
        ctx.fillStyle = '#e3eaf4'
        ctx.strokeStyle = '#bbb'
        ctx.lineWidth = 1
        ctx.fillRect(padX, resourceY, labelW, cellH)
        ctx.strokeRect(padX, resourceY, labelW, cellH)
        ctx.fillStyle = '#0b2e5c'
        // (the compact view cannot unfold them: no triangle)
        ctx.fillText(isCompact() ? resource.name : `${expanded(resource.option) ? '▾' : '▸'} ${resource.name}`, padX + fontXOffset, resourceY + fontYOffset)
        interactiveCells.push({
          x: padX, y: resourceY, width: labelW, colIdx: -1, rowIdx: -2,
          cellType: 'resource-summary-label', resourceIndex: resourceRowIndex, option: resource.option,
          ...summaryCell(rowSummary(resource)),
        })
        for (let col = 0; col < totalCycles; col++) {
          const cx = padX + labelW + col * cellW
          ctx.fillStyle = '#fff'
          ctx.strokeStyle = '#bbb'
          ctx.fillRect(cx, resourceY, cellW, cellH)
          if (!isCompact()) ctx.strokeRect(cx, resourceY, cellW, cellH)
          const n = resource.counts[col] ?? 0
          if (n > 0) {
            const h = occupancyHeight(n, resource.capacity)
            ctx.fillStyle = SUMMARY_COLORS[resource.summary]
            ctx.fillRect(cx + inset, resourceY + cellH - 1 - h, cellW - 2 * inset, h)
          }
          interactiveCells.push({
            x: cx, y: resourceY, colIdx: col, rowIdx: -2, cellType: 'resource-cycle', resourceIndex: resourceRowIndex,
            // the folded ports: the ports busy in this cycle
            ports: resource.summary === 'ports'
              ? [...new Set((portUsageInstr?.[col] ?? []).map(r => instructions[r]?.[3]).filter(p => p !== undefined && p !== null).map(String))]
              : [],
            linkedInstructionRows: resource.summary === 'ports' ? (portUsageInstr?.[col] ?? [])
              : resource.summary === 'fill' ? [...new Set(resource.members.flatMap(m => m.bufferStates[col]?.[m.bufferIndex]?.instruction_indices ?? []))]
              : [],
            linkedResourceRows: [],
            tooltip: t('{name}: {n} of {m} busy in cycle {c}', { name: resource.name, n, m: resource.capacity, c: col }),
          })
        }
        continue
      }
      ctx.fillStyle = '#f1f3f5'
      ctx.strokeStyle = '#bbb'
      ctx.lineWidth = 1
      ctx.fillRect(padX, resourceY, labelW, cellH)
      ctx.strokeRect(padX, resourceY, labelW, cellH)
      ctx.fillStyle = '#000'

      const displayedLabel = resource.foldLabel ?? (resource.port === null ? 'MM' : resource.label)
      ctx.fillText(displayedLabel, padX + fontXOffset, resourceY + fontYOffset)
      interactiveCells.push({
        x: padX, y: resourceY, width: labelW, colIdx: -1, rowIdx: -2,
        cellType: resource.foldOption ? 'resource-summary-label' : 'resource-label',
        option: resource.foldOption,
        resourceIndex: resourceRowIndex,
        ...summaryCell(rowSummary(resource)),
      })

      for (let cycle = 0; cycle < totalCycles; cycle++) {
        const resourceX = padX + labelW + cycle * cellW
        ctx.fillStyle = '#fff'
        ctx.strokeStyle = '#bbb'
        ctx.fillRect(resourceX, resourceY, cellW, cellH)
        if (!isCompact()) ctx.strokeRect(resourceX, resourceY, cellW, cellH)
        const memoryRequests = resource.port === null
          ? resource.requests.filter(request =>
              cycle >= request.cycle && cycle < request.cycle + request.duration
            )
          : []
        const cacheLine = resource.cacheLineIndex !== undefined
          ? cacheStatesByCycle[cycle]?.[resource.cacheLineIndex]
          : null
        const bufferEntry = resource.bufferType
          ? resource.bufferStates[cycle]?.[resource.bufferIndex]
          : null
        const addressesInCell = resource.port === null
          ? [...new Set(memoryRequests
              .map(request => request.address)
              .filter(Number.isSafeInteger))]
          : cacheLine?.valid
            ? [cacheLine.address]
            : bufferEntry?.valid
              ? [bufferEntry.address]
              : []
        if (addressesInCell.length === 1) {
          ctx.fillStyle = memoryAddressColors.get(addressesInCell[0]) ?? '#fff'
          ctx.fillRect(resourceX + inset, resourceY + 1, cellW - 2 * inset, cellH - 2)
        } else if (addressesInCell.length > 1) {
          const stripWidth = (cellW - 2 * inset) / addressesInCell.length
          addressesInCell.forEach((address, index) => {
            ctx.fillStyle = memoryAddressColors.get(address) ?? '#fff'
            ctx.fillRect(
              resourceX + inset + index * stripWidth,
              resourceY + 1,
              stripWidth,
              cellH - 2
            )
          })
        }
        let marker = ''
        const sbSnap = resource.storeBuffer ? resource.snapshots[cycle] : null
        const sbUsed = sbSnap ? sbSnap.stores + sbSnap.retired.length : 0
        if (sbUsed > 0) {           // occupancy of the store buffer: a bar from the bottom of the cell
          const h = occupancyHeight(sbUsed, resource.capacity)
          ctx.fillStyle = sbUsed >= resource.capacity ? '#e57373' : '#90b4e0'
          ctx.fillRect(resourceX + inset, resourceY + cellH - 1 - h, cellW - 2 * inset, h)
        }
        if (resource.storeBuffer) {
          // what the oldest store waits for to be written into the cache (f: a free fill buffer; !:
          // another resource; :: its block is coming); else F: full
          marker = SB_HEAD_MARK[sbSnap?.head_state] ?? (sbUsed >= resource.capacity ? 'F' : '')
        } else if (resource.bufferType === 'fill' && bufferEntry?.valid) {
          marker = bufferEntry.prefetch ? 'P' : 'R'           // P: a prefetch (no LOAD waits for it yet)
        } else if (resource.bufferType === 'write' && bufferEntry?.valid) {
          marker = 'W'
        } else if (resource.cacheLineIndex !== undefined && cacheLine?.valid) {
          marker = cacheLine.loading
            ? cacheLine.dirty ? 'w' : cacheLine.prefetched ? 'p' : 'r'
            : cacheLine.dirty ? 'D' : cacheLine.prefetched ? 'P' : 'C'     // p / P: a prefetched block (arriving / not used yet)
        } else if (resource.cycles[cycle]) {
          const transactionTypes = new Set(memoryRequests.map(request =>
            request.operation === 'write' ? 'W' : request.prefetch ? 'P' : 'R'
          ))
          marker = resource.port === null
            ? [...transactionTypes].sort().join('/')
            : 'X'
        }
        if (resource.noLetters) marker = ''         // the folded memory: only its colours
        if (marker) {
          ctx.fillStyle = '#000'
          ctx.fillText(marker, resourceX + fontXOffset, resourceY + fontYOffset)
        }

        const linkedInstructionRows = resource.cacheLineIndex !== undefined ||
              resource.bufferType === 'write' ||
              resource.port === null
            ? []
            : resource.bufferType === 'fill' && bufferEntry?.valid
              ? bufferEntry.instruction_indices
            : resource.cycles[cycle]
            ? portUsageInstrByPort
              ? portUsageInstrByPort[String(resource.port)]?.[cycle] ?? []
              : (portUsageInstr[cycle] ?? []).filter(rowIndex =>
                  Number(instructions[rowIndex]?.[3]) === Number(resource.port))
            : []
        const linkedResourceRows = resource.port === null
          ? resourceRows.flatMap((bufferResource, resourceIndex) => {
              if (!bufferResource.bufferType) return []
              const matchingOperation = bufferResource.bufferType === 'write'
                ? 'write'
                : 'read'
              const bufferEntry = bufferResource.bufferStates[cycle]?.[bufferResource.bufferIndex]
              return bufferEntry?.valid &&
                  memoryRequests.some(request =>
                    (request.operation === 'write' ? 'write' : 'read') === matchingOperation &&
                    request.address === bufferEntry.address
                  )
                ? [resourceIndex]
                : []
            })
          : []
        interactiveCells.push({
          x: resourceX,
          y: resourceY,
          colIdx: cycle,
          rowIdx: -2,
          cellType: 'resource-cycle',
          resourceIndex: resourceRowIndex,
          ports: resource.port !== undefined && resource.port !== null ? [String(resource.port)] : [],
          linkedInstructionRows,
          linkedResourceRows,
          tooltip: resource.storeBuffer
            ? t('Store buffer: {u} of {n} entries ({s} stores in the ROB, {r} retired waiting to be written into the cache)',
                { u: sbUsed, n: resource.capacity, s: sbSnap?.stores ?? 0, r: sbSnap?.retired.length ?? 0 }) +
              (sbSnap?.head_state && SB_HEAD_TEXT[sbSnap.head_state]
                ? ' · ' + t(SB_HEAD_TEXT[sbSnap.head_state], { s: rowId(sbSnap.retired[0]) }) : '')
            : resource.bufferType && !bufferEntry?.valid
            ? t(resource.bufferType === 'fill' ? 'Fill buffer {i}: empty' : 'Write buffer {i}: empty', { i: resource.bufferIndex })
            : resource.bufferType === 'fill'
              ? t('Fill block {a}', { a: blockName(bufferEntry.address) }) + (bufferEntry.prefetch ? ' · ' + t('prefetch') : '') + ` (${bufferEntry.state}` +
                ((list) => (list.length ? `; ${t('waiting instructions {list}', { list: list.map(rowId).join(', ') })}` : ''))(
                  (bufferEntry.instruction_indices ?? []).filter(r => waitingAt(r, cycle))) + ')'
            : resource.bufferType === 'write'
              ? t('Write dirty block {a}', { a: blockName(bufferEntry.address) }) + ` (${bufferEntry.state})`
            : resource.cacheLineIndex !== undefined
            ? !cacheLine?.valid
              ? t('Cache line {i}: empty', { i: resource.cacheLineIndex })
              : t('Block {a}', { a: blockName(cacheLine.address) }) + ` (${cacheLine.dirty ? t('dirty') : t('clean')}; ` +
              `${cacheLine.loading ? t('loading') : t('ready')}; ` + (cacheLine.prefetched ? `${t('prefetched, not used yet')}; ` : '') +
                `${t('LRU rank {r}', { r: cacheLine.lru })})`
            : resource.port !== null && resource.port !== undefined
            ? linkedInstructionRows.length
              ? t('P{p}: used by {list}', { p: resource.port,
                  list: linkedInstructionRows.map(row => instrId(row)).join(', ') })
              : t('P{p}: free', { p: resource.port })
            : !memoryRequests.length
            ? t('MM: no transfer')
            : memoryRequests
                .map(({ operation, address, instruction_index: own, instruction_indices: waiting, cycle: start, duration, prefetch }) => {
                  const busCycle = ` · ${t('bus cycle {k} of {d} (memory issue time)', { k: cycle - start + 1, d: duration })}`
                  if (operation === 'write')
                    return t('Write dirty block {a}', { a: blockName(address) }) + busCycle
                  // (only the instructions that have already missed: the next ones join it later)
                  const who = [...new Set([own, ...(waiting ?? [])].filter(r => Number.isInteger(r) && r >= 0 &&
                                (waitingAt(r, cycle) || (r === own && operation === 'read_for_write'))))]
                  return t(operation === 'read_for_write' ? 'Read block for writing at addr {a}' : 'Read block {a}', { a: blockName(address) }) +
                         (prefetch ? ' · ' + t('prefetch') : '') +
                         (who.length ? ' (' + t('for {list}', { list: who.map(rowId).join(', ') }) + ')' : '') + busCycle
                })
                .join('\n') +
              // why the data is not there at the end of the m cycles of the bus
              '; ' + t('minimum time-to-use is {p} cycles (miss penalty)', { p: simState.simulatedProcess?.mPenalty })
        })
      }
    }

    // ************************************************************************************
    //   for each inst. & for each cycle, write cell into canvas and push interactive cells
    // ************************************************************************************
    const compact = isCompact()
    let prevShownIter = null
    for (const [rowIdx, [loopIter, instrIdx, startCycle, port, states, pythonCriticalCycles, addr, flags]] of instructions.entries())
    {
      const iter = iterKeys?.[rowIdx] ?? loopIter
      if (rowIdx >= totalInstr) break

      // Compute background color based on iteration number (wrong-path instructions in grey)
      const wrongPath = !!flags?.wrong
      const rowBg = wrongPath ? "#e4e4e4" : iter >= 0 ? `hsl(${(iter * 80) % 360}, 50%, 90%)` : "#ffffff";
      const criticalCycles = visibleCriticalCycles?.[rowIdx] ?? pythonCriticalCycles
      // a memory access, from the type of the instruction (its execution is shown with E)
      const instr = instrAt(instrIdx)
      const memoryOperation = /MEM/.test(instr?.type ?? '')
        ? (instr.oper === 'STORE' ? 'Store to' : instr.oper === 'LOAD' ? 'Load from' : instr.oper === 'PREFETCH' ? 'Prefetch of' : null)
        : null

      // a row not drawn (compact view): only its first cell is kept (far away), for the texts
      const drawn = slotOfRow[rowIdx] >= 0
      let   x = padX;
      const y = drawn ? rowTop(rowIdx) : -1e6

      let initCol   = startCycle
      let lengthCol = states.length

      interactiveCells.push({
        x, y,
        width: labelW,
        colIdx: -1,
        rowIdx,
        initCol: startCycle,
        lengthCol: states.length,
        instrIdx,
        iter,
        port,
        addr,
        latency: instr?.latency,
        instructionText: instr?.text,
        rep: flags?.rep,
        memoryOperation,
        wrongPath,
        mispredicted: !!flags?.mispredicted,
        critical: criticalCycles.length > 0,
        criticalCycles: criticalCycles.length
      })
      if (!drawn) continue

      // First cell is instruction number (compact view: the iterations alternate two light backgrounds)
      const compactBg = wrongPath ? '#ececec' : (iter % 2 ? '#eef2f7' : '#ffffff')
      ctx.fillStyle   = flags?.mispredicted ? "#ffb870" : compact ? compactBg : rowBg;   // mispredicted branch: orange label
      ctx.strokeStyle = "#bbb";
      ctx.lineWidth   = 1;
      ctx.fillRect    (x, y, labelW, cellH);
      ctx.strokeRect  (x, y, labelW, cellH);
      ctx.fillStyle = wrongPath ? "#777" : "#000"
      // PREFETCH: the colour of what it did (the first column), and a mark on the LOAD that used its block
      const pfRec = compact ? prefetchInfo?.ofPrefetch.get(rowIdx) : null
      const pfColor = pfRec ? prefetchColor(pfRec) : null
      const pfLoad = compact ? prefetchInfo?.ofLoad.get(rowIdx) : null
      if (pfColor) {
        ctx.fillStyle = pfColor
        ctx.fillRect(x + 1, y + 1, labelW - 2, cellH - 2)
        ctx.fillStyle = wrongPath ? "#777" : "#000"
      }
      if (pfLoad) {
        ctx.fillStyle = prefetchColor(prefetchInfo.ofPrefetch.get(pfLoad.pf))
        ctx.fillRect(x + 1, y + 1, Math.max(4, Math.round(labelW / 6)), cellH - 2)
        ctx.fillStyle = wrongPath ? "#777" : "#000"
      }
      if (compact) {                 // the compact view: only the number, centred
        ctx.textAlign = 'center'
        ctx.fillText(labelText(instrIdx, instr?.text), x + labelW / 2, y + fontYOffset)
        ctx.textAlign = 'left'
      } else ctx.fillText(labelText(instrIdx, instr?.text), x + fontXOffset, y + fontYOffset)

      // a new call of the loop (repetitions): a line above its first row
      if (rowIdx > 0 && Number.isFinite(flags?.rep) && flags.rep !== instructions[rowIdx - 1]?.[7]?.rep) {
        ctx.save()
        ctx.strokeStyle = '#3b6fb6'
        ctx.lineWidth   = 3
        ctx.beginPath()
        ctx.moveTo(padX, y - 1.5)   // above the cells of this row, which are drawn next
        ctx.lineTo(padX + labelW + totalCycles * cellW, y - 1.5)
        ctx.stroke()
        ctx.restore()
      }

      x += labelW
      const cellOf = (i, ch) => ({
        x: padX + labelW + i * cellW, y,
        colIdx: i,
        rowIdx,
        initCol, lengthCol,
        initRow: initRowList[i],
        lengthRow: lengthRowList[i],
        char: ch, bg: ch === 'W' && flags?.mispredicted ? '#ffd600' : rowBg,
        ink: wrongPath ? '#777' : criticalCycles.includes(i - startCycle) && timelineOptions.critical ? 'red' : '#000',
        // the character shown: the waits for the memory by what they wait for (f b m s c)
        shown: memoryLetter(ch, waitDetails.get(`${rowIdx}:${i}`)?.buffer_state),
        first_exec_stage: ch === 'E' && states[i - startCycle - 1] !== 'E',
        critical: criticalCycles.includes(i - startCycle),
        port: portByInstructionCycle.get(`${rowIdx}:${i}`) ?? port,
        instrIdx,
        addr,
        memoryOperation,
        waitDetail: waitDetails.get(`${rowIdx}:${i}`)
      })

      if (compact) {
        // Compact view: colours by meaning, no letters. E: dark grey (critical: red); the waits for
        // the memory: purple (critical: dark purple); the rest of the life of the instruction (D to
        // R): a thin line (critical: red); the W of a mispredicted branch: yellow
        ctx.fillStyle = compactBg
        ctx.fillRect(x, y, totalCycles * cellW, cellH)
        if (prevShownIter !== null && iter !== prevShownIter) {     // a new iteration: a thin line above
          ctx.fillStyle = '#b8c4d6'
          ctx.fillRect(padX, y, labelW + totalCycles * cellW, 1)
        }
        prevShownIter = iter
        const mid = y + Math.floor(cellH / 2)
        // (no red: the critical path has its own view. In it, only the cells of the path are drawn
        // and can be selected; the line from D to R stays)
        const pathOnly = criticalOnlyView()
        for (let k = 0; k < states.length && startCycle + k < totalCycles; k++) {
          const i = startCycle + k, ch = states[k]
          const cell = cellOf(i, ch)
          const cx = cell.x
          // (a PREFETCH, with PREFETCH: its execution and its wait for a fill buffer, in its colour)
          const pfCell = pfColor && (ch === 'E' || ch === '!')
          if (pathOnly && !cell.critical && !pfCell) {
            ctx.fillStyle = '#a8a8a8'
            ctx.fillRect(cx, mid, cellW, 1)
            continue
          }
          interactiveCells.push(cell)
          if (ch === 'E') {
            ctx.fillStyle = pfColor ?? '#555'
            ctx.fillRect(cx, y + 2, cellW, cellH - 4)
          } else if (['!', '2', ':', '@'].includes(ch)) {
            ctx.fillStyle = pfColor ?? '#c9a0dc'
            ctx.fillRect(cx, y + 3, cellW, cellH - 6)
          } else if (ch === 'W' && flags?.mispredicted) {
            ctx.fillStyle = '#ffd600'
            ctx.fillRect(cx, y, cellW, cellH)
          } else if (pathOnly) {                 // a cell of the path that is not executing (D, R, a wait)
            ctx.fillStyle = '#9e9e9e'
            ctx.fillRect(cx, y + Math.round(cellH / 3), cellW, Math.max(2, Math.round(cellH / 3)))
          } else {
            ctx.fillStyle = '#a8a8a8'
            ctx.fillRect(cx, mid, cellW, 1)
          }
        }
        if (pfRec?.outcome === 'cancelled') {   // a PREFETCH cancelled: crossed out
          ctx.fillStyle = '#b71c1c'
          ctx.fillRect(padX + labelW + startCycle * cellW, mid - 1, Math.min(states.length, totalCycles - startCycle) * cellW, 2)
        }
        continue
      }

      for (let i = 0; i < totalCycles; ) {
        let ch        = ' '
        let currColor = wrongPath ? "#777" : "#000"

        // register interactive cell & check critical
        let shownCh = ' '
        if (i >= startCycle && i < startCycle+lengthCol) {
          ch  = states[i-startCycle];
          const cell = cellOf(i, ch)
          shownCh = cell.shown
          if (cell.critical && timelineOptions.critical) currColor = "red"
          interactiveCells.push(cell)
        }

        // a mispredicted branch is resolved in its W: a very visible cell
        const mispredictedW = ch === 'W' && !!flags?.mispredicted
        ctx.fillStyle   = mispredictedW ? '#ffd600' : rowBg;
        ctx.strokeStyle = "#bbb";
        ctx.lineWidth   = 1;
        ctx.fillRect    (x, y, cellW, cellH);
        ctx.strokeRect  (x, y, cellW, cellH);
        if (mispredictedW) {
          ctx.strokeStyle = '#e65100'
          ctx.lineWidth   = 3
          ctx.strokeRect(x + 1.5, y + 1.5, cellW - 3, cellH - 3)
          ctx.lineWidth   = 1
        }
        ctx.fillStyle = currColor;
        ctx.fillText    (shownCh === '.' ? '·' : shownCh, x + fontXOffset, y + fontYOffset);

        i++;
        x += cellW;
      }
    }
    if (criticalOnlyView() && criticalLinksOfRow) drawCriticalLinks(ctx)
    if (prefetchInfo) drawPrefetchLinks(ctx)
    if (moreRowsBelow) drawMoreRows(ctx)
    drawSelectedCell()
  }
  // "timeline:iterations=N": under the rows shown, a row ⋮ (the timeline goes on)
  function drawMoreRows(ctx) {
    const y = padY + (shownRows.length + resourceRowCount + 1) * cellH
    ctx.save()
    ctx.fillStyle = '#555'
    ctx.font = `bold ${Math.round(fontSize * 1.3)}px sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const x of [padX + labelW / 2, padX + labelW + 3.5 * cellW, padX + labelW + 10.5 * cellW]) ctx.fillText('⋮', x, y + cellH / 2)
    ctx.restore()
  }

  // ---- PREFETCH (compact view) ----
  // the colour of what a PREFETCH did: strong when the LOAD that used its block is on the critical path
  const PREFETCH_COLORS = { useful: ['#00897b', '#80cbc4'], late: ['#ef6c00', '#ffcc80'], unused: ['#8d8d8d', '#8d8d8d'],
                            cancelled: ['#e57373', '#e57373'], redundant: ['#cfd8dc', '#cfd8dc'] }
  function prefetchColor(rec) {
    const c = PREFETCH_COLORS[rec?.outcome] ?? PREFETCH_COLORS.unused
    return rec?.load !== null && rec?.load !== undefined && prefetchInfo?.critical.has(rec.load) ? c[0] : c[1]
  }
  // the link of a PREFETCH with the LOAD that used its block: from its W (its request got a fill
  // buffer) to the first E of the LOAD (in time: it hits) or to its 2 (late: it waits for the request)
  function prefetchLink(row) {
    const x = prefetchInfo?.ofLoad.get(row) ?? null
    const pf = x ? x.pf : row
    const rec = prefetchInfo?.ofPrefetch.get(pf)
    if (!rec || rec.load === null) return null
    const [, , pStart, , pStates] = timeline.value.instructions[pf]
    const [, , lStart, , lStates] = timeline.value.instructions[rec.load]
    const w = pStates.indexOf('W'), k = rec.outcome === 'late' ? lStates.indexOf('2') : lStates.indexOf('E')
    return { kind: rec.outcome === 'late' ? 'prefetch' : 'prefetch-useful',
             from: { row: pf, col: pStart + (w >= 0 ? w : Math.max(0, pStates.lastIndexOf('E'))) },
             to: { row: rec.load, col: lStart + Math.max(0, k) } }
  }
  // the links of the LOADs of the critical path (the ones of the others: pointing at them)
  function drawPrefetchLinks(ctx) {
    for (const load of prefetchInfo.critical) {
      if (criticalLinksOfRow?.get(load)?.kind === 'prefetch') continue     // (already drawn)
      const link = prefetchLink(load)
      if (link) drawLinkArrow(ctx, link)
    }
  }
  // what a PREFETCH did, or where the block of a LOAD came from (the status line)
  function prefetchRowText(row) {
    if (!prefetchInfo) return ''
    const rec = prefetchInfo.ofPrefetch.get(row)
    const crit = (load) => prefetchInfo.critical.has(load) ? ' (' + t('a LOAD of the critical path') + ')' : ''
    if (rec) {
      const l = rec.load !== null ? instrId(rec.load) : ''
      switch (rec.outcome) {
        case 'useful':    return t('PREFETCH in time: the LOAD {l} hits in its block', { l }) + crit(rec.load)
        case 'late':      return t('late PREFETCH: the LOAD {l} waits for its request', { l }) + crit(rec.load)
        case 'cancelled': return t('PREFETCH cancelled: it waited for a fill buffer while a LOAD missed')
        case 'redundant': return t('redundant PREFETCH: its block was in the cache or on the way')
        default:          return t('PREFETCH not used: its block came, and no LOAD used it')
      }
    }
    const x = prefetchInfo.ofLoad.get(row)
    if (!x) return ''
    return (x.kind === 'late' ? t('it waits for the request of the late PREFETCH {p}', { p: instrId(x.pf) })
                              : t('its block was brought in time by the PREFETCH {p}: it hits', { p: instrId(x.pf) })) + crit(row)
  }

  // the kinds of time of the critical path (criticalSummary), and the colour of their chips
  const PATH_CHIPS = { execution: 'producer', memory: 'memory', port: 'port', dispatch: 'consumer', retire: 'blocker',
                       rob: 'blocker', sb: 'blocker', branch: 'blocker', prefetch: 'memory' }
  function pathGroupName(kind) {
    return { execution: t('execution'), memory: t('memory'), port: t('ports'), dispatch: t('dispatch'), retire: t('retire'),
             rob: 'ROB', sb: t('store buffer'), branch: t('branches'), prefetch: t('late PREFETCH') }[kind] ?? kind
  }
  // ---- Critical path only (compact view): the links between its rows, and the bands of the ROB ----
  // link: { kind, from: { row, col }, to: { row, col } }: the cell of the instruction that held the
  // other one back, and the cell of the one held back
  const LINK_COLORS = { data: '#1565c0', port: '#ad1457', block: '#7b1fa2', fill: '#7b1fa2', dispatch: '#2e7d32',
                        retire: '#616161', rob: '#e65100', sb: '#795548', branch: '#f9a825', other: '#616161',
                        prefetch: '#ef6c00', 'prefetch-useful': '#00897b' }
  // the cycle of a stage of a row: D, its first E, R; the result of a row: the cycle before its W
  function stageCol(row, stage) {
    const [, , start, , states] = timeline.value.instructions[row]
    const k = stage === 0 ? 0 : states.indexOf(stage === 1 ? 'E' : 'R')
    return start + (k >= 0 ? k : states.length - 1)
  }
  function resultCol(row) {
    const [, , start, , states] = timeline.value.instructions[row]
    const w = states.indexOf('W')
    return start + (w > 0 ? w - 1 : states.lastIndexOf('E'))
  }
  // the rows of the path and the link into each one: from the causes (RVCAT records them), or from
  // the graph of an older RVCAT (the stages of the link give its cells)
  function pathLinksOf(vcp, instructions) {
    const links = new Map()
    if (vcp.causes) {
      for (const l of vcp.causes.links) if (!links.has(l.to.row)) links.set(l.to.row, l)
      vcp.rows = [...vcp.causes.cells.keys()].sort((a, b) => a - b)
    } else {
      const steps = computeCriticalSteps(vcp.graph, instructions, vcp.target)
      for (const [row, l] of criticalLinks(steps))
        links.set(row, { kind: l.kind, from: { row: l.from, col: l.kind === 'data' ? resultCol(l.from) : stageCol(l.from, l.fromStage) },
                         to: { row, col: stageCol(row, l.toStage) } })
      vcp.rows = [...new Set(steps.map(st => st.row))].sort((a, b) => a - b)
    }
    vcp.links = links
  }
  function drawCriticalLinks(ctx) {
    const colX = (col) => padX + labelW + col * cellW
    ctx.save()
    // the bands: the instructions between two rows linked by the ROB
    ctx.font = `${fontSize}px sans-serif`
    ctx.textBaseline = 'top'
    for (const [slot, n] of gapBands) {
      const y = padY + (slot + resourceRowCount + 1) * cellH
      ctx.fillStyle = '#fff3e0'
      ctx.fillRect(padX, y, labelW + totalCycles * cellW, cellH)
      const next = shownRows[slot + 1]
      const text = t('··· {n} instructions in the ROB ···', { n })
      const x = Math.max(padX + labelW + 4, colX(next >= 0 ? stageCol(next, 0) : 0) - ctx.measureText(text).width - 8)
      ctx.fillStyle = '#b34700'
      ctx.fillText(text, x, y + Math.max(0, Math.round((cellH - fontSize) / 2)))
    }
    // the links: from the cell of the one that held back to the cell of the one held back
    for (const link of criticalLinksOfRow.values()) drawLinkArrow(ctx, link)
    ctx.restore()
  }
  // an arrow from the cell that held back to the cell held back (the colour of its kind)
  function drawLinkArrow(ctx, link) {
    const colX = (col) => padX + labelW + col * cellW
    const row = link.to.row
    if (!(slotOfRow[row] >= 0) || !(slotOfRow[link.from.row] >= 0)) return
    const forward = link.from.col < link.to.col
    const x1 = colX(link.from.col) + (forward ? cellW : cellW / 2)
    const x2 = colX(link.to.col) + (forward ? 0 : cellW / 2)
    const y1 = rowTop(link.from.row) + cellH / 2, y2 = rowTop(row) + cellH / 2
    const color = LINK_COLORS[link.kind] ?? LINK_COLORS.other
    ctx.save()
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 1.5
    ctx.setLineDash(link.kind === 'rob' ? [5, 3] : [])
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.bezierCurveTo(x1 + Math.max(6, (x2 - x1) / 2), y1, x2 - Math.max(6, (x2 - x1) / 2), y2, x2, y2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()                       // the head of the arrow
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - 6, y2 - 3.5)
    ctx.lineTo(x2 - 6, y2 + 3.5)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
  // the link of a row of the critical path with the instruction that held it back, explained
  function criticalLinkText(row) {
    const link = criticalOnlyView() && timelineOptions.critical ? criticalLinksOfRow?.get(row) : null
    return link ? linkText(link) : ''
  }
  // The other views (V2): a cell of the critical path reached from another instruction (the one
  // that held it back): its link (null: it follows its own instruction, or it is not critical)
  function causeOfCell(cell) {
    // (only when the critical path is drawn: a lesson that has not presented it does not name it)
    if (criticalOnlyView() || !timelineOptions.critical || !cell || cell.cellType || cell.colIdx < 0 || !cell.critical) return null
    return visibleCriticalPath?.linkAt?.get(`${cell.rowIdx}:${cell.colIdx}`) ?? null
  }
  function linkText(link) {
    const from = link.from.row
    const a = instrId(from), p = simState.simulatedProcess ?? {}
    switch (link.kind) {
      case 'data': {
        const r = timeline.value.instructions[from]
        const waits = [...String(r[4])].filter(ch => '!2:@'.includes(ch)).length
        return t('critical path: it uses the result of {a} (latency {l})', { a, l: instrAt(r[1])?.latency ?? '?' }) +
               (waits ? ' · ' + t('{a} waited {n} cycles for the memory', { a, n: waits }) : '')
      }
      case 'port':     return t('critical path: it waits for a port that {a} uses in that cycle', { a })
      case 'block':    return t('critical path: a secondary miss: its block is brought by the miss of {a}', { a })
      case 'fill':     return t('critical path: no fill buffer was free: it gets one when {a} receives its data and frees it', { a })
      case 'prefetch': return t('critical path: a late PREFETCH: it waits for the block that {a} requested', { a })
      case 'dispatch': return t('critical path: it is dispatched in program order after {a} (up to {w} per cycle)', { a, w: p.dispatch })
      case 'retire':   return t('critical path: it retires in program order after {a} (up to {w} per cycle)', { a, w: p.retire })
      case 'rob':      return t('critical path: the ROB is full ({n} entries): it is dispatched when {a}, the oldest instruction, retires and frees its entry', { a, n: p.ROBsize })
      case 'sb':       return t('critical path: the store buffer is full: it is dispatched when {a}, the oldest store, leaves it', { a })
      case 'branch':   return t('critical path: it waits for the mispredicted branch {a} and its penalty ({n} cycles)', { a, n: p.bPenalty ?? '?' })
      default:         return t('critical path: it follows {a}', { a })
    }
  }
  function drawSelectedCell() {
    const cell = selectedCell.value
    if (!cell || (!cell.cellType && cell.rowIdx >= 0 && !isCompact())) return         // (see drawCursor)
    const ctx = worldOverlay.getContext('2d')
    if (!ctx) return
    ctx.save()
    ctx.fillStyle = 'rgba(255, 165, 0, 0.35)'
    ctx.strokeStyle = '#e67e00'
    ctx.lineWidth = 2
    const width = cell.width ?? cellW
    ctx.fillRect(cell.x, cell.y, width, cellH)
    ctx.strokeRect(cell.x, cell.y, width, cellH)
    ctx.restore()
  }

  function drawHoverOverlay(
    row,
    col,
    initRow,
    lengthRow,
    initCol,
    lengthCol,
    linkedInstructionRows = null,
    linkedCycle = null,
    linkedResourceRows = null
  ) {
    const ctx = worldOverlay.getContext('2d')
    ctx.clearRect(0, 0, worldOverlay.width, worldOverlay.height)
    markedResRows = new Set()

    drawSelectedCell()

    ctx.strokeStyle = 'red'
    ctx.lineWidth   = 1

    // Highlight the corresponding instruction cells when hovering a resource row.
    if (linkedInstructionRows) {
      for (const linkedRow of linkedInstructionRows) {
        if (linkedRow < 0 || linkedRow >= totalInstr || slotOfRow[linkedRow] < 0) continue
        const x = padX + labelW + linkedCycle * cellW
        const y = rowTop(linkedRow)
        ctx.fillStyle = 'rgba(255, 0, 0, 0.2)'
        ctx.fillRect(x, y, cellW, cellH)
        ctx.strokeRect(x, y, cellW, cellH)
      }
    }
    if (linkedResourceRows) {
      for (const linkedRow of linkedResourceRows) {
        const x = padX + labelW + linkedCycle * cellW
        const y = padY + (linkedRow + 1) * cellH
        noteResourceY(y)
        ctx.fillStyle = 'rgba(255, 0, 0, 0.2)'
        ctx.fillRect(x, y, cellW, cellH)
        ctx.strokeRect(x, y, cellW, cellH)
      }
    }

    // highlight column (cycle): only when the header of a cycle is pointed
    if (col !== null) {             // the rows drawn among initRow .. initRow + lengthRow - 1
      const inRange = shownRows.filter(r => r >= initRow && r < initRow + lengthRow)
      if (inRange.length) {
        const top = rowTop(inRange[0])
        ctx.strokeRect(padX + labelW + col*cellW, top, cellW, rowTop(inRange[inRange.length - 1]) + cellH - top)
      }
    }

    // highlight row (instruction)
    if (row !== null && slotOfRow[row] >= 0) {
      let length = Math.min(lengthCol, totalCycles-initCol)
      ctx.strokeRect(
        padX + labelW + initCol*cellW,
        rowTop(row),
        length*cellW,
        cellH
      )
    }
  }

  // ---- Hover and click (detailed mode) ----
  // Hover: highlights in the timeline, the Program panel and the Processor panel, and a status line.
  // Click: the cell is pinned (its highlights stay while the mouse moves) and explained in the
  // panel of details. A second click on it, a click outside the cells or Esc release it.
  const pinned  = ref(null)          // details of the pinned cell
  let resourceLayout    = []         // resource rows of the last drawing (ports, MM, cache lines, buffers, SB)
  let resourceDetail    = []         // all the detailed rows of the resources (also the folded ones)
  let cacheLinesByCycle = []         // lines of the cache in each cycle
  let focusedCell = null
  const COLORS = {
    self:     ['rgba(255, 213, 79, 0.55)', '#c79100'],   // the instruction of the cell
    producer: ['rgba(21, 101, 192, 0.22)', '#1565c0'],   // instructions it waits for (data)
    port:     ['rgba(245, 124, 0, 0.25)', '#e65100'],    // ports, and the instructions that use them
    blocker:  ['rgba(97, 97, 97, 0.25)', '#424242'],     // older instruction that has not finished
    consumer: ['rgba(46, 125, 50, 0.22)', '#2e7d32'],    // instructions that receive its result
    memory:   ['rgba(123, 31, 162, 0.22)', '#7b1fa2'],   // memory: block, fill buffer, MM, store buffer
    block:    ['rgba(213, 0, 249, 0.20)', '#c000e0'],    // where a block comes from (strong lilac)
  }

  // ---- Memory instructions: the block, hit or miss, and the resources it uses ----
  function memoryInfo(row) {
    const header = interactiveCells.find(c => c.rowIdx === row && c.colIdx === -1)
    if (!header?.memoryOperation || !cacheEnabled.value || !(header.addr >= 0)) return null
    const blk  = Number(simState.simulatedProcess?.blkSize) || 64
    const block = Math.floor(header.addr / blk) * blk
    const reads = (timeline.value?.resource_usage?.mm_requests ?? []).filter(q => q.operation !== 'write' && q.address === block)
    if (header.memoryOperation === 'Prefetch of')     // a PREFETCH: it requested its block, or nothing to do
      return { store: false, prefetch: true, addr: header.addr, block,
               result: reads.some(q => q.prefetch_index === row) ? 'requested'
                     : (timeline.value?.wait_details ?? []).some(d => d.instruction_index === row && d.reason === 'prefetch-cancelled') ? 'cancelled'
                     : 'present' }
    let result = 'hit'
    // (a LOAD that joins the request of a PREFETCH: the PREFETCH requested the block)
    if (reads.some(q => q.instruction_index === row && !(Number.isInteger(q.prefetch_index) && q.prefetch_index !== row))) result = 'primary'
    else if (reads.some(q => (q.instruction_indices ?? []).includes(row))) result = 'secondary'
    else if (resourceLayout.some(res => res.bufferType === 'fill' &&
             res.bufferStates.some(slots => (slots?.[res.bufferIndex]?.instruction_indices ?? []).includes(row) &&
                                            slots[res.bufferIndex].address === block))) result = 'secondary'
    return { store: header.memoryOperation === 'Store to', addr: header.addr, block, result }
  }
  // The address and the block; the hit or the miss only from the cycle in which it happens (col;
  // -1: the instruction as a whole). A LOAD: its first ! or 2, or (a hit) its last E; a STORE: the
  // cycle in which it is written from the store buffer into the cache
  function memoryText(m, col = -1, row = null) {
    const where = (m.store ? 'STORE' : m.prefetch ? 'PREFETCH' : 'LOAD') + ' ' + t('addr {a}, block {b}', { a: m.addr, b: blockName(m.block) })
    const when = row === null ? null : memoryResultCycle(row, m)
    if (col >= 0 && (when === null || col < when)) return where
    if (m.prefetch)
      return where + ': ' + (m.result === 'requested'
        ? t('the block is requested to MM (the PREFETCH waits for a fill buffer, not for the block)')
        : m.result === 'cancelled' ? t('it was cancelled before getting a fill buffer (a miss of a LOAD or a STORE had priority): the block is not requested')
        : t('the block is in the cache or on the way: nothing to do'))
    return where + ': ' + (m.store   // a STORE accesses the cache from the store buffer, after it retires
      ? (m.result === 'hit' ? t('its block is in the cache when it is written') : t('write miss: its block is requested when it is written, after it retires'))
      : m.result === 'hit' ? t('hit') : m.result === 'primary' ? t('primary miss (it requests the block)') : t('secondary miss (the block is already coming)'))
  }
  function memoryResultCycle(row, m) {
    if (m.store) return storeWriteCycle(row)
    const cells = rowCells(row).sort((a, b) => a.colIdx - b.colIdx)
    const miss = cells.find(c => c.char === '!' || c.char === '2')
    if (miss) return miss.colIdx
    const execs = cells.filter(c => c.char === 'E')
    return execs.length ? execs[execs.length - 1].colIdx : null
  }
  // The fill buffer and the line of the cache that hold a block in a cycle ('F1', 'C3'; null: none, or
  // the lines are not known: the compact view does not ask for them)
  function fillOf(block, col, row = null) {
    const res = resourceDetail.find(r => r.bufferType === 'fill' && bufHolds(r, col, block) &&
                                         (row === null || (slotOf(r, col).instruction_indices ?? []).includes(row)))
              ?? resourceDetail.find(r => r.bufferType === 'fill' && bufHolds(r, col, block))
    return res ? `F${res.bufferIndex}` : null
  }
  function lineOf(block, col) {
    const res = resourceDetail.find(r => r.cacheLineIndex !== undefined && lineHolds(r, col, block))
    return res ? `C${res.cacheLineIndex}` : null
  }
  // ---- The rows of the resources that a block or an instruction uses ----
  // the row (in resourceLayout) where a detailed resource row is shown: itself, or its folded
  // group; -1 when it is hidden (the memory folded)
  function shownRowOf(res) {
    const i = resourceLayout.indexOf(res)
    return i >= 0 ? i : resourceLayout.findIndex(r => r.members?.includes(res))
  }
  function markResCell(ctx, res, col, kind = 'memory') {
    const ri = res ? shownRowOf(res) : -1
    if (ri < 0 || col < 0 || col >= totalCycles) return
    markRect(ctx, padX + labelW + col * cellW, padY + (ri + 1) * cellH, cellW, kind)
  }
  const mmRes      = () => resourceDetail.find(r => r.port === null && r.label === 'MM')
  const mmAt       = (col) => (mmRes()?.requests ?? []).filter(q => col >= q.cycle && col < q.cycle + q.duration)
  const lineHolds  = (res, col, block) => { const l = cacheLinesByCycle[col]?.[res.cacheLineIndex]; return !!l?.valid && l.address === block }
  const slotOf     = (res, col) => res.bufferStates?.[col]?.[res.bufferIndex]
  const bufHolds   = (res, col, block) => { const e = slotOf(res, col); return !!e?.valid && e.address === block }
  // the cells of a block in a cycle: the lines of the cache, the fill / write buffers and the
  // transfers of MM (read / write) that hold it; and the instructions that wait for it in a fill
  function markBlockAt(ctx, block, col, { cache = false, fill = false, write = false, mm = null, waiting = false } = {}) {
    for (const res of resourceDetail) {
      if (cache && res.cacheLineIndex !== undefined && lineHolds(res, col, block)) markResCell(ctx, res, col)
      if (fill && res.bufferType === 'fill' && bufHolds(res, col, block)) markResCell(ctx, res, col)
      if (write && res.bufferType === 'write' && bufHolds(res, col, block)) markResCell(ctx, res, col)
      if (waiting && res.bufferType === 'fill' && bufHolds(res, col, block))
        for (const r of slotOf(res, col).instruction_indices ?? []) markCell(ctx, r, col, 'memory')
    }
    if (mm && mmAt(col).some(q => q.address === block && (mm === 'any' || (q.operation === 'write') === (mm === 'write'))))
      markResCell(ctx, mmRes(), col)
  }
  // A cell of a row of the resources: the cells related to it in the same cycle
  function markResourceRelations(ctx, cell) {
    const res = resourceLayout[cell.resourceIndex], col = cell.colIdx
    if (!res) return false
    // the block (or blocks, MM) of the cell: all its cells linked to this one, with arrows
    for (const block of blocksOfResourceCell(res, col)) markBlockEpisode(ctx, block, res, col)
    if (res.cacheLineIndex !== undefined) {
      const line = cacheLinesByCycle[col]?.[res.cacheLineIndex]
      if (!line?.valid) return true
      if (line.loading) markBlockAt(ctx, line.address, col, { fill: true, mm: 'read', waiting: true })
      else for (const c of interactiveCells)          // the accesses to the block in this cycle (hits)
        if (!c.cellType && c.colIdx === col && c.char === 'E' && execCycleOf(c) === 1 && memoryInfo(c.rowIdx)?.block === line.address)
          markCell(ctx, c.rowIdx, col, 'memory')
      return true
    }
    if (res.bufferType) {
      const e = slotOf(res, col)
      if (!e?.valid) return true
      if (res.bufferType === 'fill') markBlockAt(ctx, e.address, col, { cache: true, mm: 'read', waiting: true })
      else markBlockAt(ctx, e.address, col, { mm: 'write' })
      return true
    }
    if (res.port === null) {                            // a transfer of MM: its buffer, line and instructions
      for (const q of mmAt(col)) {
        if (q.operation === 'write') markBlockAt(ctx, q.address, col, { write: true })
        else {
          markBlockAt(ctx, q.address, col, { fill: true, cache: true, waiting: true })
          if (Number.isInteger(q.instruction_index)) markCell(ctx, q.instruction_index, col, 'memory')
        }
      }
      return true
    }
    return false
  }

  // ---- A block in the rows of the memory: its episode, the cells of the block that follow each
  // other (its fill buffer, its transfers of MM, its line of the cache, its write buffer), linked
  // by arrows; and the waits (! f 2 : @) of the instructions that use it ----
  function blocksOfResourceCell(res, col) {
    if (res.members) return []         // a folded group: its rows, unfolded, show each block
    if (res.cacheLineIndex !== undefined) {
      const line = cacheLinesByCycle[col]?.[res.cacheLineIndex]
      return line?.valid ? [line.address] : []
    }
    if (res.bufferType) {
      const e = slotOf(res, col)
      return e?.valid ? [e.address] : []
    }
    if (res.port === null) return [...new Set(mmAt(col).map(q => q.address))]
    return []
  }
  // the runs of consecutive cycles in which each detailed row of the memory holds a block, and the
  // transfers of MM of the block
  function blockRuns(block) {
    const runs = []
    for (const res of resourceDetail) {
      if (res.cacheLineIndex === undefined && !res.bufferType) continue
      const holds = (col) => res.cacheLineIndex !== undefined ? lineHolds(res, col, block) : bufHolds(res, col, block)
      let start = -1
      for (let col = 0; col <= totalCycles; col++) {
        const on = col < totalCycles && holds(col)
        if (on && start < 0) start = col
        if (!on && start >= 0) { runs.push({ res, start, end: col - 1 }); start = -1 }
      }
    }
    const mm = mmRes()
    for (const q of mm?.requests ?? [])
      if (q.address === block) runs.push({ res: mm, start: q.cycle, end: q.cycle + q.duration - 1, request: q })
    return runs
  }
  // the runs linked to the cell (res, col): those that touch it, and the ones that touch them
  function blockEpisode(block, res, col) {
    const runs = blockRuns(block)
    const seed = runs.find(r => (r.res === res || res.members?.includes(r.res) || (res.port === null && r.request)) &&
                                col >= r.start && col <= r.end)
    return seed ? episodeFrom(runs, seed) : []
  }
  // the episode of a memory instruction (a LOAD, a STORE or a PREFETCH): the fill buffer that
  // brings its block for it, or else its request to MM, or else (a hit) the line that holds the
  // block in the cycle col
  function rowEpisode(row, col) {
    const m = memoryInfo(row)
    if (!m) return null
    const runs = blockRuns(m.block)
    const waitsIn = (r) => { for (let c = r.start; c <= r.end; c++) if ((slotOf(r.res, c)?.instruction_indices ?? []).includes(row)) return true; return false }
    const seed = runs.find(r => r.res.bufferType === 'fill' && waitsIn(r)) ??
                 runs.find(r => r.request && r.request.operation !== 'write' &&
                                (r.request.instruction_index === row || r.request.prefetch_index === row || (r.request.instruction_indices ?? []).includes(row))) ??
                 runs.find(r => r.res.cacheLineIndex !== undefined && col >= r.start && col <= r.end)
    return seed ? { block: m.block, store: m.store, episode: episodeFrom(runs, seed) } : { block: m.block, store: m.store, episode: [] }
  }
  // a run and the runs that touch it, and the ones that touch them
  function episodeFrom(runs, seed) {
    const episode = [seed]
    const touches = (a, b) => a.start <= b.end + 1 && b.start <= a.end + 1
    for (let grown = true; grown;) {
      grown = false
      for (const r of runs)
        if (!episode.includes(r) && episode.some(e => touches(e, r))) { episode.push(r); grown = true }
    }
    return episode
  }
  // the cell of a row of the memory (world coordinates; null: the row is hidden)
  function resCellBox(res, col) {
    const ri = res ? shownRowOf(res) : -1
    return ri < 0 || col < 0 || col >= totalCycles ? null : { x: padX + labelW + col * cellW, y: padY + (ri + 1) * cellH }
  }
  // an arrow between two cells in any direction: from the centre of one to the border of the other
  function drawCellArrow(ctx, from, to, kind) {
    if (!from || !to || (from.x === to.x && from.y === to.y)) return
    const color = COLORS[kind][1]
    const x1 = from.x + cellW / 2, y1 = from.y + cellH / 2
    const cx = to.x + cellW / 2, cy = to.y + cellH / 2
    // (the point of the border of the target on the way from the centre of the source)
    const dx = cx - x1, dy = cy - y1
    const k = Math.min(dx ? (cellW / 2) / Math.abs(dx) : Infinity, dy ? (cellH / 2) / Math.abs(dy) : Infinity)
    const x2 = cx - dx * Math.min(1, k), y2 = cy - dy * Math.min(1, k)
    const angle = Math.atan2(y2 - y1, x2 - x1)
    ctx.save()
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - 7 * Math.cos(angle - 0.5), y2 - 7 * Math.sin(angle - 0.5))
    ctx.lineTo(x2 - 7 * Math.cos(angle + 0.5), y2 - 7 * Math.sin(angle + 0.5))
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
  // The episode of a block: its cells (memory), the arrows (fill buffer -> MM: the request; MM ->
  // line: the block arrives; line -> write buffer: a dirty victim; write buffer -> MM: it is
  // written), and the waits of the instructions that use it (lilac). It gives the rows of those
  // instructions (pinCell shows the oldest one)
  function markBlockEpisode(ctx, block, res, col, given = null) {
    const episode = given ?? blockEpisode(block, res, col)
    if (!episode.length) return []
    for (const r of episode) for (let c = r.start; c <= r.end; c++) markResCell(ctx, r.res, c)
    const kindOf = (r) => r.request ? (r.request.operation === 'write' ? 'mm-write' : 'mm-read')
                        : r.res.cacheLineIndex !== undefined ? 'line' : r.res.bufferType
    const of = (k) => episode.filter(r => kindOf(r) === k)
    for (const q of of('mm-read')) {
      const fill = of('fill').find(f => q.start >= f.start && q.start <= f.end + 1)
      if (fill) drawCellArrow(ctx, resCellBox(fill.res, fill.start), resCellBox(q.res, q.start), 'block')
      // the block arrives: the first cycle in which its line holds it, not receiving it
      const line = of('line').find(l => l.end >= q.end)
      if (line) {
        let arrive = Math.max(line.start, q.end + 1)
        while (arrive < line.end && cacheLinesByCycle[arrive]?.[line.res.cacheLineIndex]?.loading) arrive++
        drawCellArrow(ctx, resCellBox(q.res, q.end), resCellBox(line.res, Math.min(arrive, line.end)), 'block')
      }
    }
    for (const w of of('write')) {
      const line = of('line').find(l => l.end + 1 >= w.start && l.end <= w.end)
      if (line) drawCellArrow(ctx, resCellBox(line.res, line.end), resCellBox(w.res, w.start), 'block')
      const q = of('mm-write').find(m => m.start >= w.start && m.start <= w.end + 1)
      if (q) drawCellArrow(ctx, resCellBox(w.res, Math.max(w.start, q.start - 1)), resCellBox(q.res, q.start), 'block')
    }
    // the waits of the instructions that use the block, in the cycles of the episode
    const first = Math.min(...episode.map(r => r.start)), last = Math.max(...episode.map(r => r.end))
    const blockOfRow = new Map()
    const rows = new Set()
    for (const c of interactiveCells) {
      if (c.cellType || c.rowIdx < 0 || c.colIdx < first - 1 || c.colIdx > last || !c.char) continue
      // (the waits; and the W of a PREFETCH: the cycle in which its request gets a fill buffer)
      const pfW = c.char === 'W' && instrKind(c.instrIdx) === 'prefetch'
      if (!'!2:@'.includes(c.char) && !pfW) continue
      if (c.colIdx < first && !pfW) continue
      if (!blockOfRow.has(c.rowIdx)) blockOfRow.set(c.rowIdx, memoryInfo(c.rowIdx)?.block ?? null)
      if (blockOfRow.get(c.rowIdx) !== block) continue
      markCell(ctx, c.rowIdx, c.colIdx, 'block')
      rows.add(c.rowIdx)
    }
    return [...rows]
  }
  // the instructions that wait for the blocks of a cell of the memory (the oldest first)
  function blockWaitRows(cell) {
    const res = resourceLayout[cell.resourceIndex]
    if (!res || cell.cellType !== 'resource-cycle') return []
    const ctx = document.createElement('canvas').getContext('2d')     // (a scratch canvas: only the rows)
    if (!ctx) return []
    return blocksOfResourceCell(res, cell.colIdx).flatMap(b => markBlockEpisode(ctx, b, res, cell.colIdx)).sort((a, b) => a - b)
  }
  // the entry of a STORE in the store buffer: from its dispatch until it is written into the cache
  function markStoreEntry(ctx, row) {
    const sb = resourceLayout.find(r => r.storeBuffer)
    const cells = rowCells(row)
    if (!sb || !cells.length) return
    const first = Math.min(...cells.map(c => c.colIdx)), last = Math.max(...cells.map(c => c.colIdx))
    for (let col = 0; col < totalCycles; col++)
      if ((col >= first && col <= last) || sb.snapshots[col]?.retired?.includes(row)) markResCell(ctx, sb, col)
  }
  // the instruction that requested the block of a secondary miss (its primary miss: a LOAD, a STORE
  // of the store buffer or a PREFETCH), and its cell of the miss
  function primaryOf(row) {
    const m = memoryInfo(row)
    if (!m || m.prefetch || m.result !== 'secondary') return null
    const q = (timeline.value?.resource_usage?.mm_requests ?? []).find(q => q.operation !== 'write' && q.address === m.block &&
      (q.instruction_index === row || (q.instruction_indices ?? []).includes(row)))
    const j = q ? (q.prefetch_index ?? q.instruction_index) : null
    if (!Number.isInteger(j) || j === row) return null
    const mj = memoryInfo(j)
    const col = mj ? memoryResultCycle(j, mj) : null
    return { row: j, cell: col !== null ? instrCell(j, col) : null }
  }

  // the resources of a memory instruction: the main memory transfers of its block, its fill
  // buffer, the line of the cache while it is in flight, and (a STORE) the store buffer. With a
  // cycle (onlyCol), only the cells of that cycle
  function markMemory(ctx, row, onlyCol = null) {
    const m = memoryInfo(row)
    if (!m) return null
    const cells = rowCells(row)
    if (!cells.length) return m
    const first = Math.min(...cells.map(c => c.colIdx)), last = Math.max(...cells.map(c => c.colIdx))
    // a STORE uses its block until it is written from the store buffer
    const sbRow = m.store ? resourceLayout.find(res => res.storeBuffer) : null
    const sbLast = sbRow ? Math.max(last, ...sbRow.snapshots.map((snap, col) => (snap?.retired?.includes(row) ? col : -1))) : last
    const requests = (timeline.value?.resource_usage?.mm_requests ?? []).filter(q => q.address === m.block &&
      (q.operation === 'write' ? false : (q.instruction_indices ?? []).includes(row) || q.instruction_index === row))
    const busy = (res, col) => {
      if (res.cacheLineIndex !== undefined) {
        const line = cacheLinesByCycle[col]?.[res.cacheLineIndex]
        return col >= first && col <= sbLast && !!line?.valid && line.address === m.block
      }
      if (res.bufferType === 'fill') {
        const slot = res.bufferStates[col]?.[res.bufferIndex]
        return !!slot?.valid && slot.address === m.block && (slot.instruction_indices ?? []).includes(row)
      }
      return false
    }
    const cols = onlyCol === null ? [...Array(totalCycles).keys()] : [onlyCol]
    for (const [ri, res] of resourceLayout.entries()) {
      // (a group unfolded: its rows (the line, the buffer) are marked, not the row of the group)
      if (res.members?.some(member => resourceLayout.includes(member))) continue
      const y = padY + (ri + 1) * cellH
      for (const col of cols) {
        let on = false
        if (res.summary === 'cache' || res.summary === 'fill')
          on = res.members.some(member => busy(member, col))
        else if (res.port === null && res.label === 'MM')
          on = requests.some(q => col >= q.cycle && col < q.cycle + q.duration)
        else if (res.cacheLineIndex !== undefined || res.bufferType === 'fill')
          on = busy(res, col)
        else if (res.storeBuffer && m.store) {
          const snap = res.snapshots[col]
          on = (col >= first && col <= last) || !!snap?.retired?.includes(row)
        }
        if (on) markRect(ctx, padX + labelW + col * cellW, y, cellW, 'memory')
      }
    }
    return m
  }
  // A LOAD waiting for a fill: the last cycle, up to this one, in which its block was requested from
  // MM (null: not requested yet)
  function blockRequestCycle(col, block) {
    let last = null
    for (const q of timeline.value?.resource_usage?.mm_requests ?? [])
      if (q.operation !== 'write' && q.address === block && q.cycle <= col && (last === null || q.cycle > last)) last = q.cycle
    return last
  }
  // A STORE: the cycle in which it is written from the store buffer into the cache (null: not in
  // the timeline). It is written in the cycle after the last one in which it waits in the store
  // buffer (or in its retire cycle, if its block is in the cache)
  function storeWriteCycle(row) {
    const sb = resourceDetail.find(r => r.storeBuffer)
    const retire = rowCells(row).find(c => c.char === 'R')?.colIdx
    if (!sb || retire === undefined) return null
    let lastWait = -1
    sb.snapshots.forEach((snap, col) => { if (snap?.retired?.includes(row)) lastWait = col })
    const w = lastWait >= 0 ? lastWait + 1 : retire
    return w < totalCycles ? w : null
  }
  // ---- Data dependences between rows (RVCAT: producers of each row) ----
  const producersOf = (row) => timeline.value?.producers?.[row] ?? []
  const consumersByRow = computed(() => {
    const map = new Map()
    for (const [row, list] of (timeline.value?.producers ?? []).entries())
      for (const p of list) map.set(p, [...(map.get(p) ?? []), row])
    return map
  })
  const consumersOf = (row) => consumersByRow.value.get(row) ?? []
  const rowCells = (row) => interactiveCells.filter(c => !c.cellType && c.rowIdx === row && c.colIdx >= 0)
  // the first cycle of execution of a row, and the cycle in which its result is ready (the cell
  // before W: the last cycle of execution, or the arrival of a block)
  const firstExec = (row) => rowCells(row).find(c => c.char === 'E') ?? null
  function resultCell(row) {
    const cells = rowCells(row).sort((a, b) => a.colIdx - b.colIdx)
    const w = cells.findIndex(c => c.char === 'W')
    return w > 0 ? cells[w - 1] : null
  }
  // an arrow from the result of a producer to the first execution of a consumer
  function drawArrow(ctx, from, to, kind) {
    if (!from || !to) return
    const color = COLORS[kind][1]
    const x1 = from.x + cellW, y1 = from.y + cellH / 2
    const x2 = to.x, y2 = to.y + cellH / 2
    const bend = Math.max(12, Math.abs(x2 - x1) / 2)
    ctx.save()
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.bezierCurveTo(x1 + bend, y1, x2 - bend, y2, x2, y2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - 7, y2 - 4)
    ctx.lineTo(x2 - 7, y2 + 4)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
  // the instructions whose results a row reads: their result cells, their first column, the
  // variables, and arrows to its first execution
  function markProducers(ctx, row) {
    const target = firstExec(row)
    const names = []
    for (const p of producersOf(row)) {
      const out = resultCell(p)
      if (out) markRect(ctx, out.x, out.y, cellW, 'producer')
      markRowLabel(ctx, p, 'producer')
      const own = instrAt(interactiveCells.find(c => c.rowIdx === p && c.colIdx === -1)?.instrIdx)?.destin
      if (own) { markLabelVariables(ctx, p, [own], 'producer'); names.push(own) }
      drawArrow(ctx, out, target, 'producer')
    }
    markLabelVariables(ctx, row, names, 'producer')
    return names
  }
  // the instructions that receive the result of a row
  function markConsumers(ctx, row) {
    const out = resultCell(row)
    for (const c of consumersOf(row)) {
      const target = firstExec(c)
      if (target) markRect(ctx, target.x, target.y, cellW, 'consumer')
      markRowLabel(ctx, c, 'consumer')
      drawArrow(ctx, out, target, 'consumer')
    }
    const own = instrAt(interactiveCells.find(c => c.rowIdx === row && c.colIdx === -1)?.instrIdx)?.destin
    if (own) {
      markLabelVariables(ctx, row, [own], 'consumer')
      for (const c of consumersOf(row)) markLabelVariables(ctx, c, [own], 'consumer')
    }
  }
  // the instruction numbers (static) of some rows
  const instrIdxOfRows = (rows) => [...new Set(rows.map(r => interactiveCells.find(c => c.rowIdx === r && c.colIdx === -1)?.instrIdx)
                                                   .filter(i => i !== undefined))]

  // The rectangles of the window that the guide of a card lights (src/guideTargets.js)
  function guideRects({ row, rows: range, cycle, critical, ports, cell, cells: span }) {
    const canvas = timelineCanvas.value?.getBoundingClientRect()
    if (!canvas) return []
    const onScreen = (c) => {
      const label = c.colIdx === -1
      const { x, y, w, h } = screenRect(c)
      if (y < view.topH - 1 || y + h > view.h + 1 || x + w > view.w + 1 || (!label && x < view.leftW - 1)) return null
      return { x: canvas.left + x, y: canvas.top + y, w, h }
    }
    const cells = (keep) => interactiveCells.filter(c => !c.cellType && keep(c)).map(onScreen).filter(Boolean)
    if (ports) {                           // the rows of the resources, with the numbers of the cycles
      const r = unionRect(cells(() => true))
      return r ? [{ x: canvas.left, y: canvas.top, w: r.x + r.w - canvas.left, h: view.topH }] : []
    }
    if (cell) return cells(c => c.rowIdx === cell[0] && c.colIdx === cell[1]).slice(0, 1)     // one cell: [row, cycle]
    if (span) return [unionRect(cells(c => c.rowIdx === span[0] && c.colIdx >= span[1] && c.colIdx <= span[2]))].filter(Boolean)   // [row, from, to]
    if (row !== undefined) return [unionRect(cells(c => c.rowIdx === row))].filter(Boolean)
    if (range) {                           // several rows together (with the brace under them)
      const r = unionRect(cells(c => c.rowIdx >= range[0] && c.rowIdx <= range[1]))
      return r ? [{ ...r, h: r.h + (simState.timelineLesson?.brace ? BRACE_H * cellH : 0) }] : []
    }
    if (cycle !== undefined) {
      const r = unionRect(cells(c => c.colIdx === cycle))
      return r ? [{ ...r, y: canvas.top, h: r.y + r.h - canvas.top }] : []
    }
    if (!critical) return []
    const rows = new Map()                 // the cells of each row, together
    for (const c of interactiveCells) {
      if (c.cellType || c.colIdx === -1 || !c.critical || c.char !== critical) continue
      const r = onScreen(c)
      if (r) rows.set(c.rowIdx, [...(rows.get(c.rowIdx) ?? []), r])
    }
    return [...rows.values()].map(unionRect)
  }
  onMounted(() => setGuideTargets('timeline', guideRects))
  onUnmounted(() => setGuideTargets('timeline', null))

  function cellAtEvent(e) {
    const rect = timelineCanvas.value.getBoundingClientRect()
    if (e.clientX - rect.left > view.w) return null             // the minimap
    const { x: worldX, y: worldY } = toWorld(e.clientX - rect.left, e.clientY - rect.top)
    const hit = interactiveCells.find(cell =>
      worldX >= cell.x && worldX <= cell.x + (cell.width ?? cellW) &&
      worldY >= cell.y && worldY <= cell.y + cellH)
    if (hit || !isCompact()) return hit ?? null
    // compact view (cells of 1 to 5 px): the nearest cell of the row, up to 4 px away
    let best = null, bestD = 5
    for (const cell of interactiveCells) {
      if (worldY < cell.y || worldY > cell.y + cellH || cell.width) continue
      const d = Math.abs(worldX - (cell.x + cellW / 2))
      if (d < bestD) { best = cell; bestD = d }
    }
    return best
  }

  function onMouseMove(e) {
    if (pinned.value || bare.value || stepView.value) return        // (timeline:bare: only to look at; step by step: the cursor)
    const cell = cellAtEvent(e)
    if (cell === focusedCell) return
    focusedCell = cell
    if (cell) focusCell(cell)
    else clearFocus()
  }
  function onMouseLeave() {
    if (pinned.value) return
    focusedCell = null
    clearFocus()
  }

  function resetSharedHighlights() {
    labelFocusRow = null
    simState.instrHighlightedIdx = -1
    simState.dependenceHighlight = null
    simState.highlightedPort     = -1
    simState.highlightedPorts    = []
    simState.highlightedStage    = null
    simState.programViewOverride = null
    simState.programHighlight    = null
  }
  function clearFocus() {
    hoverInfo.value = null
    if (timelineCanvas.value) timelineCanvas.value.title = ''
    resetSharedHighlights()
    drawHoverOverlay(null, null, null, null, null, null)
    present()
  }

  // the cell of an instruction row (row, cycle), and the header cell of a row
  const instrCell = (row, col) => interactiveCells.find(c => !c.cellType && c.rowIdx === row && c.colIdx === col)
  // ports that an instruction can use (mask of the instruction)
  const portsOf = (instrIdx) => {
    const mask = Number(instrAt(instrIdx)?.ports) || 0
    return [...Array(32).keys()].filter(p => (mask >> p) & 1)
  }

  // (quiet: the relations of the pinned cell are not drawn, only one arrow (drawHint): a canvas that is not shown)
  const scratch = document.createElement('canvas')
  function overlayContext(quiet = false) {
    const ctx = (quiet ? scratch : worldOverlay).getContext('2d')
    if (ctx) {
      ctx.font = `${fontSize}px monospace`
      ctx.textBaseline = 'top'           // as the texts of the timeline
    }
    return ctx
  }
  function markRect(ctx, x, y, w, kind) {
    noteResourceY(y)
    const [fill, stroke] = COLORS[kind]
    ctx.save()
    ctx.fillStyle = fill
    ctx.strokeStyle = stroke
    ctx.lineWidth = 2
    ctx.fillRect(x, y, w, cellH)
    ctx.strokeRect(x + 1, y + 1, w - 2, cellH - 2)
    ctx.restore()
  }
  // a mark in the rows of the resources (world y): its row is remembered for the follow of the windows
  function noteResourceY(y) {
    const ri = Math.round((y - padY) / cellH) - 1
    if (ri >= 0 && ri < resourceRowCount) markedResRows.add(ri)
  }
  // the first column (label) of an instruction row
  function markRowLabel(ctx, row, kind) {
    if (row < 0 || row >= totalInstr || slotOfRow[row] < 0) return
    markRect(ctx, padX, rowTop(row), labelW, kind)
  }
  // a cell of an instruction row
  function markCell(ctx, row, col, kind) {
    if (row < 0 || row >= totalInstr || col < 0 || col >= totalCycles || slotOfRow[row] < 0) return
    markRect(ctx, padX + labelW + col * cellW, rowTop(row), cellW, kind)
  }
  // the row of a port (Ports shown) in a cycle
  function markPortRow(ctx, port, col, kind) {
    if (!timelineOptions.showPorts) return
    let pr = resourceLayout.findIndex(r => r.port !== undefined && r.port !== null && String(r.port) === String(port))
    if (pr < 0) pr = resourceLayout.findIndex(r => r.summary === 'ports')
    if (pr < 0 || col < 0 || col >= totalCycles) return
    markRect(ctx, padX + labelW + col * cellW, padY + (pr + 1) * cellH, cellW, kind)
  }
  // variables inside the text of a row (option Text): underlined
  function markLabelVariables(ctx, row, names, kind) {
    const header = interactiveCells.find(c => c.rowIdx === row && c.colIdx === -1)
    if (!header || !names?.length || !timelineOptions.showText) return
    const text = labelText(header.instrIdx, header.instructionText)
    const re = new RegExp(`\\b(${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'g')
    ctx.save()
    ctx.fillStyle = COLORS[kind][1]
    for (const m of text.matchAll(re)) {
      if (m.index < 2) continue               // the number of the instruction
      const x = padX + fontXOffset + ctx.measureText(text.slice(0, m.index)).width
      const w = ctx.measureText(m[0]).width
      ctx.fillRect(x, header.y + cellH - 4, w, 2.5)
    }
    ctx.restore()
  }
  // the number of the cycle, complete, over the header of its column
  function markCycle(ctx, col) {
    if (col < 0 || col >= totalCycles) return
    const label = String(col)
    ctx.save()
    ctx.font = `bold ${fontSize}px monospace`
    const w = Math.max(cellW, ctx.measureText(label).width + 8)
    const x = padX + labelW + col * cellW + cellW / 2 - w / 2
    ctx.fillStyle = '#fff3c4'
    ctx.strokeStyle = '#c79100'
    ctx.lineWidth = 1.5
    ctx.fillRect(x, padY, w, cellH)
    ctx.strokeRect(x, padY, w, cellH)
    ctx.fillStyle = '#000'
    ctx.fillText(label, x + 4, padY + fontYOffset)
    ctx.restore()
  }

  // The older instruction that a finished instruction ('-') waits for to retire: the oldest
  // older one that has not finished in this cycle (none: they all have finished, and the retire
  // width limits how many leave per cycle)
  function retireBlocker(cell) {
    const older = interactiveCells.filter(c => !c.cellType && c.colIdx === cell.colIdx && c.rowIdx < cell.rowIdx &&
                                               !['-', 'R', 'x', ' '].includes(c.char))
    return older.length ? older.reduce((a, b) => (a.rowIdx < b.rowIdx ? a : b)) : null
  }

  // Everything that a cell shows: highlights and texts (status line, details)
  function focusCell(cell) {
    focusCellOn(cell)
    present()
    // (the pinned cell at once; a cell pointed in the rows of the resources does not move them)
    if (pinned.value || selectedCell.value === cell) scheduleFollow(true)
    else if (!cell.cellType && cell.rowIdx >= 0) scheduleFollow(false)
    else clearTimeout(followTimer)
  }
  function focusCellOn(cell) {
    resetSharedHighlights()
    const col = cell.colIdx, row = cell.rowIdx
    // a cell of the memory: a tooltip with its block (or blocks) and their addresses
    const res = cell.cellType === 'resource-cycle' ? resourceLayout[cell.resourceIndex] : null
    if (timelineCanvas.value) timelineCanvas.value.title = res ? blocksOfResourceCell(res, col).map(blockName).join(' · ') : ''
    if (['resource-label', 'resource-summary-label', 'corner'].includes(cell.cellType)) {
      hoverInfo.value = { state: cell.tooltip }
      if (cell.cellType !== 'corner') {
        const ports = resourceLayout[cell.resourceIndex]?.summary === 'ports'
          ? (timeline.value?.resourcePortIds ?? []).map(String)
          : [resourceLayout[cell.resourceIndex]?.port].filter(p => p !== undefined && p !== null).map(String)
        if (ports.length) simState.highlightedPorts = ports        // its port(s) in the Processor panel
      }
      drawHoverOverlay(null, null, null, null, null, null)
      return
    }
    if (cell.cellType === 'resource-cycle') {
      hoverInfo.value = cell.tooltip ? { state: cell.tooltip, cycle: col } : null
      if (cell.ports?.length) simState.highlightedPorts = cell.ports      // its port(s) in the Processor panel
      // a row of the memory (MM, a line of the cache, a buffer): the cells related in this cycle
      const res = resourceLayout[cell.resourceIndex]
      const memoryRow = !!res && (res.cacheLineIndex !== undefined || !!res.bufferType || res.port === null || !!res.storeBuffer)
      if (memoryRow) simState.highlightedStage = 'memory'                 // the Memory box of the Processor panel
      drawHoverOverlay(null, null, null, null, null, null,
                       memoryRow ? null : cell.linkedInstructionRows, col, memoryRow ? null : cell.linkedResourceRows)
      const ctx = overlayContext()
      if (ctx) {
        markCycle(ctx, col)
        if (memoryRow) markResourceRelations(ctx, cell)
      }
      return
    }
    if (row === -1) {                      // the header: a cycle, and the instructions in it
      hoverInfo.value = { state: cell.tooltip, cycle: col }
      drawHoverOverlay(null, col, cell.initRow, cell.lengthRow, cell.initCol, cell.lengthCol)
      const ctx = overlayContext()
      if (ctx) markCycle(ctx, col)
      return
    }

    const rowHeader = col === -1
    labelFocusRow = row               // its first cell, enlarged (see drawLabelFocus)
    simState.instrHighlightedIdx = cell.instrIdx
    if (cell.char === 'E') simState.highlightedPort = cell.port
    hoverInfo.value = {
      cell,
      cycle: rowHeader ? null : col,
      // (an instruction: its port, latency and address; its name is in the first column)
      state: [prefetchRowText(row),                 // (PREFETCH: what it did, or who brought the block)
              rowHeader ? instructionTooltipLines(cell).filter(line => !line.ident).map(line => line.map(part => part.text).join('')).join(' · ') : cellStatus(cell),
              criticalLinkText(row),                // (critical path only: its link with the previous row)
              causeOfCell(cell) ? linkText(causeOfCell(cell)) : ''].filter(Boolean).join(' · '),   // (other views: a cell of the path)
    }
    // the pinned cell: the cursor says where it is; its relations are not drawn, but the ones of the memory
    const sel = selectedCell.value, quiet = !!sel && !sel.cellType && sel.rowIdx === row && sel.colIdx === col && !isCompact()
    drawHoverOverlay(quiet ? null : row, null, rowHeader ? row : cell.initRow, rowHeader ? 1 : cell.lengthRow, cell.initCol, cell.lengthCol)
    showDataDependences(rowHeader ? null : cell, quiet)      // '.' and '*': producers / port conflict
    const ctx = overlayContext(), soft = overlayContext(quiet)
    if (!ctx || !soft) return
    markRowLabel(soft, row, 'self')
    // PREFETCH: the PREFETCH and the LOAD that used its block
    const pfLink = prefetchInfo ? prefetchLink(row) : null
    if (pfLink) {
      drawLinkArrow(ctx, pfLink)
      markRowLabel(ctx, pfLink.from.row === row ? pfLink.to.row : pfLink.from.row, 'block')
    }
    // a cell of the critical path held back by another instruction: the arrow from the cell of that one
    const cause = causeOfCell(cell)
    if (cause) {
      drawLinkArrow(soft, cause)
      markRect(soft, padX + labelW + cause.from.col * cellW, rowTop(cause.from.row), cellW, 'producer')
    }
    if (rowHeader) {                       // the instruction: where its data come from, and where its result goes
      markMemory(ctx, row)
      const names = markProducers(soft, row)
      markConsumers(soft, row)
      const first = firstExec(row)
      if (first) markPortRow(ctx, first.port, first.colIdx, 'port')
      simState.dependenceHighlight = { producers: instrIdxOfRows(producersOf(row)), vars: names,
                                       consumers: instrIdxOfRows(consumersOf(row)) }
      return
    }
    markCycle(soft, col)

    const detail = cell.waitDetail
    // the memory, only in this cycle: a LOAD, when it accesses the cache and while it waits for
    // its block; a STORE, its entry of the store buffer (D: taken; W: written; R: it is written into
    // the cache, if its block is there)
    const kind = instrKind(cell.instrIdx)
    if (kind === 'load' && ((cell.char === 'E' && execCycleOf(cell) === 1) || ['!', '2', ':', '@'].includes(cell.char)))
      markMemory(ctx, row, col)
    // a LOAD, a STORE or a PREFETCH from E to W: the whole episode of its block in the rows of the
    // memory (as a cell of those rows), and the entry of a STORE in the store buffer
    if (['load', 'store', 'prefetch'].includes(kind) && 'E!2:@W'.includes(cell.char) && cacheEnabled.value) {
      const ep = rowEpisode(row, col)
      if (ep?.episode.length) markBlockEpisode(ctx, ep.block, null, col, ep.episode)
      if (ep?.store) markStoreEntry(ctx, row)
    }
    if (kind === 'load' && ['2', ':'].includes(cell.char) && cacheEnabled.value) {
      const primary = primaryOf(row)
      if (primary) {
        markRowLabel(ctx, primary.row, 'block')
        if (primary.cell) {
          markRect(ctx, primary.cell.x, primary.cell.y, cellW, 'block')
          drawArrow(ctx, primary.cell, cell, 'block')
        }
      }
    }
    // a LOAD or a STORE waiting for the memory (! f 2 : @): the Memory box of the Processor panel
    if (['load', 'store', 'prefetch'].includes(kind) && ['!', '2', ':', '@'].includes(cell.char))
      simState.highlightedStage = 'memory'
    if (kind === 'store' && ['D', 'W', 'R'].includes(cell.char) && cacheEnabled.value) {
      markResCell(ctx, resourceDetail.find(r => r.storeBuffer), col)
      const m = memoryInfo(row)
      if (cell.char === 'R' && m && storeWriteCycle(row) === col) markBlockAt(ctx, m.block, col, { cache: true })
    }
    // a PREFETCH (! W): the fill buffer it gets (or that brings its block) and the line of its block
    if (kind === 'prefetch' && ['!', 'W'].includes(cell.char) && cacheEnabled.value) {
      const pf = prefetchPlacement(row)
      if (pf?.fill) markResCell(ctx, pf.fill.res, pf.fill.col)
      if (pf?.line) markResCell(ctx, pf.line.res, pf.line.col)
    }
    if ((cell.char === '.' && detail?.reason === 'data') || (cell.char === '*' && detail?.reason === 'ports')) {
      // the instructions it waits for, the variables, and the ports it needs
      const dep = simState.dependenceHighlight
      if (cell.char === '.') {
        for (const r of new Set(detail.dependencies ?? [])) {
          markRowLabel(soft, r, 'producer')
          const own = instrAt(interactiveCells.find(c => c.rowIdx === r && c.colIdx === -1)?.instrIdx)?.destin
          if (own) markLabelVariables(soft, r, [own], 'producer')
        }
        markLabelVariables(soft, row, dep?.vars ?? [], 'producer')
      } else {
        for (const { row: r } of portConflict(cell).conflicts) markRowLabel(soft, r, 'port')
      }
      const ports = cell.char === '*' ? (detail.ports ?? []) : portsOf(cell.instrIdx)
      for (const p of ports) markPortRow(ctx, p, col, 'port')
      simState.highlightedPorts    = ports.map(String)
      simState.programViewOverride = 'perf'
      simState.programHighlight    = { rows: [cell.instrIdx], field: 'ports' }
    } else if (cell.char === 'E' && execCycleOf(cell) === 1) {
      // starts to execute: its port, the instructions that have just given it its operands, and
      // its latency and ports in the Program panel
      markPortRow(ctx, cell.port, col, 'port')
      for (const c of rowCells(row)) if (c.char === 'E') markRect(soft, c.x, c.y, cellW, 'self')
      const names = markProducers(soft, row)
      simState.dependenceHighlight = { producers: instrIdxOfRows(producersOf(row)), vars: names }
      simState.programViewOverride = 'perf'
      simState.programHighlight    = { rows: [cell.instrIdx], field: ['latency', 'ports'] }
    } else if (cell.char === 'E') {
      // executing: its latency in the Program panel
      for (const c of rowCells(row)) if (c.char === 'E') markRect(soft, c.x, c.y, cellW, 'self')
      simState.programViewOverride = 'perf'
      simState.programHighlight    = { rows: [cell.instrIdx], field: 'latency' }
    } else if (cell.char === 'W') {
      // its result: the instructions that receive it
      markConsumers(soft, row)
      simState.dependenceHighlight = { producers: [], vars: [], consumers: instrIdxOfRows(consumersOf(row)) }
    } else if (cell.char === 'D') {
      simState.highlightedStage = 'dispatch'
    } else if (cell.char === 'R') {
      simState.highlightedStage = 'retire'
    } else if (cell.char === '-') {
      const blocker = retireBlocker(cell)
      if (blocker) {
        markRowLabel(soft, blocker.rowIdx, 'blocker')
        markCell(soft, blocker.rowIdx, col, 'blocker')
      }
      simState.highlightedStage = 'retire'
    }
  }

  // ---- The values of an executable program: what the instruction of a row reads and gives ----
  const valuesOf = (row) => timeline.value?.values?.[row] ?? null
  const valueTypes = () => [timeline.value?.value_types ?? {}, timeline.value?.array_types ?? {}]
  const branchTexts = () => ({ taken: t('the branch is taken'), notTaken: t('the branch is not taken') })
  const rowReads  = (row) => readsText(valuesOf(row), valueTypes()[0])
  const rowResult = (row) => resultText(valuesOf(row), ...valueTypes(), branchTexts())
  const rowValues = (row) => stepText(valuesOf(row), ...valueTypes(), branchTexts())
  // The 2-bit counter that predicted the branch of a row: [counter, taken] (null: not a branch predicted by it)
  const predictionOf = (row) => timeline.value?.instructions?.[row]?.[7]?.prediction ?? null
  // the ones of a cell, for the status line: what it reads when it starts to execute, its result when it
  // is written, and both in the first column (a branch: its prediction, made before the dispatch, in D)
  function cellValues(cell) {
    const prediction = predictionOf(cell.rowIdx)
    if (prediction && cell.char === 'D') return predictionText(prediction[0])
    if (cell.colIdx < 0) return [rowValues(cell.rowIdx), prediction ? outcomeText(...prediction) : ''].filter(Boolean).join(STATUS_SEPARATOR)
    if (cell.char === 'E' && execCycleOf(cell) === 1) return rowReads(cell.rowIdx)
    return cell.char === 'W' ? rowResult(cell.rowIdx) : ''
  }

  // ---- Texts: a line for the status bar, and the explanation of the panel of details ----
  const rowName = (row) => {
    const h = interactiveCells.find(c => c.rowIdx === row && c.colIdx === -1)
    return h ? `${instrId(row)} ${h.instructionText ?? ''}`.trim() : `#${row}`
  }
  function execCycleOf(cell) {
    let k = 1
    for (let c = cell.colIdx - 1; instrCell(cell.rowIdx, c)?.char === 'E'; c--) k++
    return k
  }
  // A STORE / BRANCH: D, W and R do other things than for the instructions with a result
  const isMispredicted = (row) => !!rowHeaderCell(row)?.mispredicted
  function storeWriteText(row) {
    // (what happens in this cycle, not when it will be written)
    return storeWriteCycle(row) === instrCellCol(row, 'R')
      ? t('it is written into the cache in this cycle')
      : t('it waits in the store buffer to be written into the cache, in program order')
  }
  const instrCellCol = (row, ch) => rowCells(row).find(c => c.char === ch)?.colIdx
  // a register copy (MOVE), eliminated by the renaming
  const isCopy = (cell) => instrAt(cell.instrIdx)?.oper === 'MOVE'
  const copyText = (cell) => { const i = instrAt(cell.instrIdx); return { text: i?.text, x: i?.destin, y: i?.source1 } }
  function cellStatus(cell) {
    const p = simState.simulatedProcess ?? {}
    const kind = instrKind(cell.instrIdx)
    const sb = kind === 'store' && cacheEnabled.value
    switch (cell.char) {
      case 'D': return t('Dispatch (up to {n} per cycle)', { n: p.dispatch }) + (isCopy(cell) ? ` · ${t('the copy is done here')}` : '') + (sb ? ` · ${t('takes an entry of the store buffer')}` : '')
      case 'R':
        if (sb) return t('Retire: the STORE leaves the ROB') + ` · ${storeWriteText(cell.rowIdx)}`
        if (kind === 'branch') return t('Retire: the branch leaves the ROB')
        return t('Retire (up to {n} per cycle)', { n: p.retire })
      case 'W':
        if (kind === 'store') return sb ? t('Writes its address and data into its entry of the store buffer') : t('Has its address and data')
        if (kind === 'branch') return isMispredicted(cell.rowIdx) ? t('The branch is resolved: MISPREDICTED') : t('The branch is resolved: the prediction was correct')
        if (kind === 'prefetch') return (cacheEnabled.value && prefetchText(cell.rowIdx)) || t('Has its address')
        if (kind === 'load' && cacheEnabled.value) {
          const source = loadDataSource(cell)
          const m = memoryInfo(cell.rowIdx)
          if (source && m) return t('Writes its result') + ' · ' + hitMissLabel(m.result === 'primary' ? 'miss' : m.result) + ': ' + source
        }
        return t('Writes its result')
      case '!': {
        // a PREFETCH that misses: it waits for a fill buffer (not for its block)
        const pf = kind === 'prefetch' && cacheEnabled.value ? prefetchPlacement(cell.rowIdx) : null
        const m = pf ? memoryInfo(cell.rowIdx) : null
        if (!pf || !m) return formatProcessingTooltip(cell)
        const waits = cell.shown === 'f' || QUEUED_STATES.includes(cell.waitDetail?.buffer_state) ||
                      !pf.fill || pf.fill.col > cell.colIdx + 1
        return hitMissLabel('miss') + ': ' + t('block {a}', { a: blockName(m.block) }) + ' · ' + (waits
          ? queuedText(cell.waitDetail?.buffer_state)
          : t('it gets fill buffer {f}; the block will be placed in cache line {l}',
              { f: `F${pf.fill.res.bufferIndex}`, l: pf.line ? `C${pf.line.res.cacheLineIndex}` : '?' }))
      }
      case 'E': {
        const lat = Number(instrAt(cell.instrIdx)?.latency) || null
        const k = execCycleOf(cell)
        const mem = k === 1 && kind === 'load' ? memoryInfo(cell.rowIdx) : null
        return k === 1
          // (the port is named when the timeline shows the ports: a lesson that hides them has not presented them)
          ? (timelineOptions.showPorts ? t('Starts executing in P{p}', { p: cell.port }) : t('Starts executing')) + (lat ? ` · ${t('latency {l}', { l: lat })}` : '') +
            (mem ? ` · ${memoryText(mem, cell.colIdx, cell.rowIdx)}` : '')
          : t('Executes: cycle {k} of {l}', { k, l: lat ?? '?' })
      }
      case '-': {
        if (cell.waitDetail?.reason === 'prefetch-cancelled')
          return hitMissLabel('miss') + ': ' + t('the PREFETCH is cancelled before getting a fill buffer: a miss of a LOAD or a STORE has priority (it waits for a fill buffer, or it takes the request of the same block)')
        const b = retireBlocker(cell)
        return b ? t('Waits to retire: {who} has not finished', { who: label(b.rowIdx) })
                 : t('Waits to retire: the older instructions retire first (retire width {n})', { n: p.retire })
      }
      default: return formatProcessingTooltip(cell)
    }
  }
  function cellExplanation(cell) {
    const p = simState.simulatedProcess ?? {}
    const d = cell.waitDetail
    const kind = instrKind(cell.instrIdx)
    const sb = kind === 'store' && cacheEnabled.value
    switch (cell.char) {
      case 'D': return t('Dispatch: the instruction enters the ROB and the waiting buffer, in program order (up to {n} per cycle).', { n: p.dispatch }) +
        (isCopy(cell) ? ' ' + t('It is a copy of a register, and the renaming does it now: {text} gives {x} the register that holds {y}. It takes no port and has no latency, and the instructions that read {x} wait for the one that computes {y}.', copyText(cell)) : '') +
        (sb ? ' ' + t('A STORE also takes an entry of the store buffer: if it is full, the dispatch waits.') : '')
      case 'E': return execCycleOf(cell) === 1
        ? (timelineOptions.showPorts
            ? t('It starts to execute in port P{p}: its operands are ready and the port is free. It takes {l} cycle(s) (latency).', { p: cell.port, l: instrAt(cell.instrIdx)?.latency ?? '?' })
            : t('It starts to execute: its operands are ready. It takes {l} cycle(s) (latency).', { l: instrAt(cell.instrIdx)?.latency ?? '?' })) +
          (kind === 'load' && cacheEnabled.value ? ' ' + t('A LOAD accesses the cache: if its block is there (a hit), it has its data at the end of its latency; if not (a miss), after its latency it waits for the block (f b m c).') : '') +
          (kind === 'store' ? ' ' + t('A STORE computes its address: it does not access the cache until it retires.') : '')
        : t('It is executing: cycle {k} of {l} of its latency.', { k: execCycleOf(cell), l: instrAt(cell.instrIdx)?.latency ?? '?' })
      case 'W':
        if (kind === 'prefetch') return t('The PREFETCH is done: it has no result, and no instruction waits for it nor for its block. If its block is in the cache (HIT) or already coming (2ary MISS), it does nothing more; if not (MISS), its block has been requested to the main memory with a fill buffer, and it will be placed in a line of the cache.')
        if (kind === 'store') return sb
          ? t('The STORE writes its address and its data into its entry of the store buffer. It has no result: it writes nothing into the ROB or the registers, and no instruction waits for it. The cache is written after the STORE retires.')
          : t('The STORE has its address and its data. It has no result: it writes nothing into the ROB or the registers, and no instruction waits for it.')
        if (kind === 'branch') return isMispredicted(cell.rowIdx)
          ? (simState.simulationSettings?.speculation === 'wrong-path'
              ? t('The branch has evaluated its condition, and the prediction was WRONG: the instructions dispatched after it (the wrong path, in grey) are squashed, and the instructions of the right path are dispatched after the branch penalty ({n} cycles).', { n: p.bPenalty ?? '?' })
              : t('The branch has evaluated its condition, and the prediction was WRONG. With the option stall, the simulator does not dispatch the wrong path: the dispatch has stopped after the branch, and it resumes with the right path after the branch penalty ({n} cycles).', { n: p.bPenalty ?? '?' }))
          : t('The branch has evaluated its condition, and the prediction was correct: the instructions dispatched after it go on. A branch has no result for the registers.')
        return t('It writes its result into the ROB. The instructions that wait for it receive it by the bypass, and can start to execute in this same cycle.') +
          (kind === 'load' && cacheEnabled.value ? ' ' + t('A LOAD gets its data from the line of the cache (a hit) or from the fill buffer that brought the block (a miss).') : '')
      case 'R':
        if (sb) return t('Retire: the STORE leaves the ROB, in program order. Now it can change the memory: its entry of the store buffer is written into the cache, in program order, when its block is in the cache, and then the entry is freed; {when}.', { when: storeWriteText(cell.rowIdx) })
        if (kind === 'store') return t('Retire: the STORE leaves the ROB, in program order, and changes the memory.')
        if (kind === 'branch') return t('Retire: the branch leaves the ROB, in program order. It has no result for the registers.')
        return t('Retire: the instruction leaves the ROB, in program order, and its result updates the registers (up to {n} per cycle).', { n: p.retire })
      case '-': return cell.waitDetail?.reason === 'prefetch-cancelled'
        ? t('The PREFETCH is cancelled before getting a fill buffer: a miss of a LOAD or a STORE waits to be admitted (if it is to the same block, the LOAD or the STORE takes the request: a primary miss). The misses of the LOADs and the STOREs have priority: the PREFETCH does not request its block, and it is done without W; it waits to retire.')
        : t('It has finished, but it waits to retire: the instructions retire in program order, so it waits for the older ones.')
      case '.': return t('It waits for the data of an older instruction (in blue). It can start to execute in the cycle after the last cycle of that instruction (bypass).') +
        (kind === 'store' ? ' ' + t('In RVCAT a STORE waits for its address and its data before it executes. A real processor handles them separately (STA and STD): it computes the address as soon as its operands are ready, and the data can arrive later.') : '')
      case '*': return d?.reason === 'issue-bandwidth'
        ? t('Its operands are ready, but the issue width is full in this cycle.')
        : t('Its operands are ready, but every port that can execute it is busy in this cycle: the older instructions have priority (in orange, the ones that use those ports).')
      case '!': case '2': case ':': case '@': return memoryWaitExplain(cell, kind)
      default: return formatProcessingTooltip(cell)
    }
  }  // a wait for the memory (f b m s c): what it waits for
  function memoryWaitExplain(cell, kind) {
    switch (cell.shown) {
      case 'f': return kind === 'prefetch'
        ? t('Cache MISS: the block of the PREFETCH is not in the cache nor coming, and no fill buffer is free (f). When it gets one, it requests its block to the main memory and it is done (W): it does not wait for the block. If a miss of a LOAD or a STORE waits for a fill buffer, the PREFETCH is cancelled (-).')
        : t('The miss cannot request its block yet: it waits to be admitted. A miss is admitted when there are a free fill buffer and a free line of the cache (if the line holds a dirty block, a free write buffer too), first the LOADs, by age; then the stores of the store buffer (they have retired), by age; the software prefetches last. A real processor keeps these LOADs in its load queue and issues them again; RVCAT simplifies it with a queue ordered by age. The LOAD waits (it keeps its entries of the ROB and of the load queue, and the dispatch goes on).')
      case 'b': return t('Cache miss: it has its fill buffer (and the line of the cache where its block will be placed), and its request waits for the bus of MM (b): the requests use the bus one after another, {n} cycles each (memory issue time). If the line held a dirty block, that block is written into MM first. Then its block comes from memory (m).',
                         { n: simState.simulatedProcess?.mIssueTime ?? '?' })
      case 's': return t('Secondary miss (s): its block is not in the cache, but another miss to the same block has already requested the block, and the two misses share the fill buffer of that other miss. It waits with that miss (f) until the block gets a fill buffer, shows s in that cycle (or at once, if the block already has one), and then m while the block comes from memory.')
      case 'm': return t('Its block comes from the main memory (m): it has a fill buffer, and it waits until the block arrives.')
      case 'c': return t('Its block has arrived, but the return throughput of the cache limits how many waiting LOAD instructions receive their data per cycle (c): this LOAD waits its turn, by age.')
      default: return formatProcessingTooltip(cell)
    }
  }
  function buildDetails(cell) {
    if (cell.explain !== undefined) {        // the first column of the resources, and the corner
      return { title: cell.title, cycle: null, state: '', text: cell.explain,
               lines: [...(cell.stats ?? []).filter(s => !s.startsWith(t('path: {list}', { list: '' }))).map(s => [{ text: s, kind: 'perf' }]),
                       ...(cell.pathLines ?? [])], info: [] }
    }
    if (cell.cellType === 'resource-cycle') {  // a cycle of a resource: what it holds, and what the row shows
      const label = interactiveCells.find(c => c.colIdx === -1 && c.rowIdx === -2 && c.resourceIndex === cell.resourceIndex)
      return { title: label?.title ?? '', cycle: cell.colIdx, state: cell.tooltip ?? '', text: label?.explain ?? '', lines: [], info: [] }
    }
    if (cell.cellType || cell.rowIdx === -1) {
      return { title: hoverInfo.value?.state ?? '', cycle: null, text: '', lines: [], info: [] }
    }
    const header = interactiveCells.find(c => c.rowIdx === cell.rowIdx && c.colIdx === -1) ?? cell
    const lines = []
    const values = rowValues(cell.rowIdx)
    if (values) lines.push([{ text: t('Values:') + ' ', kind: 'perf' }, { text: values, kind: 'instr' }])
    const prediction = predictionOf(cell.rowIdx)
    if (prediction) lines.push([{ text: t('Predictor:') + ' ', kind: 'perf' }, { text: outcomeText(...prediction), kind: 'instr' }])
    const d = cell.waitDetail
    if (cell.char === '.' && d?.reason === 'data')
      for (const r of new Set(d.dependencies ?? []))
        lines.push([{ text: t('waits for') + ' ', kind: 'perf', chip: 'producer' }, { text: rowName(r), kind: 'instr' }])
    const conflict = portConflictLines(cell)
    if (conflict) lines.push(...conflict)
    if ((cell.char === 'E' && execCycleOf(cell) === 1) || cell.colIdx < 0)
      for (const r of producersOf(cell.rowIdx))
        lines.push([{ text: t('receives data from') + ' ', kind: 'perf', chip: 'producer' }, { text: rowName(r), kind: 'instr' }])
    if (cell.char === 'W' || cell.colIdx < 0)
      for (const r of consumersOf(cell.rowIdx))
        lines.push([{ text: t('its result goes to') + ' ', kind: 'perf', chip: 'consumer' }, { text: rowName(r), kind: 'instr' }])
    if (cell.char === '-') {
      const b = retireBlocker(cell)
      lines.push(b ? [{ text: t('blocked by') + ' ', kind: 'perf', chip: 'blocker' }, { text: rowName(b.rowIdx), kind: 'instr' }]
                   : [{ text: t('retire width: {n} per cycle', { n: simState.simulatedProcess?.retire }), kind: 'perf' }])
    }
    const link = criticalLinkText(cell.rowIdx) || (causeOfCell(cell) ? linkText(causeOfCell(cell)) : '')
    if (link) lines.push([{ text: link, kind: 'perf', chip: 'producer' }])
    const mem = memoryInfo(cell.rowIdx)
    if (mem) lines.push([{ text: memoryText(mem, cell.colIdx, cell.rowIdx), kind: 'mem', chip: 'memory' }])
    if (cell.critical && timelineOptions.critical) lines.push([{ text: t('On the critical path'), kind: 'note' }])
    return {
      title: rowName(cell.rowIdx),
      cycle: cell.colIdx >= 0 ? cell.colIdx : null,
      state: cell.colIdx >= 0 ? cellStatus(cell) : '',
      text: cell.colIdx >= 0 ? cellExplanation(cell) : '',
      lines,
      info: instructionTooltipLines(header).filter(line => !line.ident),   // (the title already identifies it)
    }
  }

  // status line: what the pointer (or the pinned cell) shows
  const STATUS_SEPARATOR = '   ;   '
  const statusText = computed(() => {
    if (stepView.value) return stepStatus.value
    // (the cycle and the instruction are not repeated: the header and the first column show them;
    // the parts are separated by a semicolon with spaces, the middle dot is a symbol of the timeline)
    // An instruction (its first cell or another one): first its identifier (detailed view: the first
    // column shows its text) or its text (compact view: the first column shows its identifier)
    const h = hoverInfo.value
    if (!h?.state) return ''
    const c = h.cell
    if (criticalOnlyView() && c && !c.cellType && c.rowIdx >= 0)      // critical path: the instruction and its link
      return [c.instructionText ?? instrAt(c.instrIdx)?.text ?? '', ...criticalLinkText(c.rowIdx).split(' · ')]
        .filter(Boolean).join(STATUS_SEPARATOR)
    const parts = String(h.state).split(' · ')
    if (c && !c.cellType && c.rowIdx >= 0)
      parts.unshift(isCompact() ? (c.instructionText ?? instrAt(c.instrIdx)?.text ?? '') : instrId(c.rowIdx), cellValues(c))
    return parts.filter(Boolean).join(STATUS_SEPARATOR)
  })

  // A pinned cell that waits for other instructions (data, a port, an older one to retire): the
  // timeline moves so that they are seen too, if they fit with it (the cell itself always stays)
  // the rows it depends on (before: data, a port, an older one to retire) and the rows that depend on
  // it (after: they receive its result)
  function relatedRows(cell) {
    const none = { before: [], after: [] }
    if (cell.cellType || cell.rowIdx < 0) return none
    const hint = hintOf(cell)
    if (hint) return hint.kind === 'consumer' ? { before: [], after: [hint.row] } : { before: [hint.row], after: [] }
    if (['2', ':'].includes(cell.char) && instrKind(cell.instrIdx) === 'load') {
      const primary = primaryOf(cell.rowIdx)
      if (primary) return { before: [primary.row], after: [] }
    }
    return none
  }
  // the window of rows: all of them if they fit; else its own row first, then the rows it depends
  // on (the oldest that fit), then the rows that depend on it
  // the columns of the cells of the related instructions shown with a pinned cell: the last execution
  // cycle of the instructions it depends on, and the first one of those that depend on it
  function relatedCols(cell) {
    const { before, after } = relatedRows(cell)
    const execCols = (r) => rowCells(r).filter(c => c.char === 'E').map(c => c.colIdx)
    const cols = []
    for (const r of before) { const e = execCols(r); if (e.length) cols.push(Math.max(...e)) }
    for (const r of after)  { const e = execCols(r); if (e.length) cols.push(Math.min(...e)) }
    return cols.filter(c => Number.isFinite(c) && c >= 0)
  }
  function showRelatedRows(cell) {
    const { before, after } = relatedRows(cell)
    const slotsOf = (rows) => rows.map(r => slotOfRow[r]).filter(s => s !== undefined && s >= 0)
    const own = slotOfRow[cell.rowIdx]
    const up = slotsOf(before), down = slotsOf(after)
    if (own === undefined || own < 0 || (!up.length && !down.length)) return
    const visible = Math.max(1, visibleRowCount() - 1)
    const top = Math.min(own, ...up), bottom = Math.max(own, ...down)
    let first = scrollRow.value
    if (bottom - top < visible) {                 // everything fits: the least movement
      if (top < first) first = top
      if (bottom >= first + visible) first = bottom - visible + 1
    } else {                                      // its own row and the rows it depends on (as many as fit)
      first = Math.max(top, own - visible + 1)
    }
    first = Math.max(0, Math.min(first, maxScrollRow()))
    if (first !== scrollRow.value) {
      scrollRow.value = first
      keepSelectionInView = true
    }
  }
  // a cell of the memory: the oldest instruction that waits for its block, in the window
  function showBlockWaitRows(cell) {
    if (cell.cellType !== 'resource-cycle') return
    const rows = blockWaitRows(cell)
    const slot = rows.length ? slotOfRow[rows[0]] : undefined
    if (slot === undefined || slot < 0) return
    const visible = Math.max(1, visibleRowCount() - 1)
    if (slot >= scrollRow.value && slot < scrollRow.value + visible) return
    const first = Math.max(0, Math.min(slot - 1, maxScrollRow()))
    if (first !== scrollRow.value) {
      scrollRow.value = first
      keepSelectionInView = true
    }
  }
  function pinCell(cell) {
    logRecord('timeline-pin', { kind: cell.cellType ?? 'instruction', ...(cell.char ? { char: cell.char } : {}) })
    selectedCell.value = cell
    focusedCell = cell
    if (stepView.value && !cell.cellType && cell.rowIdx >= 0) {     // (step by step: only the cursor, and the state)
      pinned.value = { cell, ...buildDetails(cell) }
      present()
      return
    }
    showRelatedRows(cell)
    showBlockWaitRows(cell)
    focusCell(cell)
    pinned.value = { cell, ...buildDetails(cell) }
    drawSelectedCell()
    scheduleFollow(true)
  }
  function releasePin() {
    forgetWay()
    pinned.value = null
    selectedCell.value = null
    focusedCell = null
    clearFocus()
  }
  // a card of a lesson pins a cell (timeline:pin=ROW,CYCLE), now or when the timeline is drawn
  watch(() => simState.timelinePinRequest, (req) => {
    if (!req) return
    simState.timelinePinRequest = null
    if (req.off) { if (pinned.value) { releasePin(); present() } return }
    pendingFocus = { rowIdx: req.row, colIdx: req.col }
    if (timeline.value && interactiveCells.length) applyPendingFocus()
  })
  // the button "type" of the Program panel releases the cell that showed the perf view
  watch(() => simState.timelineReleaseNonce, () => { if (pinned.value) { releasePin(); present() } else clearFocus() })
  // after the timeline is drawn again (other options, zoom): the pinned cell is found again
  function refocusPinned() {
    const old = pinned.value?.cell
    if (!old) return
    const cell = interactiveCells.find(c => c.rowIdx === old.rowIdx && c.colIdx === old.colIdx &&
                                            c.cellType === old.cellType && (c.resourceIndex ?? null) === (old.resourceIndex ?? null))
    if (cell) pinCell(cell)
    else releasePin()
  }
  // The panel of details is open until the user folds it (the pinned cell stays pinned); then it
  // stays folded, also in later sessions, until the user opens it again (»)
  function openDetails() {
    detailsOpen.value = true
  }
  function foldDetails() {
    detailsOpen.value = false
  }
  // A cell of the rows of the resources: the arrows move inside these rows (the border with the
  // rows of the instructions is not crossed). ← from the first cycle: its label (if it is not a
  // folded group); → from the label: the first cycle
  // The row of the cycles (ri = -1) belongs to this zone: ↓ from it goes to the resources, and ↑
  // from the first row of the resources goes to it
  function moveResourceSelection(cur, key) {
    const find = (ri, col) => ri < 0
      ? interactiveCells.find(c => c.cellType === (col < 0 ? 'corner' : 'cycle-header') && c.colIdx === col)
      : interactiveCells.find(c => c.rowIdx === -2 && c.resourceIndex === ri &&
          (col < 0 ? ['resource-label', 'resource-summary-label'].includes(c.cellType) : c.cellType === 'resource-cycle' && c.colIdx === col))
    const lastCol = totalCycles - 1
    let ri = ['cycle-header', 'corner'].includes(cur.cellType) ? -1 : cur.resourceIndex, col = cur.colIdx
    if (key === 'ArrowLeft') col = col > 0 ? col - 1 : (find(ri, -1) ? -1 : col)
    else if (key === 'ArrowRight') col = Math.min(lastCol, col + 1)
    else {
      ri += key === 'ArrowDown' ? 1 : -1
      if (ri < -1 || ri >= resourceRowCount) return true
    }
    const next = find(ri, col)
    if (next && next !== cur) { keepSelectionInView = true; pinCell(next); present() }
    return true
  }
  // The arrows move the pinned instruction or cell: ← → the previous / next cell of its row (from
  // the instruction: → its first cell; ← from the first cell: the instruction; they do not go round:
  // from the last cell → stays, and from the instruction ← stays);
  // ↑ ↓ the row above / below (the same cycle, or the nearest cell of that row). The timeline
  // moves to show it. Without anything pinned (or a cycle or a resource pinned): false
  function moveSelection(key) {
    const cur = pinned.value?.cell
    if (cur && ['resource-cycle', 'resource-label', 'resource-summary-label', 'cycle-header', 'corner'].includes(cur.cellType)) return moveResourceSelection(cur, key)
    if (!cur || cur.cellType || cur.rowIdx < 0) return false
    const header = (r) => interactiveCells.find(c => !c.cellType && c.rowIdx === r && c.colIdx === -1)
    const cellsOf = (r) => rowCells(r).filter(c => c.char && c.char !== ' ').sort((a, b) => a.colIdx - b.colIdx)
    let next = null
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const cells = cellsOf(cur.rowIdx)
      if (!cells.length) return true
      if (cur.colIdx < 0) next = key === 'ArrowRight' ? cells[0] : null
      else {
        const i = cells.findIndex(c => c.colIdx === cur.colIdx)
        // ← from the first one: the instruction (its first column); → from the last cell (R): nothing
        next = key === 'ArrowRight' ? (cells[i + 1] ?? null) : (i > 0 ? cells[i - 1] : header(cur.rowIdx))
      }
    } else {
      let slot = slotOfRow[cur.rowIdx] + (key === 'ArrowDown' ? 1 : -1)     // the row drawn above / below
      while (shownRows[slot] === -1) slot += key === 'ArrowDown' ? 1 : -1      // (not a band of the ROB)
      if (slot < 0 || slot >= shownRows.length) return true
      const r = shownRows[slot]
      if (cur.colIdx < 0) next = header(r)
      else {
        const cells = cellsOf(r)
        next = cells.find(c => c.colIdx === cur.colIdx) ??
               cells.reduce((a, b) => (!a || Math.abs(b.colIdx - cur.colIdx) < Math.abs(a.colIdx - cur.colIdx) ? b : a), null)
      }
    }
    if (next) goToCell(next)
    return true
  }
  // the row in the window (the cycles follow the rows; present() keeps the cell in view)
  function goToCell(next) {
    showRow(next.rowIdx)
    keepSelectionInView = true
    pinCell(next)
    present()
  }
  function showRow(row) {
    const visible = Math.max(1, visibleRowCount() - 1)
    const slot = slotOfRow[row]
    if (slot < scrollRow.value) scrollRow.value = slot
    else if (slot >= scrollRow.value + visible) scrollRow.value = Math.min(maxScrollRow(), slot - visible + 1)
  }

  // ---- Enter (or Space) and Shift+Enter: one cycle in each step, and from the W of an instruction to the one
  // that was waiting for its result (src/chainStep.js) ----
  let way = { 1: new Map(), '-1': new Map() }      // the instructions visited, to go back by the same path
  const forgetWay = () => { way = { 1: new Map(), '-1': new Map() } }
  const chainData = {
    line: (row) => {
      const r = slotOfRow[row] >= 0 ? timeline.value.instructions[row] : null
      return r && r[2] < totalCycles ? { start: r[2], states: String(r[4]).slice(0, totalCycles - r[2]) } : null
    },
    producers: (row) => producersOf(row),
    consumers: (row) => consumersOf(row),
    critical:  (row, col) => !!instrCell(row, col)?.critical,
    chosen:    (dir, row) => way[dir].get(row),
  }
  let lastStepAt = -Infinity
  function followChain(dir, repeat) {
    const cur = pinned.value?.cell
    if (!cur || cur.cellType || cur.rowIdx < 0 || isCompact()) return false
    const next = chainStep(dir, { row: cur.rowIdx, col: cur.colIdx }, chainData)
    const cell = next && instrCell(next.row, next.col), now = performance.now()
    // (the key held down: at a pace that can be followed, and it stops before going to another instruction)
    if (!cell || (repeat && (next.row !== cur.rowIdx || now - lastStepAt < 110))) return true
    lastStepAt = now
    if (next.row !== cur.rowIdx) { way[dir].set(cur.rowIdx, next.row); way[-dir].set(next.row, cur.rowIdx) }
    goToCell(cell)
    return true
  }
  // ---- Step by step: the cursor in program order, and the state in its cycle (src/stepState.js) ----
  // the rows shown, in program order
  const programRows = () => (timeline.value?.instructions ?? []).map((_, r) => r).filter(r => chainData.line(r))
  const lineCol = (row, letter) => {
    const l = chainData.line(row), k = l ? l.states.indexOf(letter) : -1
    return k < 0 ? null : l.start + k
  }
  // the cycle in which an instruction changes the state: its W (a copy, without W: its R); a store, when it
  // writes the cache; the others (a branch...): their R, so that Page Down stops at each instruction
  function effectCol(row) {
    const step = valuesOf(row)
    if (step && typeof step === 'object' && 'v' in step) return storeWriteCycle(row) ?? lineCol(row, 'R')
    return lineCol(row, 'W') ?? lineCol(row, 'R')
  }
  const stepCursor = () => {
    const c = cursorOf()
    return c && c.col >= 0 ? c : null
  }
  const stepState = computed(() => {
    if (!stepView.value || !timeline.value) return null
    void selectedCell.value, void simState.timelineLesson
    const cursor = stepCursor(), last = Math.max(0, totalCycles - 1)
    // (a lesson that shows the cycles one after another: the state in its last cycle shown, not at the end)
    const lesson = simState.lesson ? simState.timelineLesson : null
    const shown = !cursor && Number.isFinite(lesson?.reveal) ? Math.max(0, lesson.reveal) : null
    const col = cursor ? cursor.col : shown ?? last
    const where = cursor || shown !== null ? t('Program state in cycle {c}', { c: col }) : t('Program state at the end of cycle {c}', { c: last })
    const instruction = cursor ? rowName(cursor.row) : ''
    // (the registers that the program does not give, e.g. tmp, have no value until an instruction writes them)
    const given = new Set(['N', ...Object.keys(simState.simulatedProcess?.data?.registers ?? {})])
    const initial = timeline.value.initial && { ...timeline.value.initial,
      registers: Object.fromEntries(Object.entries(timeline.value.initial.registers ?? {}).filter(([name]) => given.has(name))) }
    if (!initial) return { where, instruction, registers: [], arrays: [], none: true, window: { first: 0, shown: [] }, nameW: 1 }
    const effects = programRows().map(row => {
      const step = valuesOf(row), w = step && typeof step === 'object'
      const at = !w ? null : step.w ? lineCol(row, 'W') ?? lineCol(row, 'R') : 'v' in step ? effectCol(row) : null
      return { row, step, at: at ?? Infinity }
    })
    const [types, arrayTypes] = valueTypes()
    const state = stateAt({ initial, valueTypes: types, arrayTypes }, effects, col, cursor?.row ?? null)
    return { where, instruction, ...state, window: registerWindow(state.registers),
             nameW: Math.max(1, ...state.registers.map(r => r.name.length)) }
  })
  // the status line: what the cell of the cursor does, in words of the lesson 0A (no ports, ROB...)
  const stepStatus = computed(() => {
    void selectedCell.value, void simState.timelineLesson
    const cursor = stepCursor(), cell = cursor && instrCell(cursor.row, cursor.col)
    if (!cell) return ''
    const l = chainData.line(cursor.row), latency = l ? [...l.states].filter(ch => ch === 'E').length : 0
    const k = cell.char === 'E' ? execCycleOf(cell) : 0
    const text = { D: t('Dispatch (D)'), R: t('Retire (R)'), '.': t('Waits for its data (·)'), '-': t('Waits to retire, in order (-)'),
                   E: t('Execute (E): cycle {k} of {n}', { k, n: latency }),
                   W: rowResult(cursor.row) ? t('Write (W): {result}', { result: rowResult(cursor.row) }) : t('Write the result (W)') }[cell.char] ?? ''
    const reads = k === 1 ? rowReads(cursor.row) : ''
    return [instrId(cursor.row), text, reads && t('reads {list}', { list: reads })].filter(Boolean).join(STATUS_SEPARATOR)
  })
  let lastProgramStepAt = -Infinity
  // Enter / Shift+Enter: one cycle in program order; Page Down / Page Up: one instruction (where it changes the
  // state). Nothing pinned: the first cell. (A walk of a lesson moves its own cursor: the keys are its own)
  function stepKey(e) {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || isCompact()) return false
    if (!timeline.value || !timelineCanvas.value?.offsetParent || e.ctrlKey || e.altKey || e.metaKey) return false
    const enter = e.key === 'Enter' || e.key === ' ', page = e.key === 'PageDown' || e.key === 'PageUp'
    if (!enter && !page) return false
    if (enter && document.activeElement?.closest('button, a, summary, [role="button"], [contenteditable="true"]')) return false
    const lesson = simState.lesson ? simState.timelineLesson : null
    if (Number.isFinite(lesson?.reveal)) return false
    e.preventDefault()
    const rows = programRows(), cur = pinned.value?.cell
    const dir = enter ? (e.shiftKey ? -1 : 1) : e.key === 'PageDown' ? 1 : -1
    let next
    if (!cur || cur.cellType || cur.rowIdx < 0) {
      const first = rows[0]
      if (first === undefined) return true
      next = enter ? { row: first, col: chainData.line(first).start } : { row: first, col: effectCol(first) }
    }
    else next = enter ? programStep(dir, { row: cur.rowIdx, col: cur.colIdx }, chainData.line, rows)
                      : effectStep(dir, { row: cur.rowIdx, col: cur.colIdx }, effectCol, rows)
    const cell = next && instrCell(next.row, next.col), now = performance.now()
    // (held down: at a pace that can be followed, and it stops at the end of the instruction)
    if (!cell || (e.repeat && ((cur && next.row !== cur.rowIdx) || now - lastProgramStepAt < 110))) return true
    lastProgramStepAt = now
    goToCell(cell)
    return true
  }
  // The instruction related to a cell, only one: where Enter or Shift+Enter goes from it, or the last one
  // that a · waits for. { row, col, kind }, the cell at the other end of the arrow
  function hintOf(cell) {
    if (!cell || cell.cellType || cell.colIdx < 0 || isCompact()) return null
    if (cell.char === '.') {
      const ws = [...new Set(cell.waitDetail?.dependencies ?? [])].map(r => rowCells(r).find(x => x.char === 'W')).filter(Boolean)
      const last = ws.reduce((a, b) => (!a || b.colIdx > a.colIdx ? b : a), null)
      return last ? { row: last.rowIdx, col: last.colIdx, kind: 'producer' } : null
    }
    const dir = cell.char === 'W' ? 1 : cell.char === 'E' && execCycleOf(cell) === 1 ? -1 : 0
    const to = dir ? chainStep(dir, { row: cell.rowIdx, col: cell.colIdx }, chainData) : null
    return to && to.row !== cell.rowIdx ? { ...to, kind: dir > 0 ? 'consumer' : 'producer' } : null
  }
  // A move with an arrow 400 ms or more after the previous one is a deliberate step: the Program and
  // Processor panels show it at once; faster keys (or a key held down) wait until they stop (300 ms)
  let lastArrowAt = -Infinity
  function markDeliberateStep() {
    const now = performance.now()
    if (now - lastArrowAt >= 400) {
      simState.highlightNoDelay = true
      setTimeout(() => { simState.highlightNoDelay = false }, 0)
    }
    lastArrowAt = now
  }
  // ---- The status line: a text that does not fit can be moved (◀ ▶, the wheel) or seen whole ----
  const statusLine = ref(null), statusScroll = ref(null)
  const statusOverflow = ref(false), statusAtStart = ref(true), statusAtEnd = ref(false)
  const statusPopup = ref(null)          // { parts, style }: the text when it was opened
  function updateStatusOverflow() {
    const el = statusScroll.value
    statusOverflow.value = !!el && el.scrollWidth > el.clientWidth + 1
    statusAtStart.value = !el || el.scrollLeft <= 0
    statusAtEnd.value = !el || el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
  }
  function scrollStatus(dir) {
    const el = statusScroll.value
    if (el) el.scrollBy({ left: dir * Math.max(40, el.clientWidth * 0.6), behavior: 'smooth' })
  }
  function onStatusWheel(e) {
    const el = statusScroll.value
    if (!el || !statusOverflow.value) return
    e.preventDefault()
    el.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
  }
  function openStatusPopup() {
    const box = statusLine.value?.getBoundingClientRect()
    if (!box || !statusText.value) return
    statusPopup.value = {
      parts: statusText.value.split(STATUS_SEPARATOR).map(s => s.trim()).filter(Boolean),
      style: { top: `${Math.round(box.bottom + 2)}px`, left: `${Math.round(box.left + 8)}px`,
               maxWidth: `${Math.max(240, Math.round(box.width - 16))}px` },
    }
  }
  function closeStatusPopupOutside(e) {
    if (statusPopup.value && !e.target.closest?.('#timeline-status-popup, #timeline-status')) statusPopup.value = null
  }
  watch(statusText, async () => {
    await nextTick()
    if (statusScroll.value) statusScroll.value.scrollLeft = 0
    updateStatusOverflow()
  })
  watch(pinned, (p) => { if (!p) statusPopup.value = null })
  let statusResize = null
  onMounted(() => {
    document.addEventListener('mousedown', closeStatusPopupOutside)
    if (typeof ResizeObserver !== 'undefined' && statusLine.value) {
      statusResize = new ResizeObserver(() => updateStatusOverflow())
      statusResize.observe(statusLine.value)
    }
  })
  onUnmounted(() => {
    document.removeEventListener('mousedown', closeStatusPopupOutside)
    statusResize?.disconnect()
  })

  function onKeyDown(e) {
    if (e.key === 'Escape' && statusPopup.value) { statusPopup.value = null; return }
    if (e.key === 'Escape' && pinned.value) return releasePin()
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return
    if (!timeline.value || !timelineCanvas.value?.offsetParent) return
    if (stepView.value && stepKey(e)) return
    // (Page Down / Page Up with a cell of an instruction pinned, in the detailed view too: one instruction)
    if (!stepView.value && (e.key === 'PageDown' || e.key === 'PageUp') && pinned.value && !pinned.value.cell.cellType &&
        pinned.value.cell.rowIdx >= 0 && stepKey(e)) return
    // (a button with the focus keeps its Enter and its Space)
    if ((e.key === 'Enter' || e.key === ' ') && pinned.value && !e.ctrlKey && !e.altKey && !e.metaKey &&
        !document.activeElement?.closest('button, a, summary, [role="button"], [contenteditable="true"]')) {
      if (!e.repeat) markDeliberateStep()
      if (followChain(e.shiftKey ? -1 : 1, e.repeat)) e.preventDefault()
      return
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && pinned.value) markDeliberateStep()
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && moveSelection(e.key)) {
      e.preventDefault()
      return
    }
    const moves = { ArrowDown: () => scrollTo(scrollRow.value + 1), ArrowUp: () => scrollTo(scrollRow.value - 1),
                    PageDown: () => iterationStep(1), PageUp: () => iterationStep(-1),
                    Home: () => scrollTo(0), End: () => scrollTo(maxScrollRow()) }
    if (moves[e.key]) { e.preventDefault(); moves[e.key]() }
  }

  // A cell where an instruction waits for data ('.'): the last execution cycle (E/L) of the
  // instructions it waits for is marked in the timeline (it executes in the next cycle, thanks to
  // the bypass), and the Program panel marks them and the variables (simState.dependenceHighlight)
  function showDataDependences(cell, quiet = false) {
    const detail = cell?.waitDetail
    if (cell?.char === '*' && detail?.reason === 'ports') { showPortConflict(cell, quiet); return }
    if (!cell || cell.char !== '.' || detail?.reason !== 'data') { simState.dependenceHighlight = null; return }
    const rows = [...new Set(detail.dependencies ?? [])]
    const marks = [], producers = new Set()
    for (const r of rows) {
      const header = interactiveCells.find(c => c.rowIdx === r && c.colIdx === -1)
      if (header) producers.add(header.instrIdx)
      const exec = interactiveCells.filter(c => c.rowIdx === r && c.colIdx >= 0 && c.char === 'E')
      if (exec.length) marks.push(exec.reduce((a, b) => (b.colIdx > a.colIdx ? b : a)))
    }
    const vars = [...producers].map(i => instrAt(i)?.destin).filter(Boolean)
    simState.dependenceHighlight = { producers: [...producers], vars }
    const ctx = overlayContext(quiet)
    if (!ctx) return
    ctx.save()
    ctx.fillStyle   = 'rgba(21, 101, 192, 0.22)'
    ctx.strokeStyle = '#1565c0'
    ctx.lineWidth   = 2
    for (const c of marks) {
      ctx.fillRect(c.x, c.y, cellW, cellH)
      ctx.strokeRect(c.x + 1, c.y + 1, cellW - 2, cellH - 2)
    }
    ctx.restore()
  }

  // A LOAD in its W: where its data comes from (the cycle before): the fill buffer that brought the
  // block (it missed) or the line of the cache (a hit)
  function loadDataSource(cell) {
    const m = memoryInfo(cell.rowIdx)
    if (!m) return null
    const col = cell.colIdx - 1
    if (m.result !== 'hit' || rowCells(cell.rowIdx).some(c => '!2:@'.includes(c.char))) {
      const f = fillOf(m.block, col, cell.rowIdx)
      return f ? t('data comes from fill buffer {f}', { f }) : t('data comes from a fill buffer')
    }
    const l = lineOf(m.block, col)
    return l ? t('data comes from cache line {l}', { l }) : t('data comes from the cache')
  }
  // HIT, MISS, 2ary MISS (translated): the start of the messages of the memory, in green / red
  const hitMissLabel = (r) => t(r === 'hit' ? 'HIT' : r === 'secondary' ? '2ary MISS' : 'MISS')
  // A PREFETCH: HIT (its block is in a line of the cache), MISS (it requests its block: the fill
  // buffer it gets and the line where the block is placed) or 2ary MISS (the block is already
  // coming: the fill buffer that brings it and its line). { result, fill: {res, col}, line: {res, col} }
  // (the cycle in which each one holds the block first; null: not known, compact view)
  function prefetchPlacement(row) {
    const m = memoryInfo(row)
    if (!m?.prefetch) return null
    const cells = rowCells(row)
    if (!cells.length) return null
    const execs = cells.filter(c => c.char === 'E').map(c => c.colIdx)
    const start = execs.length ? Math.min(...execs) : Math.min(...cells.map(c => c.colIdx))
    const first = (pred) => {
      for (let col = start; col < totalCycles; col++) {
        const res = resourceDetail.find(r => pred(r, col))
        if (res) return { res, col }
      }
      return null
    }
    const isFill = (r, col, own) => r.bufferType === 'fill' && bufHolds(r, col, m.block) &&
                                    (!own || (slotOf(r, col).instruction_indices ?? []).includes(row))
    const isLine = (r, col) => r.cacheLineIndex !== undefined && lineHolds(r, col, m.block)
    let result, fill
    if (m.result === 'requested') {
      result = 'miss'
      fill = first((r, col) => isFill(r, col, true)) ?? first((r, col) => isFill(r, col, false))
    } else {
      const coming = resourceDetail.find(r => isFill(r, start, false))
      if (!coming) {
        const line = resourceDetail.find(r => isLine(r, start))
        return { result: 'hit', fill: null, line: line ? { res: line, col: start } : null }
      }
      result = 'secondary'
      fill = { res: coming, col: start }
    }
    let line = null
    for (let col = fill?.col ?? start; col < totalCycles && !line; col++) {
      const res = resourceDetail.find(r => isLine(r, col))
      if (res) line = { res, col }
    }
    return { result, fill, line }
  }
  function prefetchText(row) {
    const pf = prefetchPlacement(row)
    if (!pf) return null
    const f = pf.fill ? `F${pf.fill.res.bufferIndex}` : '?', l = pf.line ? `C${pf.line.res.cacheLineIndex}` : '?'
    return hitMissLabel(pf.result) + ': ' + (
      pf.result === 'hit'  ? t('the block is in cache line {l}', { l }) :
      pf.result === 'miss' ? t('the block is requested to MM with fill buffer {f}; it will be placed in cache line {l}', { f, l })
                           : t('the block is already coming in fill buffer {f}; it will be placed in cache line {l}', { f, l }))
  }
  // A text with HIT / MISS / 2ary MISS: its parts, those marked from the label to the end of the part
  // of the status line (or of the text)
  function hitMissParts(text) {
    const s = String(text ?? '')
    const labels = [['secondary', hitMissLabel('secondary')], ['miss', t('Cache MISS')], ['miss', hitMissLabel('miss')], ['hit', hitMissLabel('hit')]]
    for (const [kind, label] of labels) {
      const i = s.indexOf(label + ':')
      if (i < 0) continue
      const rest = s.slice(i + label.length)
      const end = rest.indexOf(STATUS_SEPARATOR)
      const tail = end < 0 ? rest : rest.slice(0, end)
      return [{ text: s.slice(0, i) }, { text: label, cls: `hm-label hm-${kind}` }, { text: tail, cls: `hm-${kind}` },
              ...(end < 0 ? [] : [{ text: rest.slice(end) }])]
    }
    return [{ text: s }]
  }
  // A wait for the memory (! after the first one, :): what it waits for, in this cycle
  // the kind of miss of a LOAD: Cache MISS (it requested its block) or 2ary MISS (it was coming)
  const missLabel = (row) => memoryInfo(row)?.result === 'secondary' ? t('2ary MISS') : t('Cache MISS')
  // a miss that waits to be admitted (f): what it waits for (only the oldest one can wait for a
  // line of the cache or a write buffer; the ones behind it wait for a fill buffer)
  function queuedText(state) {
    if (state === 'queued_line') return t('a fill buffer is free, but no cache line: it waits for one (f)')
    if (state === 'queued_write') return t('a fill buffer is free, but the line to replace is dirty and no write buffer is free: it waits for one (f)')
    return t('no fill buffer is free: it waits for one (f)')
  }
  const lowerFirst = (text) => text ? text.charAt(0).toLocaleLowerCase() + text.slice(1) : text
  function cacheWaitText(detail, col = null, row = null) {
    const a = blockName(detail.block_address), blockAddress = detail.block_address
    switch (detail.buffer_state) {
      case 'queued_fill':       return t('Wait for fill-buffer slot for block {a}', { a })
      case 'queued_write':      return t('Wait for write-buffer slot before filling block {a}', { a })
      case 'queued_line':       return t('Wait for a cache line before filling block {a}', { a })
      case 'waiting_mm':        return t('Wait for MM issue slot for block {a}', { a })
      case 'waiting_writeback': return t('Wait for dirty writeback before filling block {a}', { a })
    }
    // (what has already happened: the cycle in which the block was requested from MM)
    const asked = col === null ? null : blockRequestCycle(col, blockAddress)
    // (and, briefly, the fill buffer and the line of the cache that receive the block)
    const assigned = col === null ? [] : [fillOf(blockAddress, col, row), lineOf(blockAddress, col)].filter(Boolean)
    return t('Wait for block {a}', { a }) + (asked !== null ? ` (${t('requested from MM in cycle {c}', { c: asked })})` : '') +
           (assigned.length ? ` · ${t('assigned: {list}', { list: assigned.join(', ') })}` : '')
  }
  function formatProcessingTooltip(cell) {
    const detail = cell.waitDetail
    if ((cell.char === '!' || cell.char === '2') && detail?.reason === 'cache') {
      // the miss: the fill buffer and the line assigned to bring the block (in this cycle)
      const a = detail.block_address, col = cell.colIdx
      const f = fillOf(a, col, cell.rowIdx), l = lineOf(a, col)
      if (cell.char === '2')
        return t('2ary MISS: block {a}', { a: blockName(a) }) +
               (f ? ' · ' + t('it shares fill buffer {f}', { f }) + (l ? ` (${t('cache line {l}', { l })})` : '') : '')
      if (cell.shown === 'f')
        return missLabel(cell.rowIdx) + ': ' + t('block {a}', { a: blockName(a) }) + ' · ' + queuedText(detail.buffer_state)
      const assigned = f && l ? t('fill buffer {f} and cache line {l} assigned', { f, l })
                     : f ? t('fill buffer {f} assigned', { f }) : ''
      const firstMiss = instrCell(cell.rowIdx, col - 1)?.char !== '!'
      if (firstMiss && QUEUED_STATES.includes(detail.buffer_state))
        return t('Cache MISS: block {a}', { a: blockName(a) }) + ' · ' + queuedText(detail.buffer_state)
      if (!detail.buffer_state || detail.buffer_state === 'reading')
        return (firstMiss ? t('Cache MISS: block {a}', { a: blockName(a) }) : missLabel(cell.rowIdx) + ': ' + t('admitted: block {a}', { a: blockName(a) })) +
               (assigned ? ' · ' + assigned : '')
      if (firstMiss) return t('Cache MISS: block {a}', { a: blockName(a) }) + ' · ' + cacheWaitText(detail)
    }
    if (cell.char === '@' && detail?.reason === 'cache-return')
      return t('Wait for the cache return (up to {n} per cycle from the fill buffers): block {a}',
               { a: blockName(detail.block_address), n: simState.simulatedProcess?.rThru ?? 1 })
    if (cell.char === '.' && detail?.reason === 'data') {
      const dependencies = [...new Set(detail.dependencies ?? [])]
        .filter(index => timeline.value.instructions[index])
        .map(index => label(index))
      // (the instructions are emphasized in the timeline: only their identifiers)
      if (dependencies.length)
        return t('Wait for data from the previous instructions ({list})', { list: dependencies.join(' & ') })
    }
    if (cell.char === '*' && detail?.reason === 'ports') {
      const ports = detail.ports.map(port => `P${port}`).join(', ')
      return ports ? t('Port conflict: {ports}', { ports }) : t('Port conflict')
    }
    if (cell.char === '*' && detail?.reason === 'issue-bandwidth') {
      return t('Wait: issue width full')
    }
    if (detail?.reason === 'cache') {
      const text = cacheWaitText(detail, cell.colIdx, cell.rowIdx)
      return instrKind(cell.instrIdx) === 'load' ? missLabel(cell.rowIdx) + ': ' + lowerFirst(text) : text
    }
    return charToProcessingState(
      cell.char,
      cell.first_exec_stage ? cell.port : null,
      cell.addr,
      cell.memoryOperation
    )
  }

  // Tooltip of an instruction (row):
  //   [iter,instr] text
  //   Port: Px; Lat: L c.
  //   LOAD/STORE MEMORY address: a        (only memory instructions)
  // ---- A cell where an instruction waits for a port ('*') ----
  // The ports it waits for and the instructions that use them in that cycle (the conflict)
  const rowHeaderCell = (row) => interactiveCells.find(c => c.rowIdx === row && c.colIdx === -1)
  function portConflict(cell) {
    const c = cell.colIdx
    const owners = (p) => timeline.value?.portUsageInstrByPort?.[String(p)]?.[c] ?? []
    const conflicts = (cell.waitDetail?.ports ?? []).flatMap(p => owners(p).map(row => ({ port: p, row })))
    return { c, conflicts }
  }
  const label = (row) => instrId(row)
  function portConflictLines(cell) {
    if (cell?.char !== '*' || cell.waitDetail?.reason !== 'ports') return null
    const { conflicts } = portConflict(cell)
    const ports = (cell.waitDetail.ports ?? []).map(p => `P${p}`).join(', ')
    const lines = [[{ text: t('Waits for a free port') + ' (' + ports + ')', kind: 'perf' }]]
    for (const { port, row } of conflicts) {
      const h = rowHeaderCell(row)
      lines.push([{ text: `P${port} ← `, kind: 'perf', chip: 'port' }, { text: label(row) + ' ', kind: 'id' },
                  { text: h?.instructionText ?? '', kind: 'instr' }])
    }
    return lines
  }
  // the instructions of the conflict are marked in the timeline (and their port, if its row is
  // shown) and in the Program panel (simState.dependenceHighlight with kind 'port')
  function showPortConflict(cell, quiet = false) {
    const { c, conflicts } = portConflict(cell)
    const instrs = new Set()
    const ctx = overlayContext(quiet)
    if (ctx) {
      ctx.save()
      ctx.fillStyle = 'rgba(245, 124, 0, 0.25)'
      ctx.strokeStyle = '#e65100'
      ctx.lineWidth = 2
      for (const { port, row } of conflicts) {
        const x = interactiveCells.find(k => k.rowIdx === row && k.colIdx === c)
        if (x) { ctx.fillRect(x.x, x.y, cellW, cellH); ctx.strokeRect(x.x + 1, x.y + 1, cellW - 2, cellH - 2) }
        markPortRow(ctx, port, c, 'port')
        const h = rowHeaderCell(row)
        if (h) instrs.add(h.instrIdx)
      }
      ctx.restore()
    }
    simState.dependenceHighlight = { producers: [...instrs], vars: [], kind: 'port' }
  }

  // (as lines of parts { text, kind }: each kind has its own colour, see .tt-* below)
  // The instruction of a row: of the loop body, or (index >= its length) of the block after each call
  // the kind of an instruction of the program: 'load', 'store', 'prefetch', 'branch' or 'other'
  function instrKind(i) {
    const ins = instrAt(i)
    if (/MEM/.test(ins?.type ?? '')) return ins.oper === 'LOAD' ? 'load' : ins.oper === 'PREFETCH' ? 'prefetch' : 'store'
    return ins?.type === 'BRANCH' ? 'branch' : 'other'
  }
  function instrAt(i) {
    const p = simState.simulatedProcess
    const n = p?.instruction_list?.length ?? 0
    return i < n ? p?.instruction_list?.[i] : p?.epilogue?.[i - n]
  }

  function instructionTooltipLines(cell) {
    const port = cell.port !== null && cell.port !== undefined ? `P${cell.port}` : '–'
    const lat  = Number.isFinite(cell.latency) ? cell.latency : '–'
    // one line per item (the panel of details); the identification of the instruction is marked
    // (ident): the status line does not repeat it, the first column shows it
    const ident = (line) => Object.assign(line, { ident: true })
    const lines = [
      ident([{ text: `${instrId(cell.rowIdx)} `, kind: 'id' },
             { text: cell.instructionText || t('Instruction description unavailable'), kind: 'instr' }]),
      // (the port and the memory address, when the timeline shows the ports and the memory:
      // a lesson that hides them has not presented them)
      ...(timelineOptions.showPorts ? [[{ text: t('Port: {p}', { p: port }), kind: 'perf' }]] : []),
      [{ text: lat === 1 ? t('Latency: 1 cycle') : t('Latency: {l} cycles', { l: lat }), kind: 'perf' }],
    ]
    if (timelineOptions.showCache && cell.memoryOperation && Number.isFinite(cell.addr) && cell.addr >= 0)
      lines.push([{ text: `${cell.memoryOperation === 'Store to' ? 'STORE' : cell.memoryOperation === 'Prefetch of' ? 'PREFETCH' : 'LOAD'} MEMORY address: ${cell.addr}`, kind: 'mem' }])
    if (cell.wrongPath || cell.mispredicted)
      lines.push([{ text: cell.wrongPath ? t('wrong path (squashed)') : t('mispredicted branch'), kind: 'note' }])
    return lines
  }

  let downX = 0, downY = 0
  // Compact view: a double click on a cell of an instruction goes to the detailed view, at that cell
  let pendingFocus = null
  function onDoubleClick(e) {
    if (!isCompact()) return
    const cell = cellAtEvent(e)
    if (!cell || cell.cellType || cell.rowIdx < 0) return
    pendingFocus = { rowIdx: cell.rowIdx, colIdx: cell.colIdx }
    simState.timelineView = 'detailed'
  }
  function applyPendingFocus() {
    if (!pendingFocus || isCompact() || !timeline.value) return
    const { rowIdx, colIdx } = pendingFocus
    pendingFocus = null
    const cell = interactiveCells.find(c => !c.cellType && c.rowIdx === rowIdx && c.colIdx === colIdx) ??
                 interactiveCells.find(c => !c.cellType && c.rowIdx === rowIdx && c.colIdx === -1)
    if (!cell || slotOfRow[rowIdx] < 0) return
    scrollRow.value = Math.min(maxScrollRow(), Math.max(0, slotOfRow[rowIdx] - 3))
    keepSelectionInView = true
    pinCell(cell)
    present()
  }
  function onClick(e) {
    if (bare.value && !stepView.value) return
    if (Math.abs(e.clientX - downX) > 4 || Math.abs(e.clientY - downY) > 4) return   // a drag
    // a compressed row: the window of its group moves to show it (centred)
    const rect = timelineCanvas.value.getBoundingClientRect()
    const sg = segmentAt(e.clientY - rect.top)
    if (sg?.compressed && e.clientX - rect.left <= view.w) {
      showResourceRow(sg.ri, true)
      present()
      return
    }
    const cell = cellAtEvent(e)
    if (cell?.cellType === 'resource-summary-label' && !isCompact()) {
      timelineOptions[cell.option] = !timelineOptions[cell.option]
      return
    }
    if (!cell) return releasePin()
    const same = (a, b) => a.rowIdx === b.rowIdx && a.colIdx === b.colIdx && a.cellType === b.cellType &&
                           (a.resourceIndex ?? null) === (b.resourceIndex ?? null)
    if (pinned.value && same(pinned.value.cell, cell)) return releasePin()
    forgetWay()
    pinCell(cell)
  }

/* ------------------------------------------------------------------
/* ------------------------------------------------------------------
 * Help support
 * ------------------------------------------------------------------ */
  const showHelp1 = ref(false);
  const helpIcon1 = ref(null);
  const helpPosition = ref({ top: '0%', left: '0%' });

  function openHelp1()  { nextTick(() => { showHelp1.value = true }) }
  function closeHelp1() { showHelp1.value  = false }

</script>

<template>
  <div class="main">
    <div class="header">
      <div class="section-title-and-info">
        <span ref="helpIcon1" class="info-icon" @click="openHelp1" :title="t('Show help')">
          <img src="/img/info.png" class="info-img">
        </span>
        <span class="header-title" v-html="tNames('Timeline: program {program} executed on {processor}', { program: simState.simulatedProcess.name, processor: simState.processorName })"></span>
      </div>
      <!-- The view: detailed (letters, the first instructions) or compact (colours, many iterations) -->
      <span v-if="!lessonFill" class="timeline-zoom" id="timeline-zoom">
        <button id="timeline-zoom-out" :disabled="(timelineOptions.zoom ?? 0) <= ZOOM_MIN" @click="zoomBy(-1)" :title="t('Smaller cells')">−</button>
        <button id="timeline-zoom-fit" :class="{ on: !(timelineOptions.zoom ?? 0) }" @click="zoomBy(0)"
                :title="t('Fit: cells as large as the text allows, with at least {n} rows of instructions in view', { n: MIN_INSTR_ROWS })">{{ t('Fit') }}</button>
        <button id="timeline-zoom-in" :disabled="(timelineOptions.zoom ?? 0) >= ZOOM_MAX" @click="zoomBy(1)" :title="t('Larger cells')">+</button>
      </span>
      <span v-if="!lessonFill" class="view-switch" id="timeline-view" role="radiogroup"
            :title="t('Detailed: every instruction, with letters. Compact: colours only, many iterations, only the instructions ticked in the Program panel')">
        <button :class="{ on: simState.timelineView === 'detailed' }" role="radio" :aria-checked="simState.timelineView === 'detailed'"
                id="timeline-view-detailed" @click="simState.timelineView = 'detailed'">{{ t('Detailed') }}</button>
        <button :class="{ on: simState.timelineView === 'compact' }" role="radio" :aria-checked="simState.timelineView === 'compact'"
                id="timeline-view-compact" @click="simState.timelineView = 'compact'">{{ t('Compact') }}</button>
        <button :class="{ on: simState.timelineView === 'step' }" role="radio" :aria-checked="simState.timelineView === 'step'"
                id="timeline-view-step" @click="simState.timelineView = 'step'; $event.currentTarget.blur()"
                :title="t('One instruction after another, with the values of the registers and of the memory')">{{ t('Step by step') }}</button>
      </span>
      <!-- compact view: only the instructions of the critical path, and the links between them -->
      <span v-if="simState.timelineView === 'compact'" class="view-switch">
        <button :class="{ on: simState.timelineCriticalOnly }" id="timeline-critical-only" :aria-pressed="!!simState.timelineCriticalOnly"
                @click="simState.timelineCriticalOnly = !simState.timelineCriticalOnly"
                :title="t('Only the instructions of the critical path, and the links between them (data, the order of dispatch or retire, a full ROB)')">{{ t('Critical path') }}</button>
        <button :class="{ on: prefetchOn }" id="timeline-prefetch" :aria-pressed="prefetchOn" :disabled="!hasPrefetch || !cacheEnabled"
                @click="simState.timelinePrefetch = !simState.timelinePrefetch"
                :title="hasPrefetch && cacheEnabled ? t('What each PREFETCH did (in time, late, not used, cancelled, redundant), and the LOAD that used its block: strong colours and arrows for the LOADs of the critical path. Point at a PREFETCH or a LOAD: its pair.') : t('The program has no PREFETCH instructions (or the processor has no cache)')">{{ t('Prefetch') }}</button>
      </span>
    </div>

    <div v-if="timelineError" class="execution-validation-error" role="alert">
      {{ timelineError }}
    </div>
    <!-- What the pointer shows (or the pinned cell): one line -->
    <div class="timeline-status" id="timeline-status" ref="statusLine" :class="{ pinned: !!pinned }">
      <span v-if="statusText" ref="statusScroll" class="status-text" :class="{ clickable: statusOverflow && pinned }"
            @scroll="updateStatusOverflow" @wheel="onStatusWheel" @click="statusOverflow && pinned && openStatusPopup()"
            :title="statusOverflow ? (pinned ? t('Click: the whole text in a window. Wheel or ◀ ▶: move the text.') : t('The text does not fit: click the cell to pin it, and then you can read the whole text.')) : ''"
        >{{ pinned ? '📌 ' : '' }}<span v-for="(hm, k) in hitMissParts(statusText)" :key="k" :class="hm.cls">{{ hm.text }}</span></span>
      <!-- PREFETCH: the colours of what each PREFETCH did -->
      <span v-else-if="simState.timelineView === 'compact' && prefetchOn" class="status-hint compact-legend" id="timeline-prefetch-legend">
        <span class="cl" style="background:#00897b"></span>{{ t('in time') }}
        <span class="cl" style="background:#ef6c00"></span>{{ t('late') }}
        <span class="cl" style="background:#8d8d8d"></span>{{ t('not used') }}
        <span class="cl" style="background:#e57373"></span>{{ t('cancelled') }}
        <span class="cl" style="background:#cfd8dc"></span>{{ t('redundant') }}
        <span class="dbl">({{ t('light: a LOAD off the critical path') }})</span>
        <span class="lk" style="color:#00897b">→</span>{{ t('PREFETCH → its LOAD') }}
      </span>
      <!-- critical path only: the colours of the links -->
      <span v-else-if="simState.timelineView === 'compact' && simState.timelineCriticalOnly" class="status-hint compact-legend">
        <span class="cl" style="background:#555"></span>{{ t('execution (E)') }}
        <span class="cl cl-half" style="background:#9e9e9e"></span>{{ t('other phase of the path') }}
        <span class="lk" style="color:#1565c0">→</span>{{ t('data') }}
        <span class="lk" style="color:#ad1457">→</span>{{ t('port') }}
        <span v-if="cacheEnabled" class="lk" style="color:#7b1fa2">→</span><template v-if="cacheEnabled">{{ t('memory') }}</template>
        <span v-if="cacheEnabled && hasPrefetch" class="lk" style="color:#ef6c00">→</span><template v-if="cacheEnabled && hasPrefetch">{{ t('late PREFETCH') }}</template>
        <span class="lk" style="color:#2e7d32">→</span>{{ t('dispatch in order') }}
        <span class="lk" style="color:#616161">→</span>{{ t('retire in order') }}
        <span class="lk" style="color:#e65100">⇢</span>{{ t('full ROB') }}
        <span class="dbl">· {{ t('point at a row: its link') }}</span>
      </span>
      <span v-else-if="simState.timelineView === 'compact'" class="status-hint compact-legend">
        <span class="cl" style="background:#555"></span>{{ t('execution (E)') }}
        <template v-if="cacheEnabled"><span class="cl" style="background:#c9a0dc"></span>{{ t('memory waits') }}</template>
        <span class="cl" style="background:#ffd600"></span>{{ t('mispredicted branch') }}
        <span class="dbl">· {{ t('double click: detailed view') }}</span>
      </span>
      <span v-else-if="!bare && !stepView" class="status-hint">{{ t('Point at a cell to see its relations; click it to pin it and see its explanation.') }}</span>
      <!-- a text that does not fit: move it, or see it whole (a pinned cell; else a mark) -->
      <span v-if="statusText && statusOverflow && pinned" class="status-scroll" id="timeline-status-scroll">
        <button type="button" :disabled="statusAtStart" @click="scrollStatus(-1)" :title="t('Back: the start of the text')">◀</button>
        <button type="button" :disabled="statusAtEnd" @click="scrollStatus(1)" :title="t('Forward: the rest of the text')">▶</button>
        <button type="button" @click="openStatusPopup()" :title="t('The whole text in a window')">⤢</button>
      </span>
      <span v-else-if="statusText && statusOverflow" class="status-more"
            :title="t('The text does not fit: click the cell to pin it, and then you can read the whole text.')">⋯</span>
    </div>
    <!-- the whole text of the line, one part per line -->
    <div v-if="statusPopup" class="status-popup" id="timeline-status-popup" role="dialog" :style="statusPopup.style"
         @click.stop>
      <button type="button" class="status-popup-close" @click="statusPopup = null" :title="t('Close (Esc)')">×</button>
      <div v-for="(part, i) in statusPopup.parts" :key="i" class="status-popup-part"><span v-for="(hm, k) in hitMissParts(part)" :key="k" :class="hm.cls">{{ hm.text }}</span></div>
    </div>
    <div class="timeline-body">
      <div class="output-block-wrapper" id="canvas-container">
        <canvas ref="timelineCanvas"></canvas>
        <div v-if="timelineLoading" class="timeline-loading" id="timeline-loading">{{ t('Simulating the timeline…') }}</div>
        <canvas ref="overlayCanvas" class="timeline-overlay"></canvas>
        <canvas v-show="!bare" ref="minimapCanvas" class="timeline-minimap" id="timeline-minimap"
                :title="t('The whole timeline: click or drag to move the window. Wheel: one row; Page Up / Page Down: one iteration')"
                @mousedown.stop="onMinimapDown" @mousemove.stop="onMinimapMove"></canvas>
      </div>
      <button v-if="!detailsOpen && !bare && simState.timelineView === 'detailed'" class="details-strip" id="timeline-details-open" @click="openDetails"
              :title="t('Open the panel of details')">» <span>{{ t('Details') }}</span></button>
      <!-- (the compact view has no panel of details: it keeps its state for the detailed view) -->
      <!-- Step by step: the state in the cycle of the cursor (also in a lesson that shows only the timeline) -->
      <aside v-if="stepView && stepState" class="timeline-details timeline-state" :class="{ large: lessonFill }" id="timeline-state">
        <div class="details-head state-head"><b>{{ stepState.where }}</b>
          <span v-if="stepState.window.shown.length < stepState.registers.length" class="state-of" id="timeline-state-window">{{
            t('registers {a}–{b} of {n}', { a: stepState.window.first + 1, b: stepState.window.first + stepState.window.shown.length, n: stepState.registers.length }) }}</span></div>
        <!-- (the lines keep their place while the cursor moves: always there, one line each) -->
        <div class="state-instr" :title="stepState.instruction">{{ stepState.instruction || '\u00a0' }}</div>
        <p v-if="stepState.none" class="details-hint">{{ t('This program has no data: the timeline has no values to show.') }}</p>
        <!-- (2 columns, at most 3 lines: src/stepState.js, registerWindow) -->
        <div class="state-regs" id="timeline-state-registers" :style="{ '--name': `${stepState.nameW}ch` }">
          <div v-for="r in stepState.window.shown" :key="r.name" class="state-reg" :class="{ changed: r.changed, read: r.read }">
            <span class="state-name">{{ r.name }}</span><span class="state-value">{{ r.value }}</span>
          </div>
        </div>
        <div v-for="a in stepState.arrays" :key="a.name" class="state-array" :id="`timeline-state-${a.name}`">
          <div class="state-array-name">{{ a.name }}<span v-if="a.cells.length < a.length" class="state-of">{{ t('{n} elements', { n: a.length }) }}</span></div>
          <div class="state-cells">
            <div v-for="c in a.cells" :key="c.index" class="state-cell" :class="{ changed: c.changed, used: c.used }">
              <span class="state-index">{{ c.index }}</span><span class="state-value">{{ c.value }}</span>
            </div>
          </div>
        </div>
        <p v-if="!simState.lesson" class="details-hint state-keys">{{ t('Enter: one cycle. Page Down: one instruction. With Shift, or Page Up: back.') }}</p>
      </aside>
      <aside v-else-if="detailsOpen && !bare && simState.timelineView === 'detailed'" class="timeline-details" id="timeline-details">
        <div class="details-head">
          <b>{{ t('Details') }}</b>
          <button class="details-close" @click="foldDetails" :title="t('Fold the panel of details')">«</button>
        </div>
        <template v-if="pinned">
          <div class="details-title">{{ pinned.title }}</div>
          <!-- first what is the same in all the cells of the row, and then the cell, with room for its longest
               texts: the texts do not go up and down when the student moves along the row -->
          <div v-if="pinned.info.length" class="details-info">
            <div v-for="(line, i) in pinned.info" :key="i">
              <span v-for="(part, j) in line" :key="j" :class="`tt-${part.kind}`">{{ part.text }}</span>
            </div>
          </div>
          <div v-if="pinned.cycle !== null" class="details-cycle details-now">{{ t('Cycle {c}', { c: pinned.cycle }) }}</div>
          <!-- (one line per part: the parts of the status line are separated by ' · ') -->
          <div v-if="pinned.state" :class="{ 'details-state': pinned.cycle !== null }">
            <div v-for="(part, i) in String(pinned.state).split(' · ').filter(Boolean)" :key="'state' + i" class="details-cycle"><span v-for="(hm, k) in hitMissParts(part)" :key="k" :class="hm.cls">{{ hm.text }}</span></div>
          </div>
          <p v-if="pinned.text" class="details-text" :class="{ 'details-text-cell': pinned.cycle !== null }">{{ pinned.text }}</p>
          <div v-if="pinned.lines.length" class="details-lines">
            <div v-for="(line, i) in pinned.lines" :key="i">
              <template v-for="(part, j) in line" :key="j"><span v-if="part.chip" :class="['sw', `sw-${part.chip}`]"></span><span :class="`tt-${part.kind}`">{{ part.text }}</span></template>
            </div>
          </div>
        </template>
        <div v-else class="details-general">
          <p class="details-hint">{{ t('Click a cell to pin it and read here all the details of its execution.') }}</p>
          <p class="details-hint">{{ t('Navigate the timeline using the keyboard arrows and Page Up / Page Down, or the mouse wheel.') }}</p>
          <p class="details-hint">{{ t('The minimap (right) represents the whole timeline.') }}</p>
          <p class="details-hint" v-if="timelineOptions.showPorts || (cacheEnabled && timelineOptions.showCache)">{{ t('Click the name of a group of resources (Ports, Cache…) to show or hide its rows.') }}</p>
        </div>
      </aside>
    </div>
  </div>

  <Teleport to="body">
    <HelpComponent v-if="showHelp1" :position="helpPosition" :title="t('Timeline')"
       :text="t('help.timeline')"
       @close="closeHelp1" />
  </Teleport>
</template>

<style scoped>
  .timeline-zoom { display: inline-flex; margin-right: 8px; border: 1px solid #b0bec5; border-radius: 5px; overflow: hidden; vertical-align: middle; }
  .timeline-zoom button { border: none; background: #fff; padding: 1px 8px; cursor: pointer; font-size: 0.85em; }
  .timeline-zoom button + button { border-left: 1px solid #b0bec5; }
  .timeline-zoom button:hover:not(:disabled) { background: #e3f2fd; }
  .timeline-zoom button.on { background: #1565c0; color: #fff; }
  .timeline-zoom button:disabled { opacity: 0.4; cursor: default; }
  .timeline-status {
    display:     flex;
    align-items: center;
    gap:         12px;
    min-height:  1.6em;
    padding:     2px 8px;
    font-size:   0.9375rem;
    color:       #1f2a3a;
    background:  #f6f8fb;
    border-top:  1px solid #e3e8ef;
    border-bottom: 1px solid #e3e8ef;
    white-space: nowrap;
    overflow:    hidden;
    text-overflow: ellipsis;
  }
  .timeline-status.pinned { background: #fff3c4; }
  .status-hint { color: #777; }
  .timeline-body { display: flex; flex: 1 1 auto; min-height: 0; }
  .timeline-body > .output-block-wrapper { flex: 1 1 auto; min-width: 0; }
  .timeline-details {
    flex:        0 0 19rem;
    overflow-y:  auto;
    padding:     6px 10px;
    border-left: 1px solid #d6dbe3;
    background:  #fbfcfe;
    font-size:   0.9375rem;
  }
  .details-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; color: #0b2e5c; }
  .details-close, .details-release {
    border: 1px solid #9db7e3; background: white; color: #1a4fb3; border-radius: 5px; cursor: pointer;
    padding: 1px 8px; font-weight: 600;
  }
  .details-title { font-family: monospace; font-weight: 700; font-size: 1rem; }
  .details-cycle { color: #333; margin: 2px 0 6px; }
  /* HIT (green) and MISS / 2ary MISS (red): the label with a light background, then the message */
  .hm-hit { color: #1b5e20; }
  .hm-miss, .hm-secondary { color: #b71c1c; }
  .hm-label { font-weight: 600; padding: 0 3px; border-radius: 3px; }
  .hm-label.hm-hit { background: #c8e6c9; }
  .hm-label.hm-miss, .hm-label.hm-secondary { background: #ffcdd2; }
  .details-text  { margin: 4px 0 8px; line-height: 1.4; }
  .details-lines, .details-info { margin: 6px 0; font-family: monospace; font-size: 0.875rem; }
  .details-info { color: #444; border-bottom: 1px dashed #ccd; padding-bottom: 6px; }
  .details-now { font-weight: 600; }
  .details-state { min-height: 3.2em; }
  .details-text-cell { min-height: 8.4em; }
  .details-hint { color: #555; line-height: 1.4; }
  .details-lines .sw { width: 11px; height: 11px; margin-right: 5px; }
  .timeline-state { flex-basis: 22rem; }
  .timeline-state.large { flex-basis: 26rem; font-size: 1.1rem; }
  .state-head { margin-bottom: 1px; white-space: nowrap; }
  .state-head .state-of { margin-left: auto; }
  .state-instr { font-family: monospace; font-weight: bold; margin: 0 0 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .state-regs { display: grid; grid-template-columns: 1fr 1fr; column-gap: 10px; font-family: monospace; margin-bottom: 2px; }
  .state-reg { display: flex; gap: 1ch; padding: 0 4px; border-bottom: 1px solid #eee; white-space: nowrap; overflow: hidden; }
  .state-reg .state-name { min-width: var(--name); }
  .state-name { color: #555; }
  .state-reg.read { background: #e3f2fd; }
  .changed .state-value { color: #c62828; font-weight: bold; }
  /* (a value that changes flashes a moment: the eyes go to it) */
  .state-reg.changed, .state-cell.changed { animation: state-flash 1.2s ease-out; }
  @keyframes state-flash { 0%, 35% { background: #fff176; } 100% { background: transparent; } }
  .state-array { margin-top: 3px; }
  .state-array-name { font-family: monospace; font-weight: bold; }
  .state-of { font-weight: normal; color: #777; margin-left: 6px; font-family: sans-serif; font-size: 0.85em; }
  .state-cells { display: flex; flex-wrap: wrap; gap: 2px; margin-top: 2px; }
  .state-cell { display: flex; flex-direction: column; align-items: center; width: 9.5ch; overflow: hidden; font-size: 0.85em; border: 1px solid #cfd8dc; border-radius: 3px; padding: 1px 3px; font-family: monospace; }
  /* (the frame does not change the size of the cell: the others do not move) */
  .state-cell.used { border-color: #1565c0; box-shadow: inset 0 0 0 1px #1565c0; background: #e3f2fd; }
  .state-index { font-size: 0.75em; color: #777; }
  .state-keys { margin-top: 10px; }
  .details-strip {
    flex: 0 0 26px; border: none; border-left: 1px solid #d6dbe3; background: #e8eef6; color: #1a4fb3;
    font-weight: 700; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 8px; padding-top: 8px;
  }
  .details-strip span { writing-mode: vertical-rl; }
  .details-strip:hover { background: #d4dff0; }
  .sw { display: inline-block; width: 14px; height: 14px; margin-right: 6px; vertical-align: -2px; border: 2px solid; border-radius: 2px; }
  .sw-self     { background: rgba(255, 213, 79, 0.55); border-color: #c79100; }
  .sw-producer { background: rgba(21, 101, 192, 0.22); border-color: #1565c0; }
  .sw-port     { background: rgba(245, 124, 0, 0.25); border-color: #e65100; }
  .sw-blocker  { background: rgba(97, 97, 97, 0.25); border-color: #424242; }
  .sw-consumer { background: rgba(46, 125, 50, 0.22); border-color: #2e7d32; }
  .sw-memory   { background: rgba(123, 31, 162, 0.22); border-color: #7b1fa2; }
  .timeline-legend {
    display:     flex;
    flex-wrap:   wrap;
    gap:         2px 14px;
    padding:     2px 8px 4px;
    font-size:   0.875rem;
    color:       #333;
  }
  .timeline-legend b { font-family: monospace; font-size: 1rem; color: #000; }
  .timeline-legend .legend-wait { color: #666; margin-left: 6px; }
  .main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    box-sizing: border-box;
  }
  .header {
    min-width: 0;
    gap: 4px;
  }
  .section-title-and-info {
    flex: 1;
    min-width: 0;
    flex-wrap: nowrap;
  }
  .timeline-status > span { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .timeline-status > .status-text { scrollbar-width: none; text-overflow: clip; }   /* (◀ ▶ ⋯ say that it does not fit) */
  .timeline-status > .status-text.clickable { cursor: zoom-in; }
  .timeline-status > .status-scroll, .timeline-status > .status-more { flex: none; display: flex; gap: 2px; }
  .status-scroll button {
    font-size: 0.75rem; line-height: 1; padding: 2px 6px; border: 1px solid #c5cfdc; border-radius: 3px;
    background: #fff; color: #1a4fb3; cursor: pointer;
  }
  .status-scroll button:hover:not(:disabled) { background: #e3f2fd; }
  .status-scroll button:disabled { opacity: 0.35; cursor: default; }
  .status-more { color: #777; font-weight: bold; cursor: help; }
  .status-popup {
    position: fixed; z-index: 1000; padding: 8px 28px 8px 12px; font-size: 0.9375rem; line-height: 1.45;
    color: #1f2a3a; background: #fffdf3; border: 1px solid #d9c98a; border-radius: 4px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18); white-space: normal; overflow-wrap: anywhere;
  }
  .status-popup-part + .status-popup-part { margin-top: 3px; padding-top: 3px; border-top: 1px dotted #e2d7a8; }
  .status-popup-close {
    position: absolute; top: 2px; right: 4px; border: none; background: none; font-size: 1.1rem;
    line-height: 1; color: #666; cursor: pointer;
  }
  .status-popup-close:hover { color: #000; }
  .compact-legend .cl {
    display: inline-block; width: 14px; height: 10px; margin: 0 4px 0 12px; vertical-align: middle; border-radius: 2px;
  }
  .compact-legend .cl:first-child { margin-left: 0; }
  .compact-legend .cl-half { height: 5px; }
  .compact-legend .lk { margin: 0 3px 0 12px; font-weight: bold; }
  .compact-legend .dbl { margin-left: 12px; }
  .timeline-loading {
    position: absolute; top: 40%; left: 0; right: 0; text-align: center; z-index: 3;
    font-size: 1.1rem; color: #1a4fb3; pointer-events: none;
  }
  .view-switch {
    display:       inline-flex;
    border:        1px solid #7aa2e3;
    border-radius: 6px;
    overflow:      hidden;
    flex-shrink:   0;
    margin-right:  6px;
  }
  .view-switch button {
    border:      none;
    background:  white;
    color:       #1a4fb3;
    font-weight: 600;
    font-size:   0.875rem;
    padding:     2px 8px;
    cursor:      pointer;
  }
  .view-switch button.on { background: #1a4fb3; color: white; }
  .header-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .show-label {
    white-space: nowrap;
  }
  .execution-validation-error {
    padding: 8px 10px;
    color: #a12622;
    font-weight: 600;
  }
</style>
<style scoped>
  .output-block-wrapper {
    overflow:        hidden;
    width:           100%;
    height:          auto;
    min-height:      0;
    flex:            1;
    position:        relative;
    cursor:          default;
    scrollbar-width: none;  /* Firefox */
    user-select:     none;
  }
  .output-block-wrapper::-webkit-scrollbar {
    display: none;  /* Chrome / Safari */
  }
  .timeline-minimap {
    position:   absolute !important;
    top:        0 !important;
    width:      58px !important;       /* (its left side: next to the window, see drawMinimap) */
    border-left: 1px solid #d6dbe3;
    cursor:     pointer;
  }

  #canvas-container {
    position: relative;
    width:    100%;
    height:   100%;
  }
  #canvas-container canvas {
    position: absolute;
    top: 0;
    left: 0;
    width:    100%;
    height:   100%;
    aspect-ratio: auto;
  }
  /* the overlay (highlights) lets the clicks go to the timeline below it */
  #canvas-container canvas.timeline-overlay {
    pointer-events: none;
  }

  .tooltip {
    position:   fixed;
    padding:    4px 8px;
    z-index:    10;
    font-size:  1rem;
    display:    inline-block;
    width:      max-content;
    max-width:  560px;       /* avoids tooltips too wide */
    text-align: center;
    white-space: pre-line;   /* interpret character \n */
    background:     #f9f9f9;
    border:         1px solid #ccc;
    border-radius:  4px;
    pointer-events: none;
  }

  .timeline-controls {
    display:     flex;
    align-items: center;
    gap:         4px;
    margin-left: auto;
    min-width:   0;
    flex-shrink: 0;
  }
  .timeline-controls .iters-group {
    gap: 2px;
    margin-left: 0;
    white-space: nowrap;
  }
  .timeline-controls .blue-button {
    padding: 2px 4px;
  }
  .iters-group input[type="number"] { width: 4ch; }

  .modal-header {
    display:     flex;
    align-items: center;
    justify-content: space-between;
  }

  .close-btn {
    background: none;
    border:     none;
    color:    white;
    font-size:  1.5rem;
    line-height: 1;
    cursor:      pointer;
    padding:     0 8px;
    opacity:     0.8;
  }
  .close-btn:hover {
    opacity: 1;
  }
  .critical {
    color: red;
  }
  /* tooltip of an instruction: soft colours for its identifier, text, performance and memory access */
  .tt-lines { text-align: left; }
  .tt-id    { color: #6b7a99; }
  .tt-instr { color: #222; font-weight: 600; }
  .tt-perf  { color: #2f7d4a; }
  .tt-mem   { color: #9a6a00; }
  .tt-note  { color: #888; font-style: italic; }
</style>

# RVCAT lessons: reference

Tables for [SKILL.md](SKILL.md). The source of truth is the code: `src/lessons.js`,
`src/tutorialActions.js`, `src/tutorialValues.js`, `src/components/tutorialComponent.vue`, and
`docs/lessons.md` (every card field, explained). Texts marked *T* can be a string or
`{ "en", "es", "ca" }`; HTML is allowed in descriptions, question texts and feedback.

## 1. Lesson file (top level)

| Field | Meaning |
|---|---|
| `lesson` | id: letters, digits, `-` (≤ 40). Part of the completion code and of the stored progress. |
| `title`, `description` *T* | Shown in the Lessons menu and when the lesson starts. |
| `version` | Integer; increase it when a published lesson changes. |
| `programs`, `processors` | Names of RVCAT files, or embedded objects (with `name`). At least one each. |
| `tutorial` | Embedded object `{ id, name, flowVersion: 2, steps: [cards] }` (or the name of a stored tutorial). |
| `start` | `{ program, processor, N }` selected when the lesson starts (must be in the lists). |
| `hidden` | Parts hidden at the start (§4). |
| `locks` | §2. |
| `completion` | Optional: `{ secret, idLabel, idPattern }`: a code per student ID when every task is done. |
| `intro` | `true`: offered when RVCAT starts for the first time (only L0-intro). |

## 2. Locks

Lesson `locks` (what the student cannot change during the lesson):

| Lock | Values |
|---|---|
| `programEditor`, `tutorialEditor`, `upload`, `remove` | `true` / `false` (the published lessons set all to `true`) |
| `processor` | `"all"`, or a list of `dispatch`, `retire`, `rob`, `cache`, `bPenalty`, `ports`, `latencies` |
| `N` | `{ "fixed": 1000 }` or `{ "min": 100, "max": 5000 }` |
| `simulation` | `{ "sched": "optimal"|"greedy", "speculation": "stall"|"wrong-path" }` (fixed options) |

Card `lock` (only while the card is shown): `program`, `N`, `Rep`, `processorPanel` (the fold
button of the Processor panel), `cacheTotals` (the Σ button of the Cache panel).

Card `allow` (locks lifted while the card is shown): `processor` (all fields), `processor.rob`,
`processor.dispatch`, `processor.cache`, `processor.latencies`, `processor.ports`, `N`,
`programEditor`, `simulation.sched`, `simulation.speculation`.

## 3. Cards

Common fields:

| Field | Meaning |
|---|---|
| `id` | Unique, stable (stored progress refers to it). |
| `type` | `step`, `question`, `predict`, `goal`. |
| `title` *T*, `description` *T* | Header and body (HTML). |
| `next` | List of ids of the next cards (`[]`: the end). Two or more: buttons, with `nextLabels` *T* (one per id). |
| `actions` | Actions run when the card is shown (§5). |
| `showMe` | Actions of the ▶ Show me button. |
| `position` | `bottom`, `top`, `left`, `right`, `center`, `bottom-center` (+ `xShift`), `bottom-left`, `bottom-right`, `top-right`, `top-left`, `under-timeline` (under what the Timeline draws, without covering it, and as wide as each paragraph needs to be in one line), `inside-top`, `inside-bottom`, `inside-left`, `inside-right`, `inside-top-left`. A question with `right` / `left` is a side panel. |
| `anchor` | Selector used to place the card (e.g. `#right-panel`). |
| `selector` | Element highlighted while the card is shown. |
| `wWidth`, `wHeight` | Size in px with the normal print (`wWidth: "rightPanel"`: as wide as the right panel). RVCAT enlarges the print and the width if there is free space; `wHeight` prevents it. Then it makes the card up to 15&nbsp;% wider if that saves a line to some paragraph and adds none to the others (e.g. a paragraph of 3 lines whose last line has two words): measured in each language and size of the print, so the author does not adjust `wWidth` for it (src/cardFit.js, `fewerLines`). |
| `wMax` | The widest the card may be (px, with the normal print): the enlargement does not pass it (e.g. a card beside the dependence graph window). |
| `lock`, `allow` | §2. |
| `simulation` | Options fixed while the card is shown, e.g. `{ "speculation": "wrong-path" }`. |
| `validation` | Condition to go on: `{type: "simulation_done"}`, `{type: "button_clicked", selector}`, `{type: "results_stored", value: ["Base","V1"]}`, `{type: "program_selected", value}`, `{type: "architecture_selected", value}`, `{type: "chain_selected", value: "sum"}`, `{type: "graph_open"}`, `{type: "element_closed", selector}`, `{type: "input_value", selector, value}`, `{type: "input_value_min", selector, minValue}`. |
| `todoDescription` *T*, `doneDescription` *T* | Shown while the validation is not met / once it is met. |
| `style` | `"takeaway"`: a summary card to remember; `"big"`: large print, for cards with little text. `"guide"`: the card looks like one more stop of its `guide` (dark layer, `targets`, the choices as large buttons), so that the whole lesson has the same style; with `targets`, `mark`, `link`, `wide` in the card; without `demo`, `contents`, `explore`, `help` (example: `L0-tour`). |
| `focus` | `true`: the simulator is blurred and disabled while the card is shown. |
| `explore` | `true`, `"required"`, `"auto"`: an Explore button hides the card; `exploreHint` *T*, `exploreActions`, `exploreEndActions`. |
| `choices` | (The guide of a card with choices can simulate: the block of the simulation waits for its end.) `[{ label, title, actions, reply }]`: buttons; one must be chosen. With `reply` *T* (a one-click prediction) the choice is final, its reply is shown after its actions, large and centred under the buttons, and then the `doneDescription` of the card. Back in the card, the actions of the choice run again. |
| `contents` | `{ parts: [{ label, minutes, first, last }], end, endLabel }`: table of contents; each part's `last` card has `next: [the contents card]`. |
| Numbers of the cards | The UI numbers cards and questions in the order of the lesson (`src/cardNumbers.js`): the first card, each part of `contents` from its `first` card along the first successor, then `end`; an optional card (another button) takes the number of its card and a letter (3a, 3b). The order of `steps` in the file does not matter. |
| Glossary: **`public/glossary.json`**, common to all the lessons and to the help windows; `glossary` of the tutorial (next to `steps`) only adds terms of its own, or replaces common ones with the same key | `{ "terms": { "cpe": { "term": T, "forms": {...}, "def": T } } }`: terms with a definition. In any text of a lesson and in every help window, `<u data-term="cpe">computer performance engineering</u>` is underlined, and a click on it shows the definition next to it (a click elsewhere or Esc closes it). Inside a definition the other terms are underlined too: a click shows theirs in the same box (no way back). Every `data-term` needs its entry (lessonCheck, with the common glossary). `"forms": { "en": ["machine instruction", "machine instructions"], "es": [...], "ca": [...] }`: the forms of the term; the first form that appears in each text (a card, a stop, a question, an explanation, a help window) is underlined by itself (`glossaryLinks.js`: capitals such as IPC must match exactly; not in titles, buttons or answers to choose; not inside names of programs or code). A term that contains another goes before it in the file (simdreg before simd). Avoid forms that are also parts of compiler options (`-fno-unroll-loops`). A term without `forms` is underlined only where the text marks it. Example: `welcome` and `loop` of `L0A-ooo`. |
| `guide` | `{ stops: [{ text, targets: [selectors], mark, link, pick, click }] }`: before the card appears, leads the eyes of the student over the simulator, stop by stop, with all the rest dark. Also before a question. `pick: { question, options: selector, right: k, replies: [...] }`: the student clicks the right element; `click: true` (last stop): the student clicks the target itself. `point: true`: the cursor points at the first target and stays (a line of the C code marks its instructions). `press: ["selectProgram:V1"]` on `#programs-list`: the list opens and the cursor chooses V1. `press: ["runSimulation"]`: a large cursor presses the target, the actions run, and the guide goes on by itself (the next stop explains the results); `walk: [[2, 7, 13], [3, 13, 17]]`: a cursor goes cell by cell along the Timeline (the row 2, cycles 7 to 13; then the row 3) and the letters appear with it; the student goes on with Enter (also held down), Space or the button, and back with Shift+Enter (after something new appears, the button waits 1.2 s; `hold: 600` in the stop changes it, in ms); an element of the text with `data-from="12"` appears when the cursor gets to cycle 12 (with `data-new`, in red in that cycle only: a number added to a sum). `place: "bottom-right"`: the box goes to the bottom right corner of the window, not beside its targets (e.g. when the target is the whole timeline); `place: "bottom-left-of"`: at the bottom, just at the left of its targets (e.g. `#timeline-state`). The card prepares it with `timeline:reveal=6` (and `timeline:brace=off`), and `end` has `timeline:reveal=off` (example: `seq-sim` of `L0A-ooo`). A table in the text of a stop: `<table class="guide-table">` (with `wide: true`; example: `isa-what` of `L0A-ooo`). Each selector of `targets` is one zone: rows that are not together go in separate selectors. `seq: [[targets], [targets], ...]`: groups of targets marked one after the other by themselves (about 1 s each), after the `targets` of the stop, e.g. the E of some instructions in the order they execute; an element of the text with `data-seq="n"` appears with the group n; the button skips to the end (example: `in-order` of `L0A-ooo`). `wait: { ms: 3000, press: ["runSimulation"] }`: a question to think about, without an answer to give; an element of the text with `data-wait` and the button appear after `ms` (a key or a click shortens it), after the cursor presses the first target (`press`, optional). `wait: { answer: true }`: a question with an answer: no timer; the button Answer shows the `data-wait` text, and then Continue goes on (example: `loop` of `L0A-ooo`). `ask: true`: the stop ends with a question to think about, and its button is Next instead of Understood. `hide: [selectors]`: elements of the panels hidden while the stop is shown (with `wait`, until it ends), e.g. `#cycles-per-alg-op-output` (example: `loop` of `L0A-ooo`). `arrows: [[0, 2], [1, 2]]`: arrows from a target to another (indexes of `targets`), e.g. from the last E of a producer to the first E of its consumer (example: `by-hand-check`). `again` *T* of the guide: the text of the button that shows it again. `end: [actions]` of the guide: what leaves the simulator in the same state when the guide is not shown (coming back to the card). Selectors: `#program-source .ps-line:nth-child(5)` (line 5 of the C code), `tr[data-instr="0"]` (instruction 0), `#run-simulation-button`. In the last stop, `next: true` goes on to the next card. `actions: [...]` run when the stop is shown, e.g. `cacheTrace:step=0` and `cacheTrace:play=8` (an animation that starts by itself and can be skipped). In the Timeline (a canvas), a target is `{ timeline: { cell: [2, 0] } }` (one cell: row, cycle; with `point: true` the cursor points at it and the timeline explains it; `pin: true`: it also clicks it, and pins it; example: `explore-tl` of `L0A-ooo`), `{ timeline: { cells: [2, 2, 5] } }` (some cells of a row: row, from cycle, to cycle, e.g. its E), `{ timeline: { row: 1 } }`, `{ timeline: { rows: [2, 8] } }` (several rows together), `{ timeline: { cycle: 10 } }`, `{ timeline: { ports: true } }` (the rows of the ports) or `{ timeline: { critical: "E" } }`. Example: cards `base` and `inside` of `L0-tour`. |
| `doneGuide` | The same as `guide`, after the simulation or the choice of the card (in a question: once it is answered right, e.g. to show where the answer is seen; example: `q-who` of `L0B-bounds`): what to look at in the results (`#cycles-per-iteration-item`, `#iterations-item`, `#cycles-item`, `#IPC-item`). Its stops can change the panel (`actions`, e.g. to the Timeline); `end: [actions]` runs after its last stop, before the card (e.g. back to the results; example: `slow-loads` of `L0A-ooo`). `scaleIterations=2` of the timeline: the cells as large as with 2 iterations when more are shown (the rest, with the scroll). |
| `demo` | `{ label, steps: [{do: actions|click|highlight|select|wait|waitPlay, ...}], after, required, caption }`: an animation; `caption: "bottom"` puts its captions at the bottom of the window. In a card with `choices`, its button appears after the choice. |
| `selfCheck` | `{ prompt: T, ideas: [T, ...] }`, in a card of conclusions: the student writes their own conclusions first (optional) and compares them with 3 or 4 ideas, choosing the sentence that says each one; then the `description` is shown. |
| `chain` | `[1, 2, 4]`: instructions of a cyclic chain, marked in the Program panel. |
| `graphWindow` | `top-right` / `bottom-left`: place of the dependence graph window. |
| `sideWidth` | `"card"`: widen the side panel until the card fits. |
| `cacheStop` | `{ step, selector, title, text }`: a message when the Cache panel reaches access `step`. |
| `optional` | `true`: a question / predict / goal that is not a task of the lesson. |

**question**: `questionText` *T*, `answerMode`, `answers`, `help`.

- `single` / `multiple`: `answers: [{ "text" T, "isCorrect": bool, "explanation" T }]` (single: exactly one correct).
- `number`: `answers: []`, `numericValue` (number or `"{{liveValue}}"`), `tolerance`, `numericUnit` *T*, `numericCorrect` *T*, `numericWrong` *T*. `numericRange: [100, 105]`: every answer between them is right (without asking to try again), and `numericClose` *T* is the text when it is not the exact value ("Almost right: …"; example: `q-pipe` of `L0B-bounds`).
- `numbers`: `answers: []`, `numericFields: [{ label T, value, tolerance, unit T, correct T, wrong T, wrongHigh T }]` (`wrongHigh`, optional: the feedback instead of `wrong` when the answer is above the value, e.g. a hint about a mistake that only adds). With `predictOnly: true` the numbers are only saved (`savedText` *T*); `prefillFrom: "id"` starts the inputs with another question's answers. Texts can show `{{answer.ID.K}}` and `{{answerCheck.ID.K}}` (the K-th number answered in question ID).
- Any question: `solvedActions: [...]` run when it is answered right, e.g. `timeline:spans=...`: what the explanation of the answer speaks of appears on the timeline (example: `q-pace` of `L0A-ooo`).
- `help`: `{ "hint": T, "show": { "text": T, "actions": [...], "selector": "..." } }`: after a wrong answer, 💡 Hint, then 👁 Show me how, then ✔ See the solution.

**predict**: `predictValue` (a live value, usually `cyclesPerIter`), `predictUnit` *T*, `tolerance`,
`predictGood` *T*, `predictFar` *T*, `resultDescription` *T*. Done after the next simulation.

**goal**: `goal` (condition, shown to the student), `program` (the simulated program must be this
one), `allow`, `best` (a live value recorded at each success), `bestMode` (`min` / `max`).
Conditions: live value names, numbers, strings (`"V2"`), `+ - * /`, `< <= > >= == !=`, `&& || !`,
parentheses (`{{resource.P1+P3}}` for names with `+`).

## 4. Hideable parts (`hidden`, `reveal:`, `hide:`)

| Part | What |
|---|---|
| `processor` | Processor panel |
| `simResults` | results of the Simulation panel (cycles, IPC, mispredicted branches...), not the functional execution |
| `execution` | functional execution of the Simulation panel (registers, traces of the branches, arrays) |
| `compareVersions` | the question "Are the results the same as those of…" of the functional execution: hide it when the lesson does not compare versions of a program |
| `branchPrediction` | predictions of the branches: orange marks, 2-bit counter, sentence of the tooltip, mispredictions of the Simulation and Static Analysis panels |
| `processorRevert` | the button that discards the processor changes |
| `programColumns` | columns of type and latency of the Program panel |
| `programPorts` | column of execution ports of the Program panel |
| `programCritical` | % of the critical path and colours of the Program panel |
| `programRep` | the Rep field |
| `analysis` | Static Analysis panel |
| `analysisThroughput` | all of the Static Analysis panel but the latency bounds: summary line, throughput bounds, branches (to show only the chains) |
| `simulation` | Simulation panel (its button) |
| `simulationPanel` | contents of the Simulation panel (Run Simulation, results, stored results) |
| `usage` | diagram of resource usage of the Simulation panel |
| `cacheStats` | cache misses and MM transfers of the Simulation panel |
| `simOptions` | Scheduler and Mispredictions options |
| `storedResults` | stored results |
| `criticalPattern` | repeated critical-path pattern |
| `timeline` | Timeline panel |
| `timelineCritical` | critical path of the timeline |
| `timelineResources` | rows of the ports (and cache) of the timeline |
| `timelineCache` | rows of the cache of the timeline (MM, lines, buffers, SB) |
| `timelineCycles` | (no effect) |
| `cacheTrace` | Cache panel |

## 5. Actions (`"type:argument"`)

| Action | Effect |
|---|---|
| `switchTo:PANEL` | `simulationComponent`, `staticAnalysisComponent`, `timelineComponent`, `cacheTraceComponent`, `aboutComponent` |
| `selectProgram:NAME`, `selectProcessor:NAME` | select (must be in the lesson) |
| `setN:NUMBER`, `setRep:NUMBER` | N (algorithmic operations), Rep (repetitions of the loop) |
| `setOption:KEY=VALUE` | `sched=optimal|greedy`, `speculation=stall|wrong-path` |
| `setProcessor:FIELD=VALUE` | `dispatch`, `retire`, `ROBsize`, `bPenalty`, `nBlocks`, `blkSize`, `mPenalty`, `mIssueTime`, `nFillBuffers`, `nWriteBuffers`, `nStoreBuffers`, `rThru`, `prefetchDistance` |
| `setLatency:TYPE.OPER=N` | a latency (all sizes) |
| `revertProcessor` | discard the changes of the processor |
| `runSimulation` | simulate and wait for the results |
| `clearStoredResults` | empty the stored results |
| `autorun:on|off` | automatic simulation after each change of the student |
| `clickChain:VAR`, `openGraph`, `closeGraph`, `graphOption:KEY=on|off` | Static Analysis: select the chain of VAR; the dependence graph (`iters=1..7`, `nonCyclic`, `latencies`, `text`, `inputs`) |
| `timeline:KEY=VALUE` | `view=compact|critical|detailed|step` (`step`: step by step, in program order, with the panel Program state, `#timeline-state`: the registers and the memory in the cycle of the cursor; for an executable program; in a `walk`, add `#timeline-state` to the targets so that it is not dark; it lasts only its card: the next one shows the detailed view), `critical`, `ports`, `portRows` (unfolds the rows of the ports), `cache`, `cacheRows` (unfolds the cache lines) = `on|off`, `cycles=N`, `fill=on|off` (a short timeline is enlarged to fill the panel, and the user cannot change its size (the other cards start in Fit, and − / + change it); turn it off in the next card), `bare=on|off` (without the minimap and the panel of details, and no cell can be pinned nor shows anything under the pointer: a short timeline to look at, not to navigate; turn it off in the next card), `reveal=N` (only the letters up to cycle N) and `brace=7-35` (a brace under those cycles, with their number): both only last for their card, `iterations=N` (only the rows of the first N iterations and a row ⋮ under them, as large as the panel allows, with the cycles that fit in its width; only the cards that ask for it; example: `overlap` to `by-hand-check` of `L0A-ooo`), `pin=ROW,CYCLE` (pins that cell, as a click: the status line explains it; `pin=off` releases it), `spans=2-9/0,3-13/1,10-13/+` (under the rows, a line with an arrow at each end for each span of cycles, with its length: `/0` "Iteration 0: 8 cycles", `/+` "+4 cycles", without it "8 cycles"; dashed lines go up from its ends, and the overlap of two consecutive iterations is shaded; only for its card; usually in `solvedActions` of a question; example: `q-pace` of `L0A-ooo`), `marks=19:16-17,17:14-15` (those cells, `ROW:FROM-TO`, marked in red, e.g. the E of a path of dependences; only for its card; example: `solvedActions` of `q-back`), `rows=2-5,17` (those rows of instructions emphasised, with a band and a frame, e.g. the rows that a question speaks of; only for its card; example: `q-star` of `L0B-bounds`), `cols=5,8-9` (those cycles emphasised, the whole column from its number to the last row; only for its card; example: `q-port` of `L0B-bounds`), `width=FRACTION` (leaves a gap before the details: avoid it in lessons), `details=on|off` |
| `cacheTrace:KEY=VALUE` | `step=N|end`, `grid=on|off`, `hex=on|off`, `mode=global|trace`, `play=N|off` (N accesses per second) |
| `reveal:P1,P2`, `hide:P1,P2` | parts of §4 |
| `sidePanel:hide|show`, `processorPanel:fold|unfold` | layout |
| `programView:type|perf` | columns of the Program panel (operation types / latencies and ports) |
| `sourceCode:open|close` | the C source above the instructions |
| `click:SELECTOR`, `waitFor:SELECTOR`, `wait:MS` | generic |
| `restoreState` | program, processor, N and options of before the tutorial |

## 6. Live values (`{{name}}`, `{{name|d}}` = d decimals)

| Name | Value |
|---|---|
| `program`, `processor`, `N`, `iterations`, `stride` | current program, processor, N, loop iterations (N/S), S |
| `dispatch`, `retire`, `rob`, `bPenalty`, `latency.TYPE.OPER` | processor |
| `instr.K` | text of instruction K |
| `latencyBound`, `throughputBound`, `minTime`, `boundType` | static analysis (cycles/iter) |
| `chain.VAR`, `resource.NAME` | bound of the chain of VAR; of `Dispatch`, `Retire`, `P0`, `P1+P3`... |
| `cycles`, `instructions`, `simIterations`, `cyclesPerIter`, `cyclesPerAlgOp`, `instrPerAlgOp`, `ipc` | last simulation |
| `dispatchUsage`, `retireUsage`, `port.P0` | usage % |
| `critical.K` | % of the critical path of instruction K |
| `patternFrom`, `patternTo`, `patternCycles`, `mispredPerIter` | critical pattern, branches |
| `answer.ID.K`, `answerCheck.ID.K` | the K-th number answered in question ID (with its check) |
| `choice.ID` | the label of the choice made in the card ID (a one-click prediction) |

## 7. Selectors of the interface

| Zone | Selectors |
|---|---|
| Simulation results | `#cycles-per-alg-op-item`, `#cycles-per-iteration-item`, `#IPC-item`, `#mispredicted-branches-item`, `[data-branch="4"]` (trace of the branch of instruction 4), `[data-branch="4"] [data-k="0"]` (its first execution) |
| Layout | `#right-panel`, `#process-panel`, `#side-panel-toggle`, `#lesson-bar` |
| Tabs | `#simulation-button`, `#analysis-button`, `#timeline-button`, `#cache-trace-button`, `#program-button` |
| Program panel | `.program-container`, `#programs-list`, `#program-iterations` (N), `#program-rep`, `#show-instr-operands`, `#program-source` (C code), `[data-instr="K"]` (row of instruction K), `#critical-header` |
| Processor panel | `#process-panel .processor-container`, `#pd-dispatch`, `#pd-rob`, `#pd-retire`, `#pd-port-K`, `#pd-memory`, `#revert-processor-button` |
| Simulation | `#run-simulation-button`, `#simulation-results-info`, `#cycles-per-iteration-output`, `#cycles-per-alg-op-output`, `#IPC-output`, `#cycles-output`, `#instructions-output`, `#PrimaryMiss-output`, `#SecondaryMiss-output`, `#MM-output`, `#sw-prefetch-output`, `#store-results-button`, `#simulation-options` |
| Static Analysis | `#latency-bounds` (`[data-chain="VAR"]`), `#throughput-bounds`, `#performance-bound`, `#best-limit`, `#open-dependence-graph` |
| Timeline | `#canvas-container`, `#timeline-status`, `#timeline-view-compact`, `#timeline-critical-only`, `#timeline-prefetch` |
| Cache | `#ct-map`, `#ct-cache`, `#ct-table`, `#ct-controls`, `#ct-step`, `#ct-next`, `#ct-play`, `#ct-message`, `#ct-sofar`, `#ct-sofar-mm`, `#ct-total-accesses`, `#ct-total-hits`, `#ct-total-cold`, `#ct-total-capacity`, `#ct-miss-rate`, `#ct-total-writebacks` |

## 8. Program and processor files

Program (`public/program/NAME.json`). This is a summary: to write one, follow [programs.md](programs.md).

```json
{ "name": "Mine", "description": "C source of the function", "N": 1000,
  "declarations": [{ "name": "V", "role": "array", "type": "FLOAT", "size": "single" }, ...],
  "instruction_list": [
    { "text": "tmp = V[i]", "cLine": 5, "type": "MEM", "oper": "LOAD", "size": "word",
      "destin": "tmp", "source1": "i", "source2": "V", "source3": "", "constant": "", "stride": 1, "lanes": 1 },
    { "text": "sum = sum + tmp", "type": "FLOAT", "oper": "ADD", "size": "single",
      "destin": "sum", "source1": "sum", "source2": "tmp", "source3": "", "constant": "" },
    ...,
    { "text": "if c go back", "type": "BRANCH", "oper": "", "size": "", "destin": "", "source1": "c",
      "source2": "", "source3": "", "constant": "", "stride": 1 } ] }
```

- Types and operations: `INT` (ARITH, LOGIC, SHIFT, CVT), `FLOAT` (ADD, MUL, FMA, DIV, SQRT, CVT, CMP),
  `MEM` (LOAD, STORE, PREFETCH), `VINT` / `VFLOAT` / `VMEM` (vector, with `lanes`), `BRANCH` (the last
  instruction, exactly one; its `stride` is S). Sizes: `byte`, `word`, `long` (INT, MEM),
  `single`, `double` (FLOAT).
- Memory: `source2` is the array; `stride` (elements per iteration, × lanes; 0: fixed address; < 0:
  backward), `constant` (offset in elements). `access: "search"` (+ `ahead`, `path`) for the binary
  search. Optional: `rep`, `repStrides`, `epilogue`, `mapWidth`, `vlen`, `sourceNote`.
- Latencies and ports are not in the program: they come from the processor.

Processor (`public/processor/NAME.json`):

```json
{ "name": "My-CPU", "dispatch": 4, "retire": 5, "ROBsize": 64, "bPenalty": 8,
  "nBlocks": 0, "blkSize": 64, "mPenalty": 12, "mIssueTime": 1, "nFillBuffers": 8, "nWriteBuffers": 2,
  "nStoreBuffers": 16, "rThru": 2, "prefetchDistance": 0,
  "latencies": { "INT": 1, "FLOAT.ADD": 2, "MEM.LOAD": 4, "FLOAT.DIV.double": 14, ... },
  "ports": { "0": ["MEM.LOAD", "VMEM.LOAD"], "1": ["INT.ARITH", "FLOAT.ADD", ...], ... } }
```

`nBlocks: 0` = no cache (every access hits). A latency key can be `TYPE`, `TYPE.OPER` or
`TYPE.OPER.size` (the most specific wins). An instruction whose operation type no port executes
cannot be simulated.

## 9. `scripts/rvcat-sim.py` output (JSON)

```text
static:  latencyBound, throughputBound, minTime, boundType, chains {VAR: c/iter}, resources {NAME: c/iter}
results: cycles, instructions, iterations, cyclesPerIter, cyclesPerAlgOp, ipc, ports {P: %},
         critical {"K text": %}, pattern, cache {reads, read_misses, read_primary_misses, ...},
         branch, sw_prefetch {executed, issued, useful, late, cancelled, unused}, prefetch
timeline (with --timeline ROWS): "[iteration,instruction] text   DEEEmmmmWR" (the letters of the web)
```

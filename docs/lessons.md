# RVCAT lessons

A **lesson** is a JSON file that the teacher gives to the students. It defines:

- the programs and processors that can be used (the others are hidden during the lesson);
- one tutorial, whose cards include the **tasks** of the lesson (questions, predictions and goals);
- **locks**: what the student cannot change (editors, processor parameters, N, simulation options);
- optionally, a **completion code** for each student identifier.

The student loads it with **📘 Lessons → Load lesson file…**, starts it, writes the identifier
assigned by the teacher (if the lesson has a completion code) and follows its tutorial. A bar under
the header shows the progress (`Tasks k / n`) and, when every task is done, the completion code.
**Exit lesson** (with confirmation) returns the simulator to its state before the lesson; the
completed tasks are kept, so starting the lesson again with the same identifier continues it.

**Writing lessons with an AI.** The skill [`.claude/skills/rvcat-lessons`](../.claude/skills/rvcat-lessons/SKILL.md)
(`SKILL.md`, `reference.md`, `programs.md`, and the complete `example-lesson.json` and
`example-program.json`) explains RVCAT, the formats and the workflow to an AI (Claude Code uses it by
itself in this repository; give the five files to any other AI). `scripts/rvcat-sim.py` gives the
numbers of a simulation without the browser, and
`LESSON=file.json npx vitest run --reporter=default src/lessonFiles.test.js` checks the cards of a lesson.

**Writing programs with an AI.** Give [`programs.md`](../.claude/skills/rvcat-lessons/programs.md) and
`example-program.json` to the AI (they are enough), with the C code or a description of the loop. Load
the file that it writes with the option to load a file of the list of programs. In the repository,
`PROGRAM=file.json npx vitest run --reporter=default src/programFiles.test.js` checks it.

Lessons:

- [lessons/L1-example.json](lessons/L1-example.json): a short example of every kind of task.
- [lessons/L2-simd.json](lessons/L2-simd.json): **SIMD vectorization**. What SIMD is and what it gains (f0 / f0-SIMD),
  the conditions for an efficient vectorization (stride: f2; data sizes: f3; dependences: f4), and an exercise to
  vectorize Base by hand (a reduction with a vector accumulator), with an optional goal of two accumulators.
  Processor B4, N = 1000. Secret: `SIMD-L2-K4R8`.

## File format

```json
{
  "lesson": "L1-example",
  "title": "Example: bounds, ROB and your own loop",
  "description": "Shown when the lesson is started",
  "version": 1,
  "programs":   ["Base", "V1", { "name": "Mine", "instruction_list": [ ... ] }],
  "processors": ["B4"],
  "tutorial":   { "id": "L1-tutorial", "name": "...", "flowVersion": 2, "steps": [ ... ] },
  "start":      { "program": "Base", "processor": "B4", "N": 1000 },
  "locks":      { ... },
  "completion": { "secret": "RVCAT-L1-7Q2X", "idLabel": "NIU", "idPattern": "^[0-9]{7}$" }
}
```

| Field | Meaning |
|---|---|
| `lesson` | Identifier: letters, digits and `-`. It is part of the completion code. |
| `programs`, `processors` | Each element is the **name** of a program/processor of RVCAT, or a complete **embedded** object (the same JSON as a program or processor file, with its `name`). |
| `tutorial` | Name of a tutorial of RVCAT, or an embedded tutorial (with `id`). |
| `start` | Program, processor and N selected when the lesson starts. |
| `locks` | See below. |
| `completion` | Optional. `secret`: letters, digits and `-`. `idLabel`: name of the identifier (NIU, DNI...). `idPattern`: regular expression that the identifier must match. |

**Names or embedded objects.** While the lesson is being prepared, names are comfortable (the
programs are edited with the program editor). To distribute it, the **⬇** button of the lesson in
the Lessons menu downloads a **self-contained copy**: every name is replaced by the stored object,
so the lesson does not change if the programs of RVCAT change later. Embedded resources replace
the ones with the same name only during the lesson. The name of a program, processor or tutorial of
RVCAT always means the version of RVCAT, not a copy changed in the browser: save a changed one with
another name to use it in a lesson. An embedded program or processor writes **all its fields**, also the
empty ones (the list is `src/resourceFields.js`; the checker of lessons warns about the missing ones).

## State at the start of a lesson

A lesson inherits nothing from what the user was doing. Everything below has a fixed value at the
start, the cards change it, and the state of before comes back when the lesson ends.

| State | At the start of the lesson |
|---|---|
| Program: `name`, `description`, `sourceNote`, `compile`, `N`, `vlen`, `rep`, `repIndependent`, `repStrides`, `mapWidth`, `declarations`, `data`, `instruction_list`, `epilogue` | `start.program` (or the first one); a field that the file does not have is empty |
| Processor: `dispatch`, `retire`, `ROBsize`, `bPenalty`, `nBlocks`, `blkSize`, `mPenalty`, `mIssueTime`, `nFillBuffers`, `nStoreBuffers`, `nWriteBuffers`, `rThru`, `prefetchDistance`, `latencies`, `ports` | `start.processor` (or the first one), without the unsaved changes of the user |
| N, Rep | `start.N`, or the N of the program, or 100; Rep of the program |
| Scheduler, mispredictions | `locks.simulation`, or optimal and stall |
| Last simulation, stored results, reference, automatic simulation, all the columns | none, off |
| Timeline: view, critical path only, PREFETCH, instructions shown, zoom, rows unfolded, details | detailed, with the default options |
| Cache: addresses in hexadecimal, grid, speed, sizes of the parts | default |
| Static analysis: selected chain, window of the graph (open, place, size) and its options | none, closed, default |
| Final state of an executable program | default |
| Panels: the right panel, side panel (shown, width), processor folded, columns of the program, source code | Simulation; shown, 33 %; unfolded; type; folded |
| Parts hidden, locks, highlights, requests of cards | `hidden` and `locks` of the lesson; none |

**Kept**, because they are choices of the reader: language, size of the text and author mode. The drafts
of the editors are not touched either. The list is in `src/lessonReset.js`, and a test fails when an
option stored by the simulator is in neither of its two lists.

## Locks

```json
"locks": {
  "programEditor": false,
  "tutorialEditor": true,
  "upload": true,
  "remove": true,
  "processor": "all",
  "N": { "fixed": 1000 },
  "simulation": { "sched": "optimal", "speculation": "stall" }
}
```

| Lock | Default | Effect when `true` |
|---|---|---|
| `programEditor` | false | Hides *Edit Program* and 📝. |
| `tutorialEditor` | true | Hides *Edit Tutorial* and ✎. |
| `upload` | true | Hides *Add new* in the lists of programs and processors, and *ADD NEW TUTORIAL*. |
| `remove` | true | Hides the 🧹 buttons. |
| `processor` | `[]` | `"all"`, or a list of `dispatch`, `retire`, `rob`, `cache`, `bPenalty`, `ports`, `latencies`: those cells of the Processor panel cannot be changed. |
| `N` | none | `{ "fixed": 1000 }` or `{ "min": 100, "max": 5000 }`. |
| `simulation` | `{}` | Fixed simulation options: `sched` (optimal, greedy), `speculation` (stall, wrong-path). |

Programs saved in the program editor during the lesson are added to its list (they cannot replace
a program of the lesson).

## Tasks: cards of the tutorial

Every card of type `question`, `predict` or `goal` is a task, unless it has `"optional": true`.
The cards can use everything of the tutorials: `actions` (run when the card is shown), `showMe`
(run by its ▶ Show me button), live values `{{name}}` in the texts, validations.

**Question** (single, multiple or numeric answer): done when answered correctly.

```json
{ "id": "bound", "type": "question", "title": "...", "questionText": "What is the latency bound?",
  "answerMode": "number", "answers": [], "numericValue": "{{latencyBound}}", "tolerance": 0.01,
  "numericUnit": "cycles/iter", "numericCorrect": "...", "numericWrong": "...", "next": ["..."] }
```

Several numbers in one question: `"answerMode": "numbers"` with `numericFields`, one input each, checked
one by one (each field has its own `correct` / `wrong` text, and optionally `wrongHigh`, shown instead of `wrong` when the answer is above the value). With `"predictOnly": true` the numbers are
only saved, as a prediction, and the program cannot be simulated before (no answer is right or wrong): `savedText` is shown, and a **Change** button lets
the student correct them later. With `"prefillFrom": "ID"` the inputs of a question start with the numbers answered in the question ID
(e.g. a prediction checked in the next card); the student can change them before submitting. The texts of any card can show the K-th number answered in a question with
`{{answer.ID.K}}`, and with `{{answerCheck.ID.K}}` the number and the label of its field, e.g. "2 (Base)", in bold,
green when it is right and red when it is wrong (e.g. the predictions, next to the right answers).
`{{choice.ID}}` is the label of the choice made in the card ID (a one-click prediction).

```json
{ "id": "q-fast", "type": "question", "title": "...", "questionText": "...", "answerMode": "numbers", "answers": [],
  "numericFields": [{ "label": "Base", "value": 2, "tolerance": 0.3, "unit": "cycles/iter", "correct": "...", "wrong": "..." },
                    { "label": "V1",   "value": 2, "tolerance": 0.3, "unit": "cycles/iter" }],
  "predictOnly": true, "savedText": "Prediction saved...", "next": ["..."] }
```

**Predict**: the student writes a number before simulating; the next simulation gives the real value.
Done after that simulation (any prediction). With `tolerance`, the card says whether the prediction was good.

```json
{ "id": "p1", "type": "predict", "title": "...", "selector": "#run-simulation-button", "position": "bottom",
  "description": "Predict the cycles per iteration, save it, and simulate.",
  "predictValue": "cyclesPerIter", "predictUnit": "cycles/iter", "tolerance": 0.3,
  "showMe": ["runSimulation"], "next": ["..."] }
```

**Goal**: a condition on the results, checked after every simulation while the card is shown.
Done when it is true once; with `best`, the best value obtained is recorded (`bestMode`: `min` or `max`).
`allow` lifts locks while the card is shown: `processor.rob`, `processor` (all its fields), `N`,
`programEditor`, `simulation.sched`... `program` requires that the simulated program is that one.
Any other card (a step or a question) can also have `allow`, e.g. a question that lets the student
change a latency to check the answer.

```json
{ "id": "g1", "type": "goal", "title": "...", "selector": "#process-panel .processor-container", "position": "right",
  "description": "Find the smallest ROB that keeps V1 below 2.1 cycles/iter.",
  "goal": "cyclesPerIter < 2.1", "program": "V1", "allow": ["processor.rob"], "best": "rob", "bestMode": "min",
  "next": ["..."] }
```

Conditions use the names of the live values (`cyclesPerIter`, `cyclesPerAlgOp`, `cycles`, `ipc`,
`port.P1`, `rob`, `dispatch`, `latency.FLOAT.ADD`, `program`, `latencyBound`...; the complete list is
in the help of the tutorial editor), numbers, strings (`"V2"`), `+ - * /`, `< <= > >= == !=`, `&& || !`
and parentheses. A name with `+` is written as `{{resource.P1+P3}}`.

The tutorial editor does not edit `predict` and `goal` cards: lessons are written in JSON.

## Completion code

When every task is done, the bar shows a code such as `77255-46554`. It depends only on the lesson
identifier, the student identifier and the secret:

```
t  = UPPER(lesson) | UPPER(student ID) | UPPER(secret)
h1 = MOD( Σ CODE(t_i) · MOD(131·i² + 71·i + 17, 997), 99991 )      (i = 1 ... length of t)
h2 = MOD( Σ CODE(t_i) · MOD(37·i² + 113·i + 29, 991), 99989 )
code = h1 (5 digits) - h2 (5 digits)
```

The spreadsheet [lessons/lesson-codes.xlsx](lessons/lesson-codes.xlsx) checks the codes delivered
by the students: write the lesson id and the secret, and the list of identifiers and codes
(Excel, LibreOffice Calc or Google Sheets).

**Security.** The code proves that the lesson was completed with that identifier, and a code copied
from a classmate does not fit another identifier. But the secret is inside the lesson file: a student
who reads it can compute a valid code without doing the lesson. Use it for low-stakes activities.

## Other fields of the cards

- `anchor`: selector used only to place the card (e.g. `#right-panel`); the card goes to an empty zone near it.
- `position`: `bottom`, `top`, `left`, `right`, or `inside-bottom`, `inside-top`, `inside-left`, `inside-right`, `inside-top-left` (within the anchor; `inside-top-left` near its top-left corner).
- `graphWindow`: `top-right` opens the dependence graph window at the top right while the card is shown (so that the card does not cover it).
  In a question, `"position": "right"` shows it as a panel at the right that does not cover the simulator.
- `wWidth`, `wHeight`: size of the card with the normal print (it grows with its content instead of showing scroll bars).
- Print, width and place are fitted to the free space (`src/cardFit.js`). The card takes the largest of four prints (very large, only for a card with little text; large; medium; normal) that is not too tall and covers no more of the simulator than the normal one. It is as wide as its sentences need to take one line, or else two, and its buttons one; the limit is the free width of the browser window, and 900 px with the normal print (more with a larger print, or with A+). So `wWidth` is only a starting point. All that the card may show later counts: the second part of the card, the reply of each choice, the explanation of each answer, right or wrong, the hint and "Show me how". The print chosen fits in the window in all these cases, and the card appears, if possible, where it can grow without moving. It is fitted again when the window or the size of the text changes. It appears near the card before, unless it covers something there. A card with `wHeight`, or resized by the student, keeps the normal print. A question with `"position": "right"` follows the same rules; with `left` or `bottom-right` it stays at that side, and only its print changes.
- `wTop`: a question with `"position": "right"` starts that many pixels lower (e.g. to leave the button Run Simulation free); with any value (e.g. 1) it stays at the top right, instead of looking for the place that covers the least.
- `doneDescription`: second part of the text, shown when the validation of the card is met.
- validation `{ "type": "results_stored", "value": ["P1", "P2"] }`: met when the stored results include a result of each program of the list.
- `graphWindow`: `"bottom-left"` also places the dependence graph window at the bottom left, narrow enough to leave free a question panel at the right.
- action `setRep:NUMBER`: Rep in the Program panel: the repetitions of the whole loop, read as calls of the function or as the iterations of an outer loop (the texts of a lesson use the one that suits its program).
- action `graphOption:KEY=VALUE`: an option of the dependence graph (`iters=1..7`, `nonCyclic`, `latencies`, `text`, `inputs` = `on|off`), applied when the Static Analysis panel is shown; then the student can change it.
- hidden part `simulationPanel`: the contents of the Simulation panel (to show only the Program panel in the first cards).
- hidden part `processorRevert`: the button that discards the changes made to the processor (the action `revertProcessor` still works).
- panel `cacheTraceComponent` (tab **Cache**, hidden part `cacheTrace`): the accesses of the program to the cache in a sequential execution, without time (only LOADs, STOREs and software PREFETCHes; the hardware prefetcher ignored), step by step: memory map, lines of the cache (LRU), table of accesses, optional grid and totals (`#ct-total-accesses`, `#ct-total-hits`, `#ct-total-cold`, `#ct-total-capacity`, `#ct-miss-rate`, `#ct-total-writebacks`, `#ct-instr-K` for instruction K).
- action `cacheTrace:step=N|end`, `cacheTrace:grid=on|off`, `cacheTrace:hex=on|off`, `cacheTrace:mode=global|trace`, `cacheTrace:play=N|off` (plays the accesses, N per second): the step shown by the Cache panel (the cache after N accesses), its grid and the addresses in hexadecimal. Above the table of the cache, the counters of the accesses done so far (hits, cold, capacity) and, when the program has STOREs, the updates of main memory (`#ct-sofar-mm`, modified blocks evicted). The panel is opened if needed.
- program field `mapWidth`: `{ "A": 8 }`, elements per row of an array in the memory map of the Cache panel (a matrix: its row length). Without it: the elements that the array advances in each call (`repStrides`), or 8 blocks.
- `todoDescription`: text shown only while the validation of the card is not met (e.g. "click ▸ C to continue"); a card already solved does not show it when the student comes back.
- `lock`: `["program", "N", "Rep", "processorPanel"]`, what the student cannot change while the card is shown (the actions of the cards still can); `processorPanel`: the button that folds or unfolds the Processor panel is not shown.
- `help` of a question: `{ "hint": {...}, "show": { "text": {...}, "actions": [...], "selector": "#cycles-per-iteration-output" } }`. After a wrong answer the question shows 💡 Hint; after the hint, 👁 Show me how (its text, its actions, and the elements of `selector` blink) and ✔ See the solution (the right answer is written and submitted). Each use is kept with the state of the question and, in a lesson, in its task (`lesson.done[id].help`: hint, show, solution); the progress of the bar shows a summary in its tooltip.
- `choices` of a card: `[{ "label": {...}, "title": {...}, "actions": ["autorun:on"] }, ...]`, buttons that run their actions; the card cannot be left until one is chosen. A choice with `"reply": {...}` makes it a one-click prediction: the choice is final, and after its actions (e.g. `runSimulation`) its reply is shown, then the `doneDescription` of the card (with live values: the result). A reply that starts with `✓` is shown in green, and one that starts with `✗` in red, large and centred under the buttons. When the student comes back to the card (or sees its explanation again), the actions of the choice run again, so that its results are there.
- action `autorun:on|off`: the automatic simulation. It follows only the changes made by the student: not those of the actions of the cards, nor while the card blocks the simulation (before a prediction).
- action `clearStoredResults`: removes the results of the last simulation and empties the table of stored results of the Simulation panel (e.g. to start a new part of a lesson).
- `wWidth`: `"rightPanel"` makes a question as wide as the right panel (a long question without a scroll bar). A question with `prefillFrom` does not show the hint "Write the numbers" (they are already written).
- action `processorPanel:fold|unfold`: the Processor panel folded to one line with a summary (more room for the program), or with its diagram. A lesson starts with it unfolded.
- `simulation`: options of the simulation fixed while the card is shown, e.g. `{ "speculation": "wrong-path" }` (over `locks.simulation`).
- `style`: `"takeaway"`, a card with a message to remember: wider border, larger text, a badge and a dark background. `"big"`: a card in large print, for cards with very little text (a first look at the simulator). `"guide"`: the card has the look of the stops of its `guide` (below): all is dark but its `targets` (by default, the ones of the last stop of its guide), with the same box, its `choices` as large buttons and Previous / Continue. It is one more stop after its guide, so that a lesson can use the same style from start to end (L0-tour). Other fields of the card: `targets`, `mark`, `link`, `wide`, as in a stop. Not shown in this style: `demo`, `contents`, `explore`, `cacheStop`, `todoDescription`, `image`, `help`; only for cards of type `step`.
- `position`: also `"center"` (the middle of the window) and `"bottom-center"` (the bottom of the window; `xShift`, a fraction of the width of the window, moves it to the right), `"bottom-left"` and `"bottom-right"` (the bottom of the window, at the left or right side of the simulator), `"top-right"` (in the Timeline, over the empty cells of the first instructions), `"top-left"` (the top left of the simulator). `wMax`: the widest the card may be (px, with the normal text), e.g. so that it does not cover a window beside it; the fit of the print does not pass it.
- `focus`: `true`: while the card is shown, the panels of the simulator are blurred and cannot be used (neither with the mouse nor with the keys); only the header (language, text size) and the bar of the lesson stay usable. For a card that must be read before anything else.
- `lock` of a card: also `cacheTotals` (the button Σ of the Cache panel, the totals of the whole program, is disabled).
- `contents`: `{ "parts": [{ "label": {...}, "minutes": "15–25", "first": "card id", "last": "card id" }, ...], "end": "card id", "endLabel": {...} }`: the card shows the contents of the lesson, its parts in order, and only the first part not done can be started (it goes to its `first` card). A part is done when the student goes on from its `last` card, whose `next` is this card (with `nextLabels`, e.g. "Back to the contents"). When all of them are done, a button (`endLabel`) goes to the card `end`, e.g. the summary. The card has no Next button. A part done can be started again, to review it. The bar of the lesson shows the part of the card shown (Part 2 of 3) and a button **☰ Contents** that shows this card without going on from the card shown; the contents then have a button back to it.
- `guide`: `{ "stops": [...] }`: shows the student what to look at, in order, before the card appears. All is dark but the elements of the stop, with a message (`text`) next to them, and the student goes on at their own pace. It starts by itself the first time; the card cannot be left before its end, and then it has a button to see the guide again. It is not shown in the replay of a record. Cards of type `question` can have a `guide` too: it presents the information, and then the question appears. Fields of a stop:
  - `targets`: a list of selectors, with a light zone for each one, around all its elements. Useful ones: `#program-source .ps-line:nth-child(5)` (line 5 of the C code), `tr[data-instr="0"]` (instruction 0), `#run-simulation-button`.
  - `mark`: selectors with a dashed frame inside the light zones; `"link": true`: an arrow from the first zone to the second one.
  - `pick`: `{ "question": {...}, "options": "selector", "right": 2, "replies": [{...}, ...] }`: the student goes on after clicking the right element of `options` (counted from 0); every element has its reply.
  - `"click": true` (only the last stop): the student clicks the target itself, e.g. the Run Simulation button.
  - `"press": [actions]`: the student has nothing to do: a large cursor goes to the target and presses it, the actions run then, and the guide goes on by itself to the next stop, e.g. `{ "targets": ["#run-simulation-button"], "press": ["runSimulation"], "text": ... }` and then a stop that explains the results. **Skip** does not wait for the cursor. With the target `#programs-list` and the action `selectProgram:X`, the list opens and the cursor chooses X.
  - `"point": true`: a large cursor points at the first target, as the mouse would: e.g. on a line of the C code, that marks its instructions.
  - `"next": true` (only the last stop): its button is **Continue ▶** and goes on to the next card, without showing this one.
  - Targets drawn on the canvas of the Timeline (`src/guideTargets.js`), instead of a selector: `{ "timeline": { "row": 1 } }` (an instruction), `{ "timeline": { "cycle": 10 } }` (a column), `{ "timeline": { "critical": "E" } }` (the E of the critical path, one zone for each row).
  - `actions`: actions run when the stop is shown, e.g. `["cacheTrace:step=0", "cacheTrace:play=8"]` (the accesses play by themselves, with the rest dark; the button is **Skip** until they end) or `["cacheTrace:mode=global"]`. The first stop should set the state that it needs: the student can see the guide again later.
  - `"wide": true`: a wider and lower message, e.g. under light zones that go from side to side of the window.
  - The message is placed beside its light zones, without covering them. When they are all over the window, it goes to the corner where it covers the least (first the top right).
  - Without `pick` or `click`, the stop has the button **Understood**. In the texts, `<div class="asm"><code>tmp = V[i]</code> ⟷ <code>movss …</code></div>` shows an instruction in both forms.
- `end` of a guide: `"guide": { "stops": [...], "end": [actions] }`: actions that leave the simulator as the guide does (e.g. `["runSimulation"]`). They run when the guide is not shown: coming back to the card, or in the replay of a record.
- A trace in the text of a card: `<span class="branch-trace"><b>T</b><i>N</i></span>`, boxes with the colours of the traces of the Simulation panel (T: taken, N: not taken).
- `doneGuide`: `{ "stops": [...] }`: the same, once the validation of the card is met and its choice made: e.g. what to look at in the results of the simulation (`#cycles-per-alg-op-item`, `#operations-item`, `#cycles-item`, `#IPC-item`, `#instructions-item`). The reply to the choice is shown at the start of its first stop. In a question, it starts once the question is answered right ("✓ Correct!" at the start of its first stop), e.g. to show where the answer is seen in the simulator (example: `q-who` of `L0B-bounds`); the question then has the button to see it again (`again`).
- `demo`: `{ "label": {...}, "steps": [...], "after": [actions] }`: a button of the card (🎬 label) plays an animation on the simulator: the card hides, a large cursor moves and acts, with a caption (`say`) near it; the student only watches (**Stop the animation**, or Escape, ends it); at the end, the actions `after` run and the card comes back. Steps: `{ "do": "actions", "actions": [...] }`, `{ "do": "click", "target": "#id" }`, `{ "do": "highlight", "target": "#id", "ms": 1500 }`, `{ "do": "select", "target": "#ct-speed", "value": "16", "cursor": false }`, `{ "do": "wait", "ms": 1000 }`, `{ "do": "waitPlay" }` (until the Cache panel stops playing); each one with `say` and `ms` (a pause after it). With `"required": true`, the card cannot be left until the animation has been watched to its end (a `select` on a field also sends it an input event). With `"caption": "bottom"`, the captions are shown at the bottom of the window, not next to the cursor (they do not cover the top of the panels). In a card with `choices`, the button of the demo appears after the choice.
- `selfCheck`: `{ "prompt": {...}, "ideas": [{...}, ...] }`: for a card of conclusions (type `step`, not with style `guide`): the student writes their own conclusions before reading the ones of the card (`description`). The text is closed, and the student compares it with each idea: it is there, in part, or not; for the first two, the student chooses the sentence of their text that says it. Then the card shows its description, with their text folded. Writing is optional (**I prefer not to write them**). It gives no marks and is not a task; RVCAT does not judge the text. With the record on, the text, the marks and the sentences are kept in it (event `conclusions`), and the analysis of the records has a tab **Conclusions**. Use 3 or 4 ideas, each one a single sentence, and a prompt with questions that ask for all of them without telling them.
- `chain`: `[1, 2, 4]`, the instructions of a cyclic chain of dependences (in the order of the cycle): while the card is shown, the Program panel marks in each one its input in the chain (red) and its output (blue). The chain selected in the table of the Static Analysis panel is marked the same way.
- `cacheStop`: `{ "step": N, "selector": "...", "title": {...}, "text": {...} }`: when the student reaches the access N of the Cache panel (or passes it: the panel goes back to N), the elements of `selector` blink and a message is shown over the simulator; the keys and the panel wait until it is closed (Understood, Enter or Escape), and the card cannot be left before. E.g. the first update of main memory: `#ct-message, #ct-table .ct-row-now .ct-evicted-dirty, #ct-sofar-mm`.
- `sideWidth`: `"card"`: while the card is shown, the side panel is widened (the gutter moves right) until the card fits in it, so that the card does not cover the panel at the right; the width of before comes back after the card, unless the student moves the gutter. Usually with `"position": "bottom-left"`. A question with `"position": "left"` is a panel at the left, and with `"bottom-right"` a panel at the right, at the bottom of the window.
- validation `{ "type": "element_closed", "selector": ".pinned-detail" }`: met once that element is closed (e.g. a window opened by the card).
- `predictGood`, `predictFar`: comments shown after a good or a far prediction.
- `resultDescription`: text shown after the result of the prediction, whatever it was (e.g. to explain the result).
- `explore`: `true`, `"required"` or `"auto"` (required, and started by itself when the card is shown): an **Explore** button hides the card so that the student can explore the
  simulator; an orange button at the bottom right brings it back. With `"required"` the card cannot be left before.
  `exploreHint` (HTML) is shown next to the orange button until it is closed.
  `exploreActions` run when the exploration starts (e.g. `timeline:details=on`), `exploreEndActions` when it ends.

## Reviewing a lesson (author mode)

In author mode, the bar of the lesson has **Jump to:** with the cards of its tutorial (numbered as the cards show them). Choosing one goes to that card as if the cards before it, in the order of the file, had been done: questions answered with the right answers, predictions, goals and explorations done, validations met and tasks of the lesson completed; the simulator is put in the state of the card. **Previous** then goes through those cards. Simulations are not run: a card that reads stored results (e.g. a speedup) needs them to be simulated again.

## State of the simulator at each card

The state of the simulator at a card is computed from the tutorial file, not stored: the parts hidden by the
lesson are its initial `hidden` list with the `reveal`/`hide` actions of the cards before it (in the order of
the file), and, when the tutorial is resumed (e.g. after closing the browser) or the student goes back, the
processor (`selectProcessor`, `setProcessor`, `revertProcessor`), the program, the side panel, the program view
and the timeline settings of those cards are applied again (only what differs). What is stored is only the
position (card), the history (Previous) and the state of each card (answers, predictions, explorations,
place and size). If a new version of the lesson no longer has the card, the lesson goes on at the closest
card visited before.

## Record of the use of a lesson

When a lesson starts, the student can agree (voluntarily) to **record the use of the lesson**, to improve it, and also (a second consent) to use the record, anonymously, for **research in teaching**. A **● REC** button in the bar of the lesson then shows the summary of the student (time on each card, questions, first attempts, help, simulations) and downloads the record: a file `rvcat-LESSON-ID.json.gz` (JSON compressed with gzip), with an identifier written by the student. Nothing is sent by itself: the student sends the file to the teacher. The exit of the lesson reminds the student to download it.

The record (`src/lessonLog.js`, kept in localStorage: a reload does not lose it): a header (lesson and its version, RVCAT version, language, text scale, consents, sessions with the size of the screen), the **events** `{ t (ms since the start), type, card, ... }` — `session`, `card` (card shown), `answer` (each attempt: `correct`, `value`), `help` (`kind`), `choice`, `task` (a task done, with its data), `simulate` (program, processor, N, Rep, ROB, cache), `click` (`target`: the id or `data-track` of the element, `label`, `disabled`), `change` (`target`, `value` of numbers, selects and check boxes; never free text), `timeline-pin` (a cell of the timeline pinned: `kind`, `char`), `conclusions` (`selfCheck`: `step` text, marks or skip; `text`, `marks`), `comment` (a comment of the student for the teacher: `kind` simulator | lesson, `text`; written with the button **💬 Comment** of the bar of the lesson, which the consent and a notice at the start of the lesson explain), `hidden` / `visible` (the page left and came back) — and, aggregated: `hover` (per element: times and milliseconds that the pointer rested on it, 300 ms or more), `clicks` (per zone of the screen: a grid of 20 × 20 cells) and `keys` (per card: the keys used). Only the actions of the student are recorded (not those of the cards of the lesson). The analysis of the records is in the author mode: **📊 Analyse records…** in the Lessons menu (`src/components/LessonLogAnalysis.vue`, `src/logAnalysis.js`). The teacher loads (or drops) the files of the students; they are analysed in the browser, nothing is sent. A filter keeps only the records with consent for research. Tabs:

- **Summary**: records, versions of the lesson, consents, median time, students who finished; CSV of the students, the cards and the questions.
- **Cards** (in the order of the lesson, with their titles when the lesson is in this RVCAT): students, minutes (median and p90), revisits, clicks, how many students stopped there (their last card, without reaching the end), and the seconds until the first click of the student in the card (median).
- **Controls**: for each card, the controls used (students, seconds until the first use); ★ marks the controls that the card expects (the button of its validation, the controls of what it allows — `processor.cache`: the Memory box and its window —, Explore), and the expected controls that some students never used.
- **Questions**: answered, right at the first attempt, attempts, hint / show me how / solution, and the most frequent wrong answers.
- **Interface**: the elements clicked (clicks, students, seconds of the pointer on them), the clicks on disabled elements, the bursts of repeated clicks (3 or more on the same element within 1.5 s), the elements looked at (2 s or more) and never clicked, and heat maps of the clicks per zone of the screen.
- **Conclusions**: how many students found each idea in their text, and each text with the marks and sentences chosen by the student, and its CSV.
- **Comments**: the comments of the students (student, card, about the simulator or the lesson, time, text), and their CSV.
- **Students**: one row per student (time, tasks, first attempts, help, last card); a click shows the events of the record.

**Replay in the simulator** (button of the tab Students, for the student selected; the lesson must be in this RVCAT): the lesson in progress ends, and the lesson starts for a student `replay-ID` (no record; its progress is removed at the end). A bar at the bottom (`src/components/LessonReplayBar.vue`, `src/lessonReplay.js`) plays the events of the record: ▶ / ⏸, the previous and next event and card, a scrubber with a mark at each card, the speed (1× to 16×) and two options: **waits ≤ 3 s** (no wait longer than 3 s) and **repeat the actions**. Each event: `card` goes to the card (as *Jump to*); `click` marks the element clicked and, if it is a button of the simulator, clicks it; `change` sets the value of the control; `answer` writes and submits the answer in the card; `help` uses the same help. The clicks on the card and on the bar of the lesson are only marked (the card events and the answers replay them). Going to an event (scrubber, ◀, ⏮) goes to its card, as not seen yet, and applies quickly the events of the card up to it. What is not recorded (the text written, the keys, the pointer) can make the state differ from the one of the student; the bar says when the element of an event is not visible.

The buttons of the cards and of the questions have marks `data-track` (`tutorial-next`, `tutorial-previous`, `tutorial-submit`, `tutorial-retry`, `tutorial-finish`, `tutorial-close`, `answer-K`), so that the record names them; a control without an id can get one the same way.

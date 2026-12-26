---
name: rvcat-lessons
description: Write, extend, translate or check lessons, tutorials and programs for RVCAT, the teaching simulator of an out-of-order processor running small loops (repository rvcat-web-ui). Use it when asked to create an RVCAT lesson or tutorial (a JSON file with cards, questions, predictions and goals), to generate an RVCAT program (a JSON file with the instructions of a loop, with or without real data) from C code, assembly or a description, to design an activity with RVCAT, or to know what RVCAT can show to students.
---

# Writing RVCAT lessons and programs

**Only a program?** To generate a program file for RVCAT (from C, assembly or a description), read
[programs.md](programs.md): it is enough on its own.

**A lesson?** Its teaching strategy comes first: the parts, the objective of each one, and for each step
what the student knows before, what is new, how it is learned and how the student notices it
([strategy.md](strategy.md)). Do not write cards before it is agreed with the user.

This file is self-contained: it describes what RVCAT does, the format of a lesson, the workflow to
write one, and the conventions of the existing lessons. Exhaustive tables (every field, action,
live value, hideable part, selector) are in [reference.md](reference.md); a complete lesson that
works is [example-lesson.json](example-lesson.json); how to write a program is in
[programs.md](programs.md), with [example-program.json](example-program.json). With access to the repository, the paths
below are relative to its root (rvcat-web-ui, next to the Python simulator in ../RVCAT).

## 1. What RVCAT is

RVCAT is a web app (Vue + Python in the browser) that teaches **why a loop takes the time it
takes** on an out-of-order processor. The student picks a **program** (the body of a loop, as a
list of machine-like instructions with its C source) and a **processor**, and RVCAT shows:

- **Static Analysis**: the dependence graph and the **performance bounds** in cycles per iteration:
  the *latency bound* (the longest cyclic chain of dependences through the iterations, e.g. the
  chain of `sum`) and the *throughput bound* (the busiest resource: dispatch, retire, an execution
  port or a group of ports). The minimum time is the largest of both. It assumes every LOAD hits.
- **Simulation**: cycles, cycles per iteration, cycles per algorithmic operation, IPC, the use of
  each resource, the percentage of the critical path due to each instruction, cache misses
  (primary and secondary), MM transfers, branch mispredictions, PREFETCH outcomes. Results can be
  stored in a table to compare versions.
- **Timeline**: the cycle-by-cycle life of each instruction (detailed view with letters, or compact
  view with colours for many iterations; the critical path; rows of the ports and of the memory:
  MM bus, cache lines, fill buffers, write buffers, store buffer).
- **Cache**: the accesses of the program to the cache in a sequential execution, step by step
  (hits, cold and capacity misses, LRU, write-backs), without time.

The processor model (all configurable): dispatch and retire widths, ROB size, execution ports with
the operation types each one executes, latencies per operation type, branch penalty and
prediction, scheduler (optimal or greedy), speculation (stall or wrong-path); a data cache (lines
`nBlocks`, block size `blkSize`, LRU, write-back), miss penalty `mPenalty` (MM latency), MM issue
time `mIssueTime` (bus cycles per transfer), fill buffers (misses in flight), write buffers (dirty
victims), store buffer, return throughput `rThru`, hardware prefetcher (`prefetchDistance`), and
software `PREFETCH` instructions. Misses are admitted LOADs first (by age), then the stores of the
store buffer, then the software prefetches (a waiting PREFETCH is cancelled when a LOAD misses).

Program concepts: **N** = algorithmic operations (iterations of the original loop); **S** = the
stride of the final BRANCH (operations per loop iteration: 1, or U after unrolling, or L lanes
after vectorizing); the loop runs N/S iterations. **Rep** = repetitions of the whole loop (calls of
the function, or iterations of an outer loop). Memory instructions access arrays with a stride
and an offset in elements; the addresses are computed by RVCAT. An **executable program** has initial
data (`data`): RVCAT runs it with real values, and its addresses, branch outcomes and number of
iterations come from the data (unpredictable branches, linked lists, indirect accesses, searches).

Timeline letters (detailed view): `D` dispatch, `E` execution, `W` write-back (result), `R` retire,
`.` waits for data, `*` waits for a port, `-` waits to retire (in order), `x` squashed (wrong
path). The waits of a memory access say what they wait for: `f` a fill buffer (or a cache line, or
a write buffer), `b` the MM bus, `m` the block coming from MM, `s` a secondary miss (its block is
already requested), `c` the cache return queue.

**Philosophy (keep it).** RVCAT is a teaching tool: it keeps the model simple and explains how a
real CPU differs, instead of modelling every detail. A lesson does the same: one idea at a time,
with numbers the student can derive by hand and then check by simulating.

## 2. Anatomy of a lesson

A lesson is one JSON file: programs, processors, one **tutorial** (the cards the student follows),
what is hidden at the start, and locks. Minimal shape (see example-lesson.json for a full one):

```json
{
  "lesson": "L4-rob",
  "title": { "en": "...", "es": "...", "ca": "..." },
  "description": { "en": "<p>...</p>", "es": "...", "ca": "..." },
  "version": 1,
  "programs": ["Base", "V1", { "name": "Mine", "instruction_list": [ ... ] }],
  "processors": ["B4"],
  "start": { "program": "Base", "processor": "B4", "N": 1000 },
  "hidden": ["analysis", "simulation", "simulationPanel", "timeline", "processorRevert"],
  "locks": { "programEditor": true, "tutorialEditor": true, "upload": true,
             "remove": true, "processor": "all", "N": { "fixed": 1000 },
             "simulation": { "sched": "optimal", "speculation": "stall" } },
  "tutorial": { "id": "L4-rob-tutorial", "name": "L4-rob", "flowVersion": 2, "steps": [ ...cards... ] }
}
```

- `programs` / `processors`: names of the files of RVCAT (`public/program/NAME.json`,
  `public/processor/NAME.json`: Base, V1, V2, B1, B2, B4, GC...) or embedded objects. Embed any
  program or processor made for the lesson, so that the file is self-contained, with **all its
  fields**, also the empty ones (programs.md, §2).
- A lesson starts from a fixed state and inherits nothing from what the user was doing: Simulation
  panel, no results, automatic simulation off, source code folded, default options in every panel
  (docs/lessons.md, "State at the start of a lesson"). A card that needs something else asks for it.
- `hidden`: parts of the simulator hidden at the start; cards show them with `reveal:PART` (and
  hide them with `hide:PART`) when the lesson gets there.
- `locks`: what the student cannot change; a card can lift some with `allow`.
- Optional: `completion` (a code for each student ID, to prove completion), `intro` (offered at the
  first start of RVCAT; only for the introductory lesson).

**Cards** (`tutorial.steps`), in the order of the file; each has `id`, `type`, `title`, `next`:

| type | What it is | Task? |
|---|---|---|
| `step` | text, optional actions, validation or exploration | no |
| `question` | `single` / `multiple` choice, `number`, or `numbers` (several fields) | yes |
| `predict` | the student writes a number, then simulates; RVCAT compares it with a live value | yes |
| `goal` | a condition on the results, checked after each simulation (e.g. find the smallest ROB) | yes |

Common card fields: `description` (HTML), `actions` (run when the card is shown), `showMe`
(actions of its ▶ Show me button), `position` / `anchor` / `selector` / `wWidth` (placement and
highlighted element), `lock` (`program`, `N`, `Rep`... while the card is shown), `allow` (locks
lifted), `next` (ids of the following cards; several ids with `nextLabels` = a branch, e.g. an
optional "In depth" card), `help` of a question (`hint`, then `show` with text, actions and
selector; then the student can see the solution), `style: "takeaway"` (a summary to remember),
`explore` (the card hides so that the student can use the simulator), `contents` (a table of
contents with parts). All texts can be `{ "en", "es", "ca" }` objects and contain **live values**
`{{name}}` (`{{cyclesPerIter}}`, `{{rob}}`, `{{latency.FLOAT.ADD}}`, `{{latencyBound}}`...).

## 3. Didactic rules

Parts 2 and 3 of L4 and the older lessons do not follow all of them yet; part 1 of L4 (cards
`program` to `t90`) is the model.

1. **Do not ask for simple actions that the student already knows** (press Run Simulation, select a
   program). The lesson does them, with a short animation when the student should see how: a stop of
   a `guide` with `press` (dark background, the target in the light, a cursor that presses it). It can
   be skipped.
2. **No text about results that are not on the screen yet.** The text that explains a result comes
   after the action that shows it: a card with a `guide` whose stops are *press*, then *what to look
   at*. The titles count too: they must not tell the result. A prediction is asked before, of course.
3. **The lesson stops for an answer only when there is something to think**: relate concepts, deduce
   from the program, the data or the results on the screen. Never "find this number and copy it". The
   only exception: cards whose goal is to know the simulator and where its information is.
4. **Do not show information that the student is not asked to understand yet**, above all if it is
   explained later: hide it (`hidden`, `hide:PART`) until its card (`reveal:PART`).
5. **Ask for a prediction only when the student has what is needed to reason it** (the model was
   explained, the data are visible). If not, ask a qualitative one (the same / a little more / several
   times more), or none. Wrong options should come from typical errors, and their explanations should
   give a clue, not the answer.

6. **Every piece of information has a use.** For each sentence, name the card where the student uses it
   (this one or one of the next few). If there is none, remove it or move it to an optional card. If it
   is the answer of a later question, remove it: the student must find it. Keep the table *what is
   told, when, and why* in the strategy (example: `docs/lessons/L0A-strategy.md`). Cards copied from an
   older lesson are the first ones to check.

7. **Little to read before thinking.** Before an action that makes the student think for an open time (a
   question, a prediction), the card has about **10 to 25 words** (answers and tables apart). More words
   break the flow, and usually mean that something had to be explained before and in another way: in
   the stops of a `guide`, or in an earlier card. What is shown does not need to be said: an animation
   chooses the program in its list (`press`) and points at a line of the C code (`point`), instead of a
   sentence that asks the student to do it. The text after the answer is short too.
8. **The text looks tidy.** In a list, all the points take the same number of lines, one or two: choose the
   width of the card (`wWidth`) and break the line between two ideas (`<br>`), not in the middle of one.
   A card that asks for a simulation never covers its results: check it on the screen also after the
   answer, when the card has grown.
   RVCAT chooses the largest print that fits in the browser window, widens the card so that each sentence
   takes one line, or else two, and places it near the card before. It counts all that the card may show:
   every explanation, the hint and the help. So one long explanation, even of a wrong answer, makes the
   print of the whole card smaller. Help it: few words, sentences and explanations under about 85
   characters, 4 answers better than 6, and a fixed side (`left`, `bottom-right`, `center`) only when the
   card must leave something free.
9. **The buttons say what they do by their place.** RVCAT applies this to every card; do not work against
   it with your own HTML. The buttons inside a card are centred. Two different actions, such as seeing the
   explanation again and answering, are clearly apart, or they look like one group. The reply to a
   prediction (`reply`: "✗ Surprise!", "✓ Right!") appears in its own line under the buttons, centred and
   large, where the student expects it: keep it to two or three words, and explain in `doneDescription`.
   For the one sentence of a card that must not be missed, use `<p class="card-key">…</p>` (a coloured
   band, in larger print), once at most. Points of a list are paragraphs of the same size as the rest,
   without bullets: `<p class="card-point"><b>(A)</b> …</p>`. A detail that only some students will ask
   about goes in `<p class="card-note">…</p>` (small and grey).
   A symbol of the timeline in a text goes in a square, as in the timeline: `<span class="cell-sym">·</span>`;
   the question the student must think about, `<b class="card-ask">what do they mean?</b>` (bold, a little larger).
10. **Precise quantities.** Say "N = 500", not "500 elements" (of which vector?); "4 cycles per
   operation", not "4"; "11 instructions inside the loop", not "11 instructions".
11. **No far pronouns.** When more than about 10 words separate a noun from the pronoun that refers to
   it ("it", "they"; in Spanish and Catalan also "lo", "la", "el"), repeat the noun: "An instruction
   changes the program state when…", not "…changes it when…". Keep the pronoun only when the space is
   really scarce. The same holds for the help and the long tooltips of the UI.
12. **The right answer is not the longest.** A right answer clearly longer than the others gives it
   away. Write it short and plain, and let the wrong answers say a little more (a reason, a detail that
   sounds right): "For port P1 to be free" against "To retire in program order, after the older
   instructions". What the right answer leaves out goes in its explanation. The same for the choices of
   a prediction.

These rules are about each card. The order of the cards comes from the strategy of the lesson
([strategy.md](strategy.md)), and above all from its fourth question: how does the student become aware
of having learned it?

A good sequence: model (program, rule) -> question that applies it to a small case, solvable by hand
(N = 16) -> the simulator confirms it (animation, explanation) -> question that generalizes (N = 1000).

## 4. Workflow

1. **Strategy** ([strategy.md](strategy.md)): divide the lesson into parts of 5 to 15 minutes, with one
   objective each (three at most), and write for each step *before / to learn / how / awareness*, in
   `docs/lessons/ID-strategy.md`. **Show it to the user and wait for their agreement.** Then, for each step, a
   loop of *question or prediction → simulation → explanation*. Choose the programs and the processor
   that show the idea clearly; small caches and small N make effects visible. To review a lesson:
   the same, starting from its cards, and marking the steps without awareness as gaps.
2. **Programs and processors**: reuse those of RVCAT when possible. To write a new program, follow
   [programs.md](programs.md) (format, rules, data, check) and embed it in the lesson. A person can
   also make it with the program editor of RVCAT (author mode: open the app with `?author`).
3. **Get every number from the simulator. Never compute cycles by intuition**: the timing depends
   on ports, ROB, scheduling, the cache and the order of misses. Use the script (needs Python and
   numpy; it runs the same simulator as the web):
   ```sh
   python scripts/rvcat-sim.py --program Base --processor B4 --N 1000 --text
   python scripts/rvcat-sim.py --lesson my-lesson.json --program V1 --set ROBsize=16 --text
   python scripts/rvcat-sim.py --lesson my-lesson.json --latency FLOAT.ADD=6 --timeline 20 --text
   ```
   Without `--text` it prints JSON with the static bounds (latency bound, throughput bound, chains,
   resources), the results (cycles, cycles/iter, IPC, ports, critical path by instruction, cache,
   branches, PREFETCH) and, with `--timeline ROWS`, the first rows of the timeline. `--set` changes
   a processor field (ROBsize, dispatch, nBlocks, blkSize, nFillBuffers...), as `setProcessor`.
   Use the same program, processor, N, Rep and changes that the card sets with its actions.
   Without the repository, ask the user to run the simulation in RVCAT and give the numbers.
4. **Write the JSON**, starting from example-lesson.json: the parts of the strategy are the parts of
   the `contents` card, and every card belongs to one of its steps. Every card that needs a state sets it in
   its `actions` (program, N, Rep, processor changes, panel): see the pitfalls below.
5. **Check it**: `LESSON=path/to/lesson.json npx vitest run --reporter=default src/lessonFiles.test.js`
   (without `--reporter=default` the warnings may be hidden; errors: unknown
   actions, broken `next` links, programs not in the lesson, unknown live values, questions without
   a right answer...; warnings: missing translations, unreachable cards). The lessons in
   `public/lesson` are checked by `npx vitest run` too.
6. **Try it in RVCAT**: 📘 Lessons → *Load lesson file…*, start it, and go through every card. In
   author mode (`?author`), the lesson bar has *Jump to:* to go to any card.
7. **Publish** (with the user's agreement): copy it to `public/lesson/ID.json` and add its id to
   `"lesson"` in `public/index.json`; or give the file to the students. Increase `version` when a
   published lesson changes; keep the ids of the cards (the progress of the students refers to them).

## 5. Pitfalls

- **The state of a card comes from its actions.** A student can come back to a card, resume the
  next day, or the author can jump to it: each card must set what it needs (`selectProgram`,
  `setN`, `setRep`, `revertProcessor` before `setProcessor:...`, `switchTo:PANEL`). Hidden parts are
  the initial `hidden` list plus the `reveal`/`hide` of the cards before it, in file order.
- `revertProcessor` discards the changes of the processor: put it at the start of the cards that
  need the original processor (after a card that changed the ROB, the cache...).
- **The goal condition is shown to the student**: do not put the answer in it
  (`"rob <= 33"`). To ask for the smallest value, start from a value that fails
  (`setProcessor:ROBsize=16`), use `"goal": "cyclesPerIter < 2.1"` and `"best": "rob", "bestMode": "min"`.
- `doneDescription` appears when the card's `validation` is met; a card without `validation`
  shows it at once. Explain the result of a goal or a prediction in the next card, or with
  `predictGood` / `predictFar` / `resultDescription` of a predict card.
- A question that the student must answer *before* simulating: hide the results
  (`hide:simulationPanel`) or say so in the text; reveal them in the next card.
- `answerMode: "single"` needs exactly one answer with `"isCorrect": true`; `number` and `numbers`
  need `"answers": []`. Give a `tolerance` (e.g. 0.01 for exact values, 0.3 for cycles per
  iteration) and explain the arithmetic of the right value in `correct`.
- `lock: ["program", "N", "Rep"]` on most cards keeps the student on the program of the card;
  `locks.processor: "all"` with `allow: ["processor.rob"]` on the card that asks to change the ROB.
- Numbers in the texts are fixed: if the text says "174 cycles", it must be what RVCAT gives for
  that program, processor, N, Rep and changes. Prefer live values (`{{cyclesPerIter}}`) when the
  text follows a simulation of the student.
- Selectors (`selector`, `anchor`, `click:`) must exist in the panel shown: see reference.md §5.

## 6. House style of the existing lessons

- Three languages: every text is `{ "en": ..., "es": ..., "ca": ... }`. Write English first, then
  translate with the terms of `docs/i18n/glossary.md` (ROB, dispatch, fill buffer... are kept in
  English; *latencia*, *puerto de ejecución*, *fallo*... are translated). Spanish and Catalan use
  the decimal comma and the thousands dot (2,01; 7.002), as the panels show them in those languages.
- HTML in descriptions: `<p>` (also with the classes of rule 9), `<b>`, `<sup>`; short sentences, present tense,
  second person ("Look at…", "Find…"). Say "the program V1", "the Processor panel", and the exact
  names of buttons (**Run Simulation**).
- Names of programs and processors always go marked, each with its own quiet font (App.vue):
  `<span class="prog">Base</span>`, `<span class="cpu">L1-CPU</span>`, also in titles and options
  (plain texts such as tooltips drop the tags). lessonCheck warns of a name not marked (not in
  `sourceNote`, a tooltip of the program list).
- Tables in cards and stops go centred in the card (`margin: 6px auto`; App.vue centres them by default).
- No paragraph of a card ends in a line of a few letters, in any language and size: the card is widened
  (`fewerLines` in src/cardFit.js; a centred card may pass the comfortable width), and when it cannot be
  wider (it would cover the simulator) a paragraph of 2-3 lines is balanced (`balanceShortLines`).
  Check the three languages: a Spanish text is often longer.
- Each idea: ask (question or prediction) → simulate → explain with the numbers (rules of §3). Every question
  has `help` (a hint that does not give the answer, and a *show* that points to where to look).
  The `correct` text explains why; the `wrong` text gives a clue, not the answer.
- Each part ends by checking its objective with a new case, and with a `takeaway` card that says what
  the student can do now; long lessons start with a `contents` card (parts of 5–15 minutes); optional depth goes in a branch (`next` with two ids and `nextLabels`
  "Continue" / "In depth: …").
- Mention how a real processor differs when it matters (one sentence), without modelling it.

## 7. Where to look in the repository

| What | Where |
|---|---|
| Teaching strategy of the lessons (L0: the model) | `docs/lessons/ID-strategy.md` |
| Lesson format, every card field, locks, completion code, records | `docs/lessons.md` |
| Program format and coherence rules (strides, lanes, offsets, texts of instructions) | `docs/program-editor-rules.md` |
| The published lessons (models of style; L4: programs with labels) | `public/lesson/L0-intro.json` … `L4-branches.json` |
| Actions of the cards | `src/tutorialActions.js` (`TUTORIAL_ACTIONS`) |
| Live values | `src/tutorialValues.js` |
| Hideable parts, lesson validation | `src/lessons.js` (`LESSON_PARTS`, `validateLesson`) |
| Card checker | `src/lessonCheck.js`, `src/lessonFiles.test.js` |
| Semantics of the executable programs, and what is not done yet | `docs/functional-execution.md` |
| Program checker | `src/programFileCheck.js`, `src/programFiles.test.js` |
| Numbers of a simulation | `scripts/rvcat-sim.py` |
| Translations glossary | `docs/i18n/glossary.md` |

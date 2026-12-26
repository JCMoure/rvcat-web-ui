# L0A "Who waits for whom?": teaching strategy

The method and the meaning of the four questions: `.claude/skills/rvcat-lessons/strategy.md`.
Describes version 1 of `public/lesson/L0A-ooo.json`. L0A and L0B will replace L0-intro (`L0-strategy.md`).

**Prerequisites**: to read a short loop in C; what a memory, a register and a clock cycle are.
L0-tour is optional.

**Question of the whole lesson**: why do three loops that do the same work take 4, 2 and 4 cycles for
each operation?

**Final objective**: given a loop and the latencies, the student predicts its time from its
dependences, without simulating.

**What is left out, and the student is told so**: the limits of the resources. The card `overlap` says:
"for now, this processor has resources to spare: no instruction ever waits for a free place. Lesson 0B
removes this assumption". Ports, `*`, dispatch width, throughput and the Static Analysis panel do not
appear. Branch prediction: one sentence ("the processor goes on without waiting for the branch").

**Processor**: `L1-CPU`, embedded. Dispatch and retire 8, ROB 200, 11 ports: 1 INT+BRANCH, 2 INT,
4 MEM, 4 FLOAT. Latencies: FLOAT 2, LOAD 4, the rest 1. No row of any program has `*`.

| N = 1,000 | Instructions in the loop | Operations per iteration | Cycles/operation | Additions in the chain, per operation |
|---|---|---|---|---|
| Base | 7 | 1 | 4.01 | 2 |
| V1 | 7 | 1 | 2.01 | 1 |
| V2 (unrolled) | 11 | 2 | 4.01 | 2 |
| V3 (unrolled, parentheses of V1) | 11 | 2 | 1.01 | 1/2 |

## Each new part of the simulator is introduced

The student of 0A does not know the simulator (decided by the user on 2026-12-19). Before a card uses a
new part of it (a panel, a view, a key), a very short stop of its animation says what that part is and
how to use it, e.g. the timeline (`seq-sim`, stop 1) and the program state (`seq-sim`, stop 2). In the
walk that follows, the animation stops for a moment (1.2 s) and highlights each new line of its box and
each value that changes in the program state, and only then accepts Enter again.

## What is told, when, and why

A piece of information enters only if the student uses it in that card or in the next ones, and never
before the question that lets the student find it.

| Information | Where | Why there |
|---|---|---|
| What the loop computes (C code) | `loop`, first stop, with the name of the program (Base) in the list of programs | Without it, "4 cycles" is the time of nothing; the student sees where the program is chosen |
| Problem size N | `loop`, first stop | The time grows with N; the cycles per operation do not |
| 4 cycles per operation | `loop`, after the simulation, hidden 3 s | It is the result on the screen, and the question of the lesson; the student thinks about it first |
| "A real processor also takes 4" | `loop`, after the measure | One sentence: the simulator can be trusted. Before the measure it told the result |
| Linear complexity Θ(N); T0 + T1·N; seconds | `loop`, answer of the fourth stop (Θ(N), glossary term *complexity*: T0 + T1·N); seconds and the Intel measure in the glossary term *clock cycles*. The optional card `compiler-more` was removed (2026-12-20) | Doubling N doubles the time: that is the moment; the student knows O(N), so one sentence links it |
| 7 instructions; which line gives which | `loop` (measured: 7,002 and 7 per operation; then which line gives which, and 2 before the loop) | The next question and the paradox (1.4) count them |
| Type.Oper.Size decides the latency | removed | It is the subject of 2.1; in 1.2 nobody asks for it |
| IPC, "several instructions at a time" (ILP) | `loop`, last stop (the user's decision, 2026-12-20) | The metric is on the screen; part 2 explains how (the sequential model gives 29 cycles, not 4) |
| Cycles per iteration are not comparable | `predict-v2`, its animation | It is the first program with 2 operations per iteration; the term *stride*, not used, removed |
| Latencies | `latency` | The student needs them in the next card, to compute 29 |
| "Real processors are not like this: multiple issue, out of order" | removed from `sequential` | The same conclusion of 2.3, told in advance |
| Resources to spare | `overlap` | There the student sees for the first time instructions that could compete for a place |

## Part 1. Do fewer instructions take less time? (8–10 min)

Objective: the student can reject, with their own measures, "fewer instructions, less time".

### 1.1 The time of a loop is a number (`loop`; optional: `isa-more`)
- **Before**: reads C; thinks of time in seconds, or as O(N).
- **To learn**: the constant of O(N) can be measured: cycles per algorithmic operation.
- **How**: an animation in 8 stops (the card `compiler` was merged into `loop`, 2026-12-20). It shows the loop and the **problem size**, N = 500, and simulates it.
  The third stop points at the result (2,008 cycles) and at the N algorithmic operations, and asks how
  many cycles an operation takes, with that value hidden: the button Answer shows it. The fourth asks the
  cycles for N = 1,000; after 3 s (a key or a click shortens them) the cursor presses Run Simulation, and the answer names
  the linear complexity, Θ(N), whose constant is Cycles/Alg Oper. The
  fifth shows the machine instructions (7,002) and the instructions per operation (7). The sixth shows
  that the compiler turns the line of the sum into 4 of them; the seventh, the 7 instructions of an
  iteration, and the 2 before the loop (7,002, not 7,000). The eighth shows the IPC (1.747) and asks
  what it says about the processor; Answer: several instructions execute in parallel. The terms clock
  cycles, algorithmic operation, complexity, machine instruction and IPC are underlined: a click gives their
  definition (glossary, public/glossary.json). The card has no options: it closes with "4.0 cycles per operation
  describe the loop's performance, whatever the problem size N", and "each operation is one iteration
  of 7 machine instructions".
- **Awareness**: the simulation gives 4,008, and the same 4 cycles per operation.

### 1.2 The processor executes instructions, not C (`isa-what`, `isa-more`, `q-control`; optional: `asm-x86`, `asm-arm`, `asm-riscv`)
- **Before**: the loop, its time and its 7 instructions (1.1).
- **To learn**: the kinds of machine instructions and the ISA (`isa-what`, glossary term *ISA*); what the
  compiler can do, with flags or by rewriting the code (`isa-more`, glossary term *compiler*); an
  iteration is 7 instructions, and 3 of them only control the loop. Both cards are mandatory since
  2026-12-20, the ISA before the compiler; the optional cards of assembly code go out of `isa-what`
  and come back to `isa-more`.
- **Program panel**: the C code is folded from the seventh stop of `loop` (the 7 rows of the iteration in
  view) through `isa-what`; `isa-more` unfolds it (the compilation command), and `q-control` folds it again
  (its hint asks to unfold it to point at the line of the `for`).
- **How**: `q-control` points at each line of C and finds its instructions; chooses which ones would still be there
  if the loop added nothing.
- **Awareness**: the 3 chosen are the ones that V2 saves in the next step.

### 1.3 Two versions, two predictions (`predict-v1`, `predict-v2`)
- **Before**: 7 instructions, 4 cycles. Wrong idea: the time follows the number of instructions.
- **To learn**: V1 has the same instructions and takes half; V2 has fewer (5.5) and gains nothing.
- **How**: an animation chooses the version in the list and points at what changes, in C and in the
  instructions; the student predicts with one click (less, the same, more), and then simulates.
- **Awareness**: of not knowing: the predictions fail, and the card says that part 4 comes back to them.

### 1.4 The paradox (`paradox`)
- **Before**: three pairs (instructions, time), measured by the student.
- **To learn**: counting instructions is not enough: we must know *when* each one executes.
- **How**: chooses which statements agree with the three measures.
- **Awareness**: closes the part: the student rejects the wrong idea with their own data.

## Part 2. One at a time: what does an iteration cost? (5–8 min)

Objective: the student can compute the time of an iteration executed one instruction at a time, and say
why that model does not explain the measures.

### 2.1 The life of an instruction (`latency`)
- **Before**: the 7 instructions and their types (1.2).
- **To learn**: dispatch, execute, write, retire; the latency is the number of cycles in execute.
- **How**: an animation points at the column Latency; the card shows the stages. Both are used at once, in 2.2.
- **Awareness**: 2.2 needs these numbers.

### 2.2 29 cycles (`sequential`, `seq-sim`)
- **Before**: the latencies (2.1).
- **To learn**: to read the timeline: one row for each instruction, one column for each cycle.
- **How**: adds by hand 15 cycles of execution and 2 more (D and W) for each instruction, and then looks
  for the result in the timeline: the student follows a load stage by stage
  (D, E, W, R) at their own pace (Enter or Space), shows that the
  next instruction starts during the R of the previous one, and adds the cycles of the
  seven instructions: 6 + 4 + 6 + 4 + 3 + 3 + 3.
  The timeline is in the view Step by step, with N = 4: the panel Program state shows each value when it is
  written (tmp gets V[0] in its W), and at the end the student can go over the iteration again (Enter,
  Page Down). The animation first introduces the timeline and then the program state (one stop each).
- **Awareness**: the number computed by hand, 29, is the one of the timeline.

### 2.3 The model fails twice (`q-seq-v1`)
- **Before**: 29 (2.2); the measures 4 and 2 (1.1, 1.3).
- **To learn**: the processor executes several instructions at the same time, and that alone must explain
  why Base and V1 are different.
- **How**: computes the same for V1, a program not analysed yet: also 29. Chooses what this model cannot
  explain: the 4 cycles, and the difference between Base and V1.
- **Awareness**: closes the part with a new case: the student finds the limit of their own model.

### 2.4 V1, one at a time (`seq-v1`)
- After the answer: V1 in the view Step by step, also 29 cycles (6 + 6 + 4 + 4 + 3 + 3 + 3); the student
  sees in the State that tmp gets V[0] + W[0] before it is added to sum: the order of the additions
  changes nothing in this model.

## Part 3. When does each instruction start? (10–12 min)

Objective: given the program, the student can compute the cycle in which any instruction executes, and
say which instruction it was waiting for.

### 3.1 An instruction overtakes an older one (`overlap`, `explore-tl`, `q-overtake`)
- **Before**: to read the timeline (2.2). Wrong idea: the program runs in its order.
- **To learn**: an instruction starts as soon as its data are ready, not when its turn comes.
- **How**: from `overlap` to the end of the part (except `by-hand`, which hides it), the timeline has always the same size: only two iterations, large (`timeline:iterations=2`), without the panel of details. `overlap` only says what the timeline shows. `explore-tl` introduces how to explore it
  (a short animation: the cursor points at a D, then pins a W; Enter, Space, the arrows and Page Up / Page Down; no wheel, since all the rows fit) and lets the student
  explore freely (· and -: what do they mean?). Then the student looks for an instruction whose first E comes before
  that of an older one.
- **Awareness**: the student has found the case: the second load starts in cycle 2, the first addition in cycle 6.

### 3.2 Who waits for whom (`q-dot`, `q-dep`)
- **Before**: the rule "when its data are ready" (3.1).
- **To learn**: the dependences of the program, also between iterations, and the `·` of a row that waits.
  A result can be used in the cycle after the last E.
- **How**: checks statements of the type "A waits for B" by following the arrows (the word bypass is not in
  the options). Then `bypass` shows, on the timeline and with the diagram of the stages of card 14, why the
  instruction does not wait for the W: the result goes from the execution to the waiting instruction.
- **Awareness**: each statement is checked in the timeline, not in the text.

### 3.3 Two values of tmp at the same time (`q-tmp`)
- **Before**: an instruction can overtake an older one (3.1).
- **To learn**: renaming: using the same register again is not a dependence; only needing its value is.
- **How**: an animation first marks the W of [1,2] and the first E of [0,5]; then the student explains a fact that looks like an error: the load [1,2] writes `tmp` in cycle 7, before the older
  addition [0,5] reads `tmp` in cycle 8. (With resources to spare, the case of `i` of L0-intro does not happen.)
- **Awareness**: the student solves an apparent contradiction with "who produces my data?".

### 3.4 Out of order inside, in order outside (`q-dash`, `in-order`)
- **Before**: E is out of order (3.1).
- **To learn**: `-`: finished, waiting for the older ones to retire. It does not delay any other instruction.
- **How**: decides whether the many dashes of `i = i + 1` delay the next iteration (no cell pinned, in this card
  nor in the next one). Then `in-order` (compulsory), step by step: dispatch in order builds the graph of the
  dependences (register renaming; the graph of an iteration of Base, drawn); execution follows the graph (the E of
  iteration 0 are marked one after the other, in the order they execute, and the text writes it: 2 | 4 | 6, 7, 8,
  3, 5; the explanation comes after the animation); retire in order makes the result final (the R marked in their
  order: 2, 3 | 4, 5 | 6 | 7 | 8; then why); the ROB
  keeps the order (a diagram: the ROB, a queue joined to D and R; explained later).
- **Awareness**: it separates the waits that matter (`·`) from those that do not (`-`): part 4 uses it.

### 3.5 Close: the student does the work of the processor (`by-hand`, `by-hand-check`)
- **Before**: the dependences (3.2), the latencies (2.1). Given: the cycles of the loads of V1.
- **To learn**: nothing new: the rule is enough to compute a timeline.
- **How**: with the timeline hidden, computes the last E of [0,4], [0,5] and [1,5] of **V1**, whose timeline
  has not been seen: 7, 9 and 11 (drawing the rows on paper helps). `by-hand-check` follows the chain on the
  timeline of V1, stop by stop, before the card, with arrows from the E of each producer to the first E of its
  consumer.
- **Awareness**: a new case without help: the timeline appears with the three numbers. The usual error in the
  third one (to forget that it also waits for the previous `sum`) has its own explanation.

### 3.6 Recapitulation (`recap-start`, `recap-rename`, `recap-order`, `recap-3`)
- **Before**: all of part 3.
- **To learn**: nothing new: the concepts are named and fixed: data dependence, bypass, register renaming,
  out-of-order execution, dispatch and retire in order.
- **How**: three short questions (the first E after two producers: 8; which tmp [0,5] uses; which stages go
  in order: D and R), then `recap-3`: the student writes their own conclusions (`selfCheck`) and compares them
  with five ideas; the card names what the student can do now.
- **Awareness**: the self-assessment against the five ideas, and the evidence of `by-hand` (V1 without its timeline).
  `recap-rename` asks about Base: the panel of the program Base is shown beside its timeline.

## Part 4. The chain that sets the time (10–12 min)

Objective: the student can find the chain of dependences that sets the time of a loop, and explain with
it the paradox of part 1.

### 4.1 Iterations just as long, loops twice as fast (`q-pace`, `q-pace-v1`)
- **Before**: to compute when each instruction executes (3.5).
- **To learn**: the time per iteration is the distance between two iterations, not the length of one.
- **How**: the timeline, as in part 3, with two iterations, large, without the panel of details (also in the
  rest of the part). Measures both in Base and V1. Length of iteration 0, from its first E to its last: 8 and 8
  (4 + 2 + 2). What iteration 1 adds: 4 and 2. When `q-pace` is answered right, lines with arrows under the rows
  (`solvedActions`: `timeline:spans`) show iteration 0 (8 cycles, 2 to 9), iteration 1 (11 cycles, 3 to 13),
  their overlap (shaded) and the 4 cycles that iteration 1 adds; `q-pace-v1` the same for V1 (8, 9 and +2).
- **Awareness**: the distances are the measures of part 1; the lengths do not distinguish the programs.

### 4.2 From the end, backwards (`q-back`, `walk-sum`, `walk-load`, `critical`)
- **Before**: each wait has a cause (3.2).
- **To learn**: the critical path: from the last instruction, who was it waiting for? And that one?
- **How**: with three iterations in the timeline (it must reach [2,5]), as large as with two (the rest, with the scroll): follows three links by hand, from [2,5]
  back to [1,3]; when it is right, their E are marked in red (`timeline:marks`). Then the same with the keyboard:
  pins the last E of [2,5] and goes back with Shift+Enter to the beginning, counting 6 additions and 2 other
  instructions (`walk-sum`); from the last load, [2,4], the way goes through i = i + 1 twice (`walk-load`): the
  other chain, short. `critical` names the path and shows it in red (nothing to explore: it is seen at once).
  Two terms, kept apart from here on: the **critical path** is the one of the real execution (the timeline,
  it may contain other events, such as waits for a port); the **longest chain of dependences** (the longest
  path) is a property of the program. With resources to spare, the first follows the second; the recaps say so.
- **Awareness**: the red path goes through the links that the student followed: the additions of `sum`.

### 4.3 What if the loads took 20 cycles? (`slow-loads`, `fast-add`)
- **Before**: the critical path (4.2). Wrong idea: the slowest instruction is the problem.
- **To learn**: only the instructions of the chain matter; the others run in parallel with it.
- **How**: predicts the time of Base with LOAD = 20, changes the latency and simulates. After the answer, an
  animation: the column % crit. of the program (loads 0 %, additions 50 % each); then the whole timeline (three
  iterations) with the critical path: only the first load is on it; the other loads execute at the same time;
  then the chain of additions, 2 + 2 cycles per iteration (marked one after the other). Back to the results for
  the card (`end` of the `doneGuide`).
- **Awareness**: strong: instructions 5 times slower, and the loop goes from 4.01 to 4.02. The same
  change in the addition (2 to 1) takes it to 2.01.

### 4.4 The paradox, solved (`q-chain`, `solved`)
- **Before**: the paradox (1.4); only the chain matters (4.3).
- **To learn**: V1 has one addition per operation in the chain; V2 still has two.
- **How**: fills in the last column of the table of part 1: additions in the chain per operation.
- **Awareness**: their first answers appear again ("in part 1 you said: more") next to a table in which
  the new column, times 2 cycles, gives exactly the three times.

### 4.5 The rule (`q-other-chain`, `chains-panel`, `rule`)
- **Before**: the chain of `sum` (4.4).
- **To learn**: time = latency of the chain between iterations / operations per iteration. If there are
  several chains, the longest one decides.
- **How**: looks for the other chain of Base (`i = i + 1`, 1 cycle) and says why it does not matter.
  Then `chains-panel` shows the same two chains in the Static Analysis panel, without simulating: only
  its latency bounds (the lesson hides `analysisThroughput`), a row for each chain with its cycles and
  the mark max; the guide presses the row of sum (dependence graph, marks in the Program panel) and the
  student clicks the row of i. The words "latency bound" and the throughput are left for Lesson 2.
- **Awareness**: applies the rule to a chain that nobody had mentioned. `v3-check` invites to check the
  chain of V3 in the panel.

## Part 5. Your turn: a loop that you have not seen (5 min)

Objective: the student predicts the time of a new loop without simulating.

### 5.1 V3 (`v3-predict`, `v3-check`)
- **Before**: the rule (4.5); how V1 and V2 are built (1.3).
- **To learn**: nothing new: it is the proof of the lesson.
- **How**: reads `sum = sum + ((V[i]+W[i]) + (V[i+1]+W[i+1]))`, with the timeline and the simulation
  blocked, and saves its cycles per operation.
- **Awareness**: simulates it: 1.01. One addition of 2 cycles in the chain, for 2 operations. The usual
  errors (2: "as V1"; 4: "as V2"; 3: "three additions") have their own explanation.

### 5.2 What is missing (`q-limit`, `summary`)
- **Before**: V2 alone gave nothing, V1 gave half, and both together a quarter.
- **To learn**: the limit of the model. Adding 100 pairs in parentheses in each iteration, the rule
  gives 0.02 cycles per operation. Is it possible?
- **How**: chooses what the processor would need (100 operations of two loads every 2 cycles).
- **Awareness**: "you have predicted the time of a loop that you had not seen", with their number; and
  they know which assumption it depends on. It is the question of lesson 0B.

## What changed from L0-intro

- **To L0B**: `q-port`, `q-star`, `bounds`, `bounds-more`, `q-fast`, `processor`, `fast-explore`,
  `fast-check`.
- **Removed**: the processor of one instruction per cycle (`pipeline`, `explore-timeline`, `q-cycles`:
  7 cycles): its limit is the dispatch, a resource. Also `sim-auto` (the cards simulate), `pipelining`,
  `engine`, `engine-detail`, `ooo` and `crit-share` (its column is shown in `slow-loads`).
- The **Processor panel stays hidden**: the cards change the latencies, and the column Latency shows
  them. So the 11 ports are never drawn.

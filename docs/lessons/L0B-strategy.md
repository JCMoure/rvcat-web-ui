# L0B "What if there is no room for all of them?": teaching strategy

The method and the meaning of the four questions: `.claude/skills/rvcat-lessons/strategy.md`.
**Status**: describes version 1 of `L0B-bounds.json` (25 cards, 14 tasks), pending the review of the author.
The ids of the cards are in parentheses. It continues L0A (`L0A-strategy.md`).

**Prerequisites**: L0A: dependences, the chain between iterations, the rule "latency of the chain /
operations per iteration", and the programs Base, V1, V2 and V3.

**Question of the whole lesson**: what limits this loop on this processor, and what is worth improving?

**Final objective**: the student analyses a loop on a processor without simulating: its minimum time,
what limits it, and which change would make it faster.

**What is left out**: the size of the ROB (one sentence: "here it is large enough"), caches and branch
mispredictions.

**Processor**: `L2-CPU`, the same as `L0-CPU`. Dispatch and retire 4, ROB 100; P0 INT+BRANCH, P1 MEM, P2 INT,
P3 FLOAT+INT. The same latencies as in L0A.

| Cycles per iteration | Chain | Loads + stores / P1 | FLOAT / P3 | Instructions / 4 | Minimum | Per operation | Simulated |
|---|---|---|---|---|---|---|---|
| Base | **4** | 2 | 2 | 1.75 | 4 | 4 | 4.01 |
| V1 | **2** | **2** | **2** | 1.75 | 2 | 2 | 2.01 |
| V2 | **8** | 4 | 4 | 2.75 | 8 | 4 | 4.01 |
| V3 | 2 | **4** | **4** | 2.75 | 4 | 2 | 2.01 |
| SCALE | 1 | **2** | 1 | 1.5 | 2 | 2 | 2.01 |

SCALE is the new loop: `Y[i] = a * X[i]`, 6 instructions (load, multiplication, store, 3 of control).

## Part 1. A prediction that fails (5 min)

Objective: the student can tell, in the timeline, an instruction that waits for data from one that waits
for a free port.

### 1.1 The same programs on a real processor (`recap`, `predict-real`)
- **Before**: the times of L0A: 4, 2, 4 and 1. Wrong idea: the chain always decides.
- **To learn**: with limited resources some loops do not change, and others do.
- **How**: predicts with one click which of the four will be slower; the card simulates V3, and the others
  can be simulated from the Program panel.
- **Awareness**: three stay the same; V3, the fastest, doubles its time (1.01 to 2.01). The rule of L0A
  is not wrong: something is missing.

### 1.2 Ready, but waiting (`q-star`, `q-who`)
- **Before**: `·` waits for data (L0A, 3.2).
- **To learn**: `*`: the data are ready and the port is busy.
- **How**: the first stop points at the rows of the ports. In the first iteration of V3, the four loads do not need anything from each other, but start
  in cycles 2, 3, 4 and 5. Looks for the reason in the row of the port P1.
- **Awareness**: closes the part with a row not seen yet, [1,6], that waits first for its data and then for
  a port: says who took it.
- **Terms** (as in Lesson 1): the longest chain of dependences gives only a minimum; the critical path of the
  execution (the timeline) also goes through waits for a port. The recaps (`recap-1`, `summary`) keep them apart.

## Part 2. What each resource can do (5–8 min)

Objective: the student can say how many instructions of each type the processor can start per cycle.

### 2.1 One port, four loads at the same time (`q-port`, `q-pipe`)
- **Before**: a load takes 4 cycles; there is only one port for loads (1.2). Wrong idea: then 4 loads
  take 16 cycles.
- **To learn**: a pipelined port starts one instruction per cycle, although each one takes 4. Its
  capacity does not depend on the latency.
- **How**: finds in the timeline that the four loads are in execution at the same time in P1, and explains it.
- **Awareness**: a case that is not on the screen: 100 loads, the first one in cycle 1, end in cycle 103, not 400.

### 2.2 The width is also a resource (`q-capacity`)
- **Before**: the capacity of a port (2.1).
- **To learn**: the processor dispatches, and retires, at most 4 instructions per cycle.
- **How**: two stops point at the ports and at dispatch and retire in the diagram of the processor, shown
  for the first time.
- **Awareness**: closes the part by writing the capacities: loads and stores, 1; FLOAT, 1; any
  instruction, 4.

## Part 3. Count instead of simulating (8–10 min)

Objective: given the program and the capacities, the student can compute by hand the minimum time that
each resource imposes.

### 3.1 Uses divided by capacity (`q-count`)
- **Before**: the capacities (2.2).
- **To learn**: a resource that must serve 4 instructions and serves 1 per cycle needs 4 cycles per
  iteration, however well they are ordered.
- **How**: counts the instructions of V3 of each type and divides: loads 4/1, FLOAT 4/1, all 11/4.
- **Awareness**: three numbers of their own; the next card uses them.

### 3.2 Two limits, and the largest decides (`q-max`, `q-base`)
- **Before**: the limit of the chain (L0A, 4.5) and that of the resources (3.1).
- **To learn**: minimum time = the largest of both. They are not added: they happen at the same time.
- **How**: from the four numbers of V3 says the time of the iteration (the sum and the mean are the typical
  errors); then computes both limits of Base, the program that did not change in 1.1.
- **Awareness**: V3: 4 per iteration is 2 per operation, the time that L0A could not explain. Base: 4
  against 2, and so it does not notice that the resources are limited.

### 3.3 Close: V2 alone (`q-v2`)
- **Before**: 3.1, 3.2.
- **To learn**: nothing new.
- **How**: computes both limits and the cycles per operation of V2 (8 and 4 per iteration: 4 per
  operation).
- **Awareness**: a new case; the result is the one measured in 1.1.

## Part 4. A method: static analysis (8–10 min)

Objective: the student can apply the five steps of the method, and say whether a given improvement will
make a loop faster.

### 4.1 The five steps (`method`)
- **Before**: everything has been done already, in pieces.
- **To learn**: the order: (1) find the chains between iterations and add their latencies; (2) count the
  uses of each resource and divide by its capacity; (3) take the largest; (4) see who it belongs to:
  only improving that helps; (5) simulate to check.
- **How**: reads the five steps, each one with the numbers of V3 that the student computed.
- **Awareness**: recognizes in the method what they have just done.

### 4.2 The panel that does the sums (`bounds`; optional: `bounds-more`)
- **Before**: the two limits computed by hand (3.1–3.3).
- **To learn**: the names, latency bound and throughput bound, and where the panel shows them.
- **How**: an animation goes over the panel, whose latency bounds were seen in Lesson 1 (`chains-panel`), now complete, and points at their own numbers for V3. The optional `bounds-more` shows only what Lesson 1 did not: the graph options Latencies and Non-cyclic nodes.
- **Awareness**: the panel agrees with the student, and not the other way round.

### 4.3 Is a faster addition worth it? (`q-fast`, `fast-check`)
- **Before**: step 4 of the method. Wrong idea: a faster instruction always helps.
- **To learn**: an improvement helps only until the other limit takes over.
- **How**: predicts the cycles per operation of the four versions with FLOAT.ADD = 1 (without a mark);
  an animation changes the latency and simulates Base, that improves, and V3, that does not.
- **Awareness**: closes the part: their four numbers, in green or red, next to the reasons. Base and V2
  go from 4 to 2; V1 and V3 stay at 2: all four end up limited by the ports.

## Part 5. Your turn: which processor would you buy? (10 min)

Objective: the student finds the bottleneck of a loop, chooses the change that removes it, and predicts
what the next one will be.

### 5.1 Two bottlenecks at the same time (`buy`, `q-next`)
- **Before**: only improving the limiting resource helps (4.1, 4.3).
- **To learn**: if two resources limit equally, improving only one gives nothing; and after removing
  one limit another one appears.
- **How**: for V3 (original latencies), chooses among three purchases: a port for loads, a port for
  FLOAT, or both. One click saves the choice, loads that processor and simulates.
- **Awareness**: one port, either of them: 2.01, nothing. Both: 1.39, and not 1: the student finds who
  limits now (dispatch, 11/4 = 2.75 per iteration). With dispatch and retire 6: 1.01, the time of L0A (only told, in the answer of
  `q-next`).

### 5.2 The proof: a new loop, without help (`scale-predict`, `scale-sim`, `scale-buy`, `scale-new`, `scale-check`)
- **Before**: the whole method.
- **To learn**: nothing new.
- **How**: for SCALE, with the Static Analysis panel hidden, predicts its time (a), and the next card simulates it (b: what limits
  it); chooses which single change helps (c), predicts the new time (d), simulated in the last card.
- **Awareness**: strong: (a) 2, (b) the port of loads and stores, (c) another MEM port, (d) 1.5, because
  the dispatch limits then (6/4). Simulated: 2.01 and 1.51. An extra FLOAT port gives nothing: 2.01.
  Typical error in (a): 1, forgetting the store, or taking only the chain of `i`.

### 5.3 Close (`summary`)
- **Before**: 5.2.
- **To learn**: where the method ends: the limit is a minimum. If the simulation gives more, something
  else is happening (caches, mispredicted branches, a full ROB): the subject of lessons 1 to 4.
- **How**: compares the first prediction of the lesson (1.1) with the last ones (5.2).
- **Awareness**: both answers of the student, side by side: without and with the method.

## Notes

- **A simplification to declare**: INT instructions can use P0, P2 and P3, and P3 is shared with FLOAT.
  By hand, only the resources with one type of instruction are counted; the panel also checks the
  groups of ports (V3: 7 instructions in 3 ports, 2.33). It never decides in this lesson.
- **Programs**: Base, V1, V2 and V3 are those of L0A; SCALE is new.
- **Simulator**: the Static Analysis panel is hidden until 4.2, and again in 5.2 (hidden part `analysis`).
  `timeline:portRows=on` unfolds the rows of the ports in `q-star` and `q-who`, and these two cards are at
  the bottom right, under the details of the timeline, that the student needs.
- **Purchases**: the student chooses, and the card loads a processor prepared in advance (`L2-MEM`,
  `L2-FLOAT`, `L2-both`): editing ports by hand would take time and teach nothing here.

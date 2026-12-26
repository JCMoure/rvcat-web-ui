<script setup>
  // The control flow of a program with labels, drawn on its table of the Program panel: an arrow for
  // each loop, in a strip of its own at the left of the text (one lane for each level of nesting),
  // with a button to fold the loop; the arrow of a forward branch, when its row is pointed; and a
  // light box around each basic block, with another button to fold it. The table marks its rows with data-flow (the index of the
  // instruction, or the number of instructions for the end of the program), and the cells with
  // .flow-cell (the strip), .label-cell and .text-cell.
  import { t } from '@/i18n'
  import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
  import { FLOW_LANE } from '@/controlFlow'

  const props = defineProps({
    flow:    { type: Object, required: true },        // flowOf(...) of controlFlow.js
    rows:    { type: Array,  required: true },        // the rows shown: [{ index, fold (a loop, a block, or null) }]
    table:   { type: Object, default: null },         // the <table>
    pointed: { type: Number, default: -1 },           // the instruction pointed
  })
  const emit = defineEmits(['toggle'])

  const COLORS = ['#1a4fb3', '#e65100', '#2e7d32', '#7b1fa2']
  const color = (depth) => COLORS[depth % COLORS.length]

  const places = ref({ rows: new Map(), left: 0, right: 0, boxLeft: 0, boxRight: 0, height: 0 })
  function measure() {
    const table = props.table
    if (!table) return
    const rows = new Map()
    let left = 0, right = 0, boxLeft = 0, boxRight = 0
    for (const tr of table.querySelectorAll('tr[data-flow]')) {
      const top = table.offsetTop + tr.offsetTop
      rows.set(Number(tr.dataset.flow), { top, bottom: top + tr.offsetHeight, mid: top + tr.offsetHeight / 2 })
      const strip = tr.querySelector('.flow-cell'), text = tr.querySelector('.text-cell')
      if (strip && text) {
        // (the columns can change inside a table of the same size, e.g. with the view perf: all its cells too)
        for (const cell of tr.children) observer?.observe(cell)
        left = table.offsetLeft + strip.offsetLeft
        right = left + strip.offsetWidth
        boxLeft = right
        boxRight = table.offsetLeft + text.offsetLeft + text.offsetWidth
      }
    }
    places.value = { rows, left, right, boxLeft, boxRight, height: table.offsetTop + table.offsetHeight }
  }
  let observer = null
  onMounted(() => {
    observer = new ResizeObserver(measure)
    watch(() => props.table, (el) => { observer.disconnect(); if (el) observer.observe(el); measure() }, { immediate: true })
  })
  onUnmounted(() => observer?.disconnect())
  watch(() => [props.flow, props.rows], () => nextTick(measure), { deep: true })

  // The row that shows an instruction: its own one, or the one of the folded loop or block that contains it
  const shownAt = computed(() => {
    const at = new Map()
    for (const r of props.rows) for (let i = r.index; i <= (r.fold?.last ?? r.index); i++) at.set(i, r)
    return at
  })
  const rowPlace = (i) => places.value.rows.get(shownAt.value.get(i)?.index ?? i)

  const bracket = (x, from, to, edge) => {
    const s = to > from ? 4 : -4
    return `M ${edge} ${from} H ${x + 4} Q ${x} ${from} ${x} ${from + s} V ${to - s} Q ${x} ${to} ${x + 4} ${to} H ${edge - 4}`
  }
  const head = (edge, y) => `M ${edge} ${y} l -6 -4 v 8 z`

  const loops = computed(() => {
    const p = places.value
    return props.flow.loops.map(l => {
      const row = shownAt.value.get(l.first)
      const folded = row?.fold === l
      const hidden = !row || (row.fold && !row.fold.block && !folded)                       // (inside another folded loop)
      const a = rowPlace(l.first), b = rowPlace(l.last)
      if (hidden || !a || !b) return null
      if (a === b && !folded) return null
      const x = p.left + 7 + l.depth * FLOW_LANE
      const at = folded ? a.mid : (a.mid + b.mid) / 2
      return { ...l, folded, x, color: color(l.depth), edge: p.right - 2, y: a.mid + (folded ? 0 : 3), from: b.mid - 3, at,
               strong: props.pointed === l.last }
    }).filter(Boolean)
  })

  // the arrow of the forward branch pointed
  const forward = computed(() => {
    const r = props.flow.rows[props.pointed], p = places.value
    if (!r || r.to === null || r.to <= r.index || (shownAt.value.get(r.index)?.fold && !shownAt.value.get(r.index).fold.block)) return null
    const a = rowPlace(r.index), b = rowPlace(r.to)
    return a && b && a !== b ? { d: bracket(p.right - 11, a.mid + 3, b.mid - 3, p.right - 2), head: head(p.right - 2, b.mid - 3) } : null
  })

  const boxes = computed(() => {
    const p = places.value, out = []
    for (const r of props.rows) {
      const place = p.rows.get(r.index)
      if (!place) continue
      const lead = props.flow.rows[r.index].lead || r.fold || out.at(-1)?.fold
      if (lead || !out.length) out.push({ top: place.top, bottom: place.bottom, fold: !!r.fold, first: r.index })
      else out.at(-1).bottom = place.bottom
    }
    for (const b of out) b.part = props.flow.blocks.find(x => x.first === b.first) ?? null      // (null: it cannot be folded)
    for (const r of props.rows) if (r.fold && !r.fold.block) out.find(b => b.first === r.index).part = null
    return out
  })
</script>

<template>
  <div class="flow-overlay">
    <div v-for="(b, k) in boxes" :key="'b' + k" class="flow-box"
         :style="{ left: `${places.boxLeft + 1}px`, width: `${places.boxRight - places.boxLeft - 3}px`, top: `${b.top + 1.5}px`, height: `${b.bottom - b.top - 3}px` }"></div>
    <svg class="flow-arrows" :width="places.right" :height="places.height">
      <g v-for="l in loops" :key="l.first" :stroke="l.color" :fill="l.color" class="flow-loop">
        <template v-if="!l.folded">
          <path :d="bracket(l.x, l.from, l.y, l.edge)" fill="none" :stroke-width="l.strong ? 3.5 : 2" />
          <path :d="head(l.edge, l.y)" stroke="none" />
        </template>
      </g>
      <g v-if="forward" id="flow-forward" stroke="#c62828" fill="#c62828">
        <path :d="forward.d" fill="none" stroke-width="2" stroke-dasharray="4 3" />
        <path :d="forward.head" stroke="none" />
      </g>
    </svg>
    <button v-for="l in loops" :key="'f' + l.first" class="flow-fold" :data-loop="l.first"
            :style="{ left: `${l.x - 5.5}px`, top: `${l.at - 5.5}px`, color: l.color, borderColor: l.color }"
            :title="l.folded ? t('Unfold the loop') : t('Fold the loop (only in this table: the simulation is the same)')"
            @click.stop="emit('toggle', l)">{{ l.folded ? '+' : '−' }}</button>
    <template v-for="b in boxes" :key="'g' + b.first">
      <button v-if="b.part" class="flow-fold flow-fold-block" :data-block="b.first"
              :style="{ left: `${places.boxRight - 16}px`, top: `${b.top + 4}px` }"
              :title="b.fold ? t('Unfold the block') : t('Fold the basic block (only in this table: the simulation is the same)')"
              @click.stop="emit('toggle', b.part)">{{ b.fold ? '+' : '−' }}</button>
    </template>
  </div>
</template>

<style scoped>
  .flow-overlay { position: absolute; left: 0; top: 0; width: 0; height: 0; }
  .flow-arrows { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
  .flow-box { position: absolute; box-sizing: border-box; border: 1.5px solid #6f8db5; border-radius: 5px; pointer-events: none; }
  .flow-fold {
    position: absolute; width: 11px; height: 11px; line-height: 8px; padding: 0; box-sizing: border-box; text-align: center;
    font-family: monospace; font-size: 10px; border: 1px solid; border-radius: 3px; background: white; cursor: pointer;
  }
  .flow-fold-block { color: #6f8db5; border-color: #6f8db5; }
  .flow-fold-block:hover { color: white; background: #6f8db5; }
</style>

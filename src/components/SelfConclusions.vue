<script setup>
  // The conclusions of the student, before the ones of the lesson (src/selfCheck.js): write them (or
  // not), compare them idea by idea, and then the card shows the conclusions of the lesson.
  // Not writing them: the first time, a warning (why trying to remember helps, with studies) and two
  // buttons. If the student still does not write them, it is not shown again in that lesson and version;
  // in another lesson, or in a new version of RVCAT, a shorter one; after a second "no", never again.
  import { ref, computed, nextTick, inject } from 'vue'
  import { RVCAT_VERSION } from '@/common'
  import { t } from '@/i18n'
  import { sentences, allMarked, countLevel, markComplete, marksForRecord } from '@/selfCheck'

  const props = defineProps({
    check:     { type: Object, required: true },
    state:     { type: Object, default: () => ({}) },
    rt:        { type: Function, required: true },     // text of the card -> HTML in the language
    recording: { type: Boolean, default: false },      // the record of the lesson is on
  })
  const emit = defineEmits(['change', 'event'])
  const change = (data) => emit('change', { ...props.state, ...data })

  const draft   = computed({ get: () => props.state.draft ?? '', set: (v) => change({ draft: v }) })
  const ideas   = computed(() => props.check.ideas ?? [])
  const phrases = computed(() => sentences(props.state.text))
  const marks   = computed(() => props.state.marks ?? [])
  const canClose = computed(() => sentences(draft.value).length > 0)
  const rootEl = ref(null)

  function closeText() {
    const text = draft.value.trim()
    change({ text, draft: '', marks: [] })
    emit('event', { step: 'text', text })
    nextTick(() => rootEl.value?.querySelector('.self-level')?.focus({ preventScroll: true }))
  }
  function skip() {
    if (shownLevel) {                  // the decision after a warning: { n: warnings refused, lesson, version }
      try { localStorage.setItem(SKIP_DECIDED, JSON.stringify({ n: shownLevel, lesson: lessonId(), version: RVCAT_VERSION })) } catch { /* not stored */ }
    }
    warning.value = 0
    change({ skipped: true })
    emit('event', { step: 'skip' })
  }
  const SKIP_DECIDED = 'selfCheckSkipDecided'
  const simState = inject('simulationState', null)
  const lessonId = () => simState?.lesson?.id ?? null
  const warning = ref(0)               // 0: none; 1: the first warning; 2: the shorter one
  let shownLevel = 0                   // (in this card, once: "I will try" and then not writing goes on)
  function decision() {
    try { const v = JSON.parse(localStorage.getItem(SKIP_DECIDED)); return v && typeof v === 'object' ? v : null } catch { return null }
  }
  function askSkip() {
    const d = decision()
    let level = 1
    if (shownLevel || (d && (d.n >= 2 || (d.lesson === lessonId() && d.version === RVCAT_VERSION)))) level = 0
    else if (d) level = 2
    if (!level) { skip(); return }
    warning.value = level
    shownLevel = level
  }
  function tryAgain() {
    warning.value = 0
    nextTick(() => rootEl.value?.querySelector('#self-check-text')?.focus({ preventScroll: true }))
  }
  const STUDIES = ['10.1111/j.1467-9280.2006.01693.x', '10.1126/science.1199327', '10.1177/1529100612453266']
  const studies = STUDIES.map((d, i) => `<a href="https://doi.org/${d}" target="_blank" rel="noopener">${i + 1}</a>`).join(', ')

  // the idea that waits for its sentence
  const waiting = computed(() => marks.value.findIndex(m => m && !markComplete(m)))
  function mark(k, level) {
    const list = ideas.value.map((_, i) => marks.value[i] ?? null)
    // (only one idea waits at a time; with only one sentence in the text, there is nothing to choose)
    if (waiting.value >= 0 && waiting.value !== k) list[waiting.value] = null
    list[k] = level === 'no' ? { level } : { level, phrase: list[k]?.phrase ?? (phrases.value.length === 1 ? 0 : null) }
    change({ marks: list })
  }
  function choosePhrase(i) {
    if (waiting.value < 0) return
    change({ marks: marks.value.map((m, k) => (k === waiting.value ? { ...m, phrase: i } : m)) })
  }
  const complete = computed(() => allMarked(marks.value, ideas.value.length))
  function finish() {
    change({ done: true })
    emit('event', { step: 'marks', marks: marksForRecord(marks.value, props.state.text) })
  }
  const LEVELS = computed(() => [['yes', '✓ ' + t('It is there')], ['part', '≈ ' + t('In part')], ['no', '✗ ' + t('It is not')]])
  const levelText = (m) => LEVELS.value.find(([l]) => l === m?.level)?.[1] ?? ''
</script>

<template>
  <div class="self-check" id="self-check" ref="rootEl">
    <!-- 1. The text of the student -->
    <template v-if="!state.text && !state.skipped">
      <div class="step-description" v-html="rt(check.prompt)"></div>
      <textarea id="self-check-text" v-model="draft" rows="6" maxlength="3000" :aria-label="t('Your conclusions')"
                :placeholder="t('Your conclusions, in your own words')" @keydown.stop></textarea>
      <p class="self-note">{{ recording ? t('When you go on, the text is closed, and it is kept in the record of the lesson, for your teacher.')
                                        : t('When you go on, the text is closed. It stays in this browser: nobody else sees it.') }}</p>
      <div v-if="warning" class="self-warning" id="self-check-warning" role="alertdialog">
        <div class="self-warning-title">{{ t('Sure? Those two minutes pay off the most.') }}</div>
        <p v-if="warning === 2" v-html="t('Trying to remember and sum up, even if it comes out half right, is what fixes best what you have learned ({refs}).', { refs: studies })"></p>
        <p v-else v-html="t('Trying to remember and sum up in your own words, even if it comes out half right, is one of the things that help learning the most: it fixes what you know and shows you what you do not know yet. Rereading the right answer gives the feeling of knowing it, but it is forgotten sooner. Many studies on how the brain learns say so ({refs}).', { refs: studies })"></p>
        <p v-if="warning === 1">{{ recording ? t('It does not have to be right: it is for you.') : t('It does not have to be right: nobody else will read it.') }}</p>
        <div class="self-actions">
          <button class="tutorial-btn tutorial-btn-primary" id="self-check-try" data-track="self-check-try" @click="tryAgain">{{ t('OK, I will try') }}</button>
          <button class="tutorial-btn" id="self-check-skip-sure" data-track="self-check-skip-sure" @click="skip">{{ t('See the conclusions') }}</button>
        </div>
      </div>
      <div v-else class="self-actions">
        <button class="tutorial-btn" id="self-check-skip" data-track="self-check-skip" @click="askSkip">{{ t('I prefer not to write them') }}</button>
        <button class="tutorial-btn tutorial-btn-primary" id="self-check-close" data-track="self-check-close" :disabled="!canClose" @click="closeText">{{ t('Compare them with the ones of the lesson') }}</button>
      </div>
    </template>

    <!-- 2. The comparison, idea by idea -->
    <template v-else-if="state.text && !state.done">
      <div class="self-title">{{ t('Your text') }}</div>
      <div class="self-text" id="self-check-phrases" :class="{ asking: waiting >= 0 }">
        <button v-for="(p, i) in phrases" :key="i" class="self-phrase" :data-track="`self-phrase-${i}`" :disabled="waiting < 0" @click="choosePhrase(i)">{{ p }}</button>
      </div>
      <div class="self-title">{{ t('Is each idea of the lesson in your text?') }}</div>
      <ol class="self-ideas">
        <li v-for="(idea, k) in ideas" :key="k" :class="{ now: waiting === k }">
          <div v-html="rt(idea)"></div>
          <div class="self-levels">
            <button v-for="[level, label] in LEVELS" :key="level" class="self-level" :class="[level, { chosen: marks[k]?.level === level }]"
                    :id="`self-check-${k}-${level}`" :data-track="`self-check-${k}-${level}`" :aria-pressed="marks[k]?.level === level" @click="mark(k, level)">{{ label }}</button>
          </div>
          <div v-if="waiting === k" class="self-ask" role="status">👆 {{ t('Click the sentence of your text that says it. If you find none, it is not there.') }}</div>
          <div v-else-if="Number.isInteger(marks[k]?.phrase)" class="self-quote">«{{ phrases[marks[k].phrase] }}»</div>
        </li>
      </ol>
      <div class="self-actions">
        <button class="tutorial-btn tutorial-btn-primary" id="self-check-finish" data-track="self-check-finish" :disabled="!complete" @click="finish">{{ t('See the conclusions of the lesson') }}</button>
      </div>
    </template>

    <!-- 3. With the conclusions of the lesson: the own ones, folded -->
    <details v-else-if="state.done" class="self-done" id="self-check-done">
      <summary>{{ t('Your conclusions: {yes} of {n} ideas, and {part} in part', { yes: countLevel(marks, 'yes'), n: ideas.length, part: countLevel(marks, 'part') }) }}</summary>
      <p class="self-own">{{ state.text }}</p>
      <ul><li v-for="(idea, k) in ideas" :key="k"><b>{{ levelText(marks[k]) }}:</b> <span v-html="rt(idea)"></span></li></ul>
    </details>
  </div>
</template>

<style scoped>
  .self-check { text-align: left; }
  #self-check-text { width: 100%; box-sizing: border-box; font: inherit; font-size: 1.02rem; padding: 8px; border: 1px solid #b0a060; border-radius: 6px; resize: vertical; }
  .self-note { margin: 4px 0 8px; color: #666; font-size: 0.88rem; }
  .self-actions { display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; margin: 8px 0; }
  .self-title { font-weight: 700; margin: 8px 0 4px; }
  .self-warning { margin: 8px 0; padding: 8px 12px; background: #fff8e1; border: 2px solid #ff9800; border-radius: 8px; }
  .self-warning-title { font-weight: 700; color: #8a4f00; margin-bottom: 4px; }
  .self-warning p { margin: 4px 0; }
  .self-warning a { color: #1565c0; }
  .self-text { padding: 8px 10px; background: white; border: 2px solid #ddd; border-radius: 6px; max-height: 26vh; overflow-y: auto; }
  .self-text.asking { border-color: #ff9800; }
  .self-phrase { display: inline; font: inherit; text-align: left; background: none; border: none; border-radius: 4px; padding: 1px 3px; color: #222; cursor: default; }
  .asking .self-phrase { cursor: pointer; background: #fff3d6; margin: 1px; }
  .asking .self-phrase:hover, .asking .self-phrase:focus-visible { background: #ffd180; outline: none; }
  .self-ideas { margin: 0; padding-left: 1.4em; }
  .self-ideas li { margin-bottom: 8px; padding: 4px 6px; border-radius: 6px; }
  .self-ideas li.now { background: #fff3d6; }
  .self-levels { display: flex; gap: 8px; margin-top: 4px; flex-wrap: wrap; }
  .self-level { font: inherit; font-size: 0.92rem; padding: 3px 12px; border: 1.5px solid #9db8e8; border-radius: 14px; background: white; color: #1a4fb3; cursor: pointer; }
  .self-level:hover, .self-level:focus-visible { background: #e8f0ff; }
  .self-level.chosen { color: white; }
  .self-level.yes.chosen { background: #2e7d32; border-color: #2e7d32; }
  .self-level.part.chosen { background: #b26a00; border-color: #b26a00; }
  .self-level.no.chosen { background: #8e1b1b; border-color: #8e1b1b; }
  .self-ask { margin-top: 4px; color: #8a4f00; font-size: 0.92rem; }
  .self-quote { margin-top: 4px; color: #555; font-style: italic; font-size: 0.92rem; }
  .self-done { margin: 10px 0; padding: 6px 10px; background: white; border: 1px solid #e0cf8a; border-radius: 6px; }
  .self-done summary { cursor: pointer; font-weight: 600; }
  .self-own { white-space: pre-wrap; margin: 6px 0; }
  .self-done ul { margin: 0; padding-left: 1.2em; }
</style>

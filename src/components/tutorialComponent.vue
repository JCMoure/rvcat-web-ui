<template>
  <div class="tutorial-system">
    <!-- A demo running: a shield (the student does not act meanwhile), the large cursor, its caption, Stop -->
    <Teleport to="body">
      <template v-if="demo.running">
        <div class="demo-shield" @pointerdown.prevent.stop @click.prevent.stop></div>
        <div class="demo-cursor" :class="{ pressing: demo.pressing }" :style="{ left: demo.x + 'px', top: demo.y + 'px' }">
          <svg viewBox="0 0 32 32" width="46" height="46"><path d="M5 2 L5 26 L11 20 L15 29 L19 27 L15 18 L23 18 Z" fill="#fff" stroke="#1a1a1a" stroke-width="2" stroke-linejoin="round"/></svg>
          <span class="demo-ripple"></span>
        </div>
        <div v-if="demo.caption" class="demo-caption" :style="demoCaptionStyle" v-html="demo.caption"></div>
        <button class="demo-stop" id="tutorial-demo-stop" @click="stopDemo">⏹ {{ t('Stop the animation') }}</button>
      </template>
    </Teleport>
    <!-- The guide of the card ("guide"): what to look at in the simulator, stop by stop -->
    <Teleport to="body">
      <!-- (style "guide": also the card itself, and the simulator stays dark while the cards change it) -->
      <div v-if="asGuide && isActive && !guidePhase && !simulationAwaited" class="guide-veil"></div>
      <CardGuide v-if="guidePhase" :key="asGuide ? currentStep.id : guiding" :phase="guidePhase" :from="guideFrom" :total="guideTotal"
                 :class="{ 'guide-replay': simState.lesson?.replay }"
                 :stops="guidePhase === 'card' ? [cardStop] : currentStep[guiding].stops" :title="asGuide ? rt(currentStep.title) : ''" :back="asGuide && canGoBack"
                 :rt="rtg" :run="runCardActions" :intro="guiding === 'doneGuide' ? (isQuestionStep ? t('✓ Correct!') : chosenReply) : ''"
                 @done="endGuide" @back="guideBack" @event="e => logRecord('guide', { ...e, ...(guiding === 'doneGuide' ? { after: true } : {}) })">
        <template #card>
          <div v-if="currentStep.choices?.length" class="guide-choices" id="tutorial-choices">
            <button v-for="(c, k) in currentStep.choices" :key="k" class="guide-choice" :id="`tutorial-choice-${k}`" :class="{ chosen: taskState.choice === k }"
                    :disabled="choosing || (choiceFinal && taskState.choice !== undefined)" @click="choose(k)"><span v-html="rt(c.label)"></span></button>
          </div>
          <div v-if="guidePhase === 'card' && (chosenReply || (currentStep.doneDescription && validationMet && choiceMade))" class="guide-done">
            <b v-if="chosenReply" id="tutorial-choice-reply" v-html="chosenReply"></b>
            <div v-if="currentStep.doneDescription && validationMet && choiceMade" v-html="rtg(currentStep.doneDescription)"></div>
          </div>
          <button v-if="guidePhase === 'card' && choiceMade && ((currentStep.guide && taskState.guideDone) || (currentStep.doneGuide && taskState.doneGuideDone))" class="guide-again" id="tutorial-guide-again"
                  :disabled="actionsRunning" @click="guideAgain">{{ guideAgainLabel }}</button>
        </template>
        <template #buttons>
          <span v-if="actionsRunning">⏳</span>
          <!-- (a question waits for its answer: without a button to go on) -->
          <template v-else-if="choiceMade">
            <button v-for="target in successorSteps" :key="target.id" class="guide-next" data-track="tutorial-next" :disabled="!canProceed" @click="nextStep(target.id)"><span v-html="rt(target.label)"></span></button>
            <button v-if="!successorSteps.length" class="guide-next" data-track="tutorial-finish" :disabled="!canProceed" @click="completeTutorial">{{ t('Finish') }}</button>
          </template>
          <button v-if="!simState.lesson || previewMode" class="guide-back" :title="t('Close tutorial, but can be resumed later')" @click="closeTutorial">&times;</button>
        </template>
      </CardGuide>
    </Teleport>
    <!-- A stop of the card at an access of the Cache panel ("cacheStop"): a message to read before going on -->
    <Teleport to="body">
      <div v-if="cacheStopShown" class="cache-stop-backdrop" @click.self="flashCacheStop">
        <div class="cache-stop" id="tutorial-cache-stop" role="dialog">
          <div v-if="currentStep?.cacheStop?.title" class="cache-stop-title">{{ localized(currentStep.cacheStop.title) }}</div>
          <div class="cache-stop-text" v-html="rtg(currentStep?.cacheStop?.text)"></div>
          <button class="tutorial-btn tutorial-btn-primary" id="tutorial-cache-stop-ok" data-track="tutorial-cache-stop-ok" @click="closeCacheStop()">{{ t('Understood') }}</button>
        </div>
      </div>
    </Teleport>
    <!-- Tutorial Overlay for Steps -->
    <div v-if="currentTutorial && isActive && !isQuestionStep" class="tutorial-overlay"
         :class="{ 'overlay-takeaway': isTakeaway && !exploring && !demo.running }">
      <div v-if="exploring && !cacheStopShown" class="explore-done" :class="{ compact: exploreCompact, 'explore-intro': exploreIntro, 'explore-moving': exploreMoving }" :style="explorePlace">
        <div v-if="exploreHint" class="explore-hint">
          <button class="explore-hint-close" data-track="explore-hint-close" @click="exploreHint = false" :title="t('Close')">✕</button>
          <div v-if="currentStep?.exploreHint" class="explore-hint-text" v-html="rtg(currentStep.exploreHint)"></div>
          <div v-else>{{ t('Explore the simulator freely. When you are done, close this window and click ✔ Continue to go on with the lesson.') }}</div>
        </div>
        <button v-if="!exploreHint" class="explore-done-btn" id="tutorial-explore-done" @click="exploreDoneClick" @pointerdown="exploreDragStart"
                :title="t('Show the tutorial card again (drag it to move it)')">✔ {{ t('Continue') }}</button>
      </div>
      <div v-if="placing" class="tutorial-acting">⏳ {{ t('The tutorial is acting on the simulator…') }}</div>
      <!-- Tooltip -->
      <div v-if="!asGuide" class="tutorial-tooltip" ref="contentRef"
        :class="{ 'tooltip-hidden': measuring || placing || exploring || guiding || doneGuideDue || demo.running, 'card-takeaway': isTakeaway, 'card-big': isBig, 'card-flat': currentStep?.position === 'under-timeline' }"
        :style="tooltipStyle">
        <div class="tutorial-header" ref="headerRef">
          <span v-if="isTakeaway" class="takeaway-badge">★ {{ t('Takeaway') }}</span>
          <h3 v-html="rt(currentStep?.title)"></h3>
          <span v-if="previewMode" class="preview-badge" :title="t('Preview from the tutorial editor: closing it returns to the editor')">PREVIEW</span>
          <button :title="previewMode ? t('End preview and return to the tutorial editor') : t('Close tutorial, but can be resumed later')"
          class="tutorial-close" @click="closeTutorial">&times;</button>
        </div>
        <div class="tutorial-content">
          <!-- the conclusions of the student first ("selfCheck"), and then the ones of the lesson -->
          <div v-if="!selfCheckDue" class="step-description" v-html="rtg(currentStep?.description)"></div>
          <SelfConclusions v-if="currentStep?.selfCheck && !simState.lesson?.replay" :key="currentStep.id" :check="currentStep.selfCheck" :state="taskState.own ?? {}"
                           :rt="rt" :recording="lessonLog.active" @change="own => setTask(currentStep.id, { own })" @event="e => logRecord('conclusions', e)" />
          <!-- what the student must still do (e.g. click a button): only while the validation is not met -->
          <div v-if="currentStep?.todoDescription && !validationMet && !taskState.solved" class="step-description step-todo-description"
               v-html="rtg(currentStep.todoDescription)"></div>
          <!-- second part of the card, shown when its validation is met (e.g. the results of the simulation) -->
          <!-- a demo of the card ("demo"): an animation on the simulator, with a large cursor -->
          <button v-if="(currentStep?.guide && taskState.guideDone) || (currentStep?.doneGuide && taskState.doneGuideDone)" class="tutorial-btn card-demo" id="tutorial-guide-again" @click="guideAgain">{{ guideAgainLabel }}</button>
          <button v-if="currentStep?.demo && !currentStep.choices?.length" class="tutorial-btn card-demo" id="tutorial-demo" :disabled="demo.running" @click="startDemo">🎬 {{ rt(currentStep.demo.label) }}</button>
          <!-- the contents of the lesson ("contents"): its parts, one after the other -->
          <ol v-if="contents" class="card-contents" id="tutorial-contents">
            <li v-for="(p, k) in contents.parts" :key="k" :class="{ done: p.done, now: k === contents.next }">
              <button class="tutorial-btn card-part" :id="`tutorial-part-${k}`" :disabled="!p.done && k !== contents.next" @click="startPart(k)"
                      :title="p.done ? t('Part done: click to review it') : k === contents.next ? t('Start this part') : t('Do the parts in order: first the previous ones')">
                <span class="card-part-mark">{{ p.done ? '✓' : k + 1 }}</span>
                <span class="card-part-text"><span v-html="rt(p.label)"></span><span v-if="p.minutes" class="card-part-time"> · {{ t('approx. {m} minutes', { m: p.minutes }) }}</span></span>
              </button>
            </li>
            <li v-if="contents.back" class="card-contents-end">
              <button class="tutorial-btn" id="tutorial-contents-back" @click="backFromContents"
                      :title="t('Go back to the card you left to see the contents')">↩ {{ t('Back to: {c}', { c: plain(rt(contents.back.title)) }) }}</button>
            </li>
            <li v-if="contents.end" class="card-contents-end">
              <button class="tutorial-btn tutorial-btn-primary" id="tutorial-contents-end" @click="startPart('end')"><span v-html="rt(contents.endLabel ?? contents.end.title)"></span></button>
            </li>
          </ol>
          <!-- a choice of the card ("choices"): each button runs its actions; the card needs one.
               With replies (a one-click prediction), the choice is final and its reply is shown -->
          <div v-if="currentStep?.choices?.length" class="card-choices" id="tutorial-choices">
            <button v-for="(c, k) in currentStep.choices" :key="k" class="tutorial-btn card-choice" :id="`tutorial-choice-${k}`"
                    :class="{ chosen: taskState.choice === k }" :title="plain(rt(c.title)) || ''"
                    :disabled="choosing || (choiceFinal && taskState.choice !== undefined)" @click="choose(k)">
              {{ taskState.choice === k ? '✓ ' : '' }}<span v-html="rt(c.label)"></span>
            </button>
            <span v-if="chosenReply" class="step-choice-reply" id="tutorial-choice-reply" v-html="chosenReply"></span>
          </div>
          <div v-if="currentStep?.doneDescription && validationMet && choiceMade" class="step-description step-done-description"
               v-html="rtg(currentStep.doneDescription)"></div>
          <!-- in a card with choices, its demo comes after the choice (e.g. it shows the answer of a prediction) -->
          <button v-if="currentStep?.demo && currentStep.choices?.length && choiceMade" class="tutorial-btn card-demo" id="tutorial-demo"
                  :disabled="demo.running" @click="startDemo">🎬 {{ rt(currentStep.demo.label) }}</button>
          <div v-if="actionsRunning" class="tutorial-running">⏳ {{ t('The tutorial is acting on the simulator…') }}</div>

          <!-- Prediction: written before simulating, compared with the result of the next simulation -->
          <div v-if="currentStep?.type === 'predict' && validationMet" class="task-box" id="tutorial-predict">
            <div class="task-row">
              <label for="tutorial-prediction">{{ t('Your prediction:') }}</label>
              <input id="tutorial-prediction" v-model="predictionInput" type="text" inputmode="decimal"
                     :disabled="!!taskState.result" @keyup.enter="savePrediction" />
              <span v-if="currentStep.predictUnit">{{ localized(currentStep.predictUnit) }}</span>
              <button class="tutorial-btn" :disabled="!!taskState.result || !validPrediction" @click="savePrediction">{{ t('Save') }}</button>
            </div>
            <div v-if="taskState.prediction !== undefined && !taskState.result" class="task-status">
              {{ t('Prediction {p} saved: now run the simulation.', { p: taskState.prediction }) }}
            </div>
            <div v-if="taskState.result?.skipped" class="task-status">{{ t('Skipped by the author (Jump to)') }}</div>
            <div v-else-if="taskState.result" class="task-status" :class="{ 'task-ok': taskState.result.good === true, 'task-far': taskState.result.good === false }">
              {{ t('Prediction {p} · simulated {a} (difference {d})', { p: taskState.prediction, a: formatNumber(taskState.result.actual), d: formatNumber(taskState.result.actual - taskState.prediction) }) }}{{
                taskState.result.good === null ? '' : taskState.result.good ? ' · ' + t('good prediction') : ' · ' + t('far from the result') }}
            </div>
            <div v-if="taskState.result && predictComment" class="task-comment" v-html="predictComment"></div>
            <!-- explanation of the result, whatever the prediction was -->
            <div v-if="taskState.result && currentStep.resultDescription" class="step-description step-result-description"
                 v-html="rtg(currentStep.resultDescription)"></div>
          </div>

          <!-- Goal: a condition on the results, checked after every simulation -->
          <div v-if="currentStep?.type === 'goal'" class="task-box" id="tutorial-goal">
            <div class="task-row"><b>{{ t('Goal:') }}</b> <code>{{ currentStep.goal }}</code>
              <span v-if="currentStep.program">&nbsp;{{ t('with program') }} <b class="prog">{{ currentStep.program }}</b></span></div>
            <div v-if="(currentStep.allow ?? []).length" class="task-row task-allow">
              {{ t('Allowed now:') }} {{ currentStep.allow.join(', ') }}</div>
            <div v-if="taskState.last" class="task-status" :class="taskState.last.ok ? 'task-ok' : 'task-far'">
              {{ t('Last simulation:') }} {{ taskState.last.ok ? '✓ ' + t('achieved') : '✗ ' + t('not yet') }}
              <span v-if="taskState.last.message"> · {{ taskState.last.message }}</span>
              <span v-for="(v, name) in taskState.last.values" :key="name"> · {{ name }} = {{ formatNumber(v) }}</span>
            </div>
            <div v-else class="task-status">{{ t('Run a simulation to check the goal.') }}</div>
            <div v-if="taskState.done && currentStep.best" class="task-status task-ok">
              {{ t('Best') }} {{ currentStep.best }}: {{ formatNumber(taskState.best) }}</div>
          </div>
          <div v-if="currentStep?.image" class="step-image"
            @click="openLightbox(currentStep.image)">
            <img :src="currentStep.image" alt="Step image">
            <span class="image-hint">{{ t('Click to enlarge') }}</span>
          </div>
          <div class="tutorial-actions">
            <button v-if="!onContents" @click="previousStep" :disabled="!canGoBack" data-track="tutorial-previous"
               :title="t('Go to previous step on the tutorial')"
               class="tutorial-btn">
              {{ t('Previous') }}
            </button>
            <span class="tutorial-progress"
                  :title="isBranchingTutorial ? t('This tutorial lets you choose the level of detail: not all cards are visited') : ''">
              <template v-if="isBranchingTutorial">{{ t('Card {n}', { n: cardNumber }) }}</template>
              <template v-else>{{ stepIndex + 1 }} / {{ currentTutorial.steps.length }}</template>
            </span>
            <button v-if="showMeActions.length && !taskAccomplished && showMeReady" @click="runShowMe" :disabled="actionsRunning"
                    id="tutorial-show-me" class="tutorial-btn tutorial-btn-showme"
                    :title="t('Let the tutorial do it on the simulator (you can also do it yourself)')">
              ▶ {{ t('Show me') }}
            </button>
            <button v-if="currentStep?.explore" @click="startExplore" id="tutorial-explore"
                    :class="['tutorial-btn', 'tutorial-btn-explore', { 'explore-needed': exploreNeeded }]"
                    :title="t('Hide this card to explore the simulator; a button at the bottom right brings it back')">
              🔍 {{ t('Explore') }}
            </button>
            <button v-for="target in (contents ? [] : successorSteps)" :key="target.id" data-track="tutorial-next"
                    @click="nextStep(target.id)"
                    :title="target.id === 'end' ? t('Finish tutorial') : t('Continue to {title}', { title: plain(rt(target.title)) })"
                    :disabled="!canProceed"
                    :class="['tutorial-btn', canProceed ? 'tutorial-btn-primary' : 'tutorial-btn-disabled']">
              <span v-html="rt(target.label)"></span>
            </button>
            <button v-if="successorSteps.length === 0 && !contents" data-track="tutorial-finish"
                    @click="completeTutorial"
                    :title="t('Finish tutorial; disabled if an action must be done first')"
                    :disabled="!canProceed"
                    :class="['tutorial-btn', canProceed ? 'tutorial-btn-primary' : 'tutorial-btn-disabled']">
              {{ t('Finish') }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Question Overlay (centered like tutorial editor) -->
    <!-- a question with "position": "right" is a panel at the right that does not cover the simulator
         (e.g. to answer it looking at the timeline); otherwise it is a dialog over a dark background -->
    <!-- (a question with a "guide" comes after its stops) -->
    <div v-if="currentTutorial && isActive && isQuestionStep" v-show="!guiding && !questionGuideDue" class="question-overlay"
         :class="{ 'question-side': sideQuestion, 'question-side-left': currentStep?.position === 'left',
                   'question-side-bottom': currentStep?.position === 'bottom-right' }">
      <div class="question-panel" :class="{ 'question-measuring': !questionFit }" ref="questionPanelRef" :style="questionStyle" @pointerdown="pinQuestionToResize">
        <button @click="closeTutorial" class="question-close" data-track="tutorial-close">&times;</button>

        <div class="question-header" @pointerdown="startQuestionDrag" :title="t('Drag to move the window')">
          <span class="question-badge">{{ t('Question {n}', { n: cardNumber }) }}</span>
          <span v-if="previewMode" class="preview-badge">PREVIEW</span>
          <h2 v-html="rt(currentStep?.title)"></h2>
        </div>

        <div class="question-body">
          <div class="question-text" v-html="rtg(currentStep?.questionText)"></div>
          <button v-if="(currentStep?.guide && taskState.guideDone) || (currentStep?.doneGuide && taskState.doneGuideDone)" class="tutorial-btn card-demo" id="question-guide-again" data-track="guide-again" @click="guideAgain">{{ guideAgainLabel }}</button>

          <div v-if="currentStep?.image" class="question-image" @click="openLightbox(currentStep.image)">
            <img :src="currentStep.image" alt="Question image">
            <span class="image-hint">{{ t('Click to enlarge') }}</span>
          </div>

          <!-- (not when the numbers are already written: copied from another question, prefillFrom) -->
          <div v-if="!(isMultiNumeric && currentStep.prefillFrom)" class="question-mode-info">
            <span v-if="currentStep?.answerMode === 'single'">{{ t('Select ONE correct answer') }}</span>
            <span v-else-if="isNumericQuestion">{{ t('Write a number') }}</span>
            <span v-else-if="isMultiNumeric">{{ t('Write the numbers') }}</span>
            <span v-else>{{ t('Select ALL correct answers') }}</span>
          </div>

          <div v-if="isNumericQuestion" class="numeric-answer">
            <input v-model="numericAnswer" type="text" inputmode="decimal" id="tutorial-numeric-answer"
                   :disabled="questionAnswered" @keyup.enter="submitAnswer"
                   :placeholder="t('your answer')" />
            <span v-if="currentStep?.numericUnit" class="numeric-unit">{{ localized(currentStep.numericUnit) }}</span>
            <div v-if="questionAnswered"
                 :class="['answer-feedback', isQuestionCorrect ? 'feedback-correct' : 'feedback-wrong']"
                 v-html="rtg(isQuestionCorrect ? (numericClose ? currentStep.numericClose : currentStep.numericCorrect) : currentStep.numericWrong)">
            </div>
          </div>

          <!-- several numbers (answerMode "numbers"): one input per field, each one checked -->
          <div v-else-if="isMultiNumeric" class="numeric-answer numeric-fields">
            <div v-for="(field, k) in currentStep.numericFields" :key="k" class="numeric-field">
              <div class="numeric-field-row">
                <label :for="`tutorial-numeric-answer-${k}`" class="numeric-label" v-html="rt(field.label)"></label>
                <input v-model="numericAnswers[k]" type="text" inputmode="decimal" :id="`tutorial-numeric-answer-${k}`"
                       :disabled="questionAnswered" @keyup.enter="submitAnswer" :placeholder="t('your answer')" />
                <span v-if="field.unit" class="numeric-unit">{{ localized(field.unit) }}</span>
                <span v-if="questionAnswered && !currentStep.predictOnly" class="answer-indicator"
                      :class="fieldCorrect(k) ? 'correct' : 'wrong'">{{ fieldCorrect(k) ? '✓' : '✗' }}</span>
              </div>
              <div v-if="questionAnswered && !currentStep.predictOnly && fieldFeedback(k)"
                   :class="['answer-feedback', fieldCorrect(k) ? 'feedback-correct' : 'feedback-wrong']"
                   v-html="rtg(fieldFeedback(k))"></div>
            </div>
            <div v-if="questionAnswered && currentStep.predictOnly && currentStep.savedText"
                 class="answer-feedback feedback-saved" v-html="rtg(currentStep.savedText)"></div>
          </div>

          <div v-else class="answers-list">
            <div v-for="(answer, index) in shuffledAnswers" :key="answer.originalIndex" class="answer-wrapper">
              <button
                @click="selectAnswer(answer.originalIndex)" :data-track="'answer-' + answer.originalIndex"
                :class="getAnswerClass(answer.originalIndex)"
                :disabled="questionAnswered && isQuestionCorrect"
              >
                <span class="answer-letter">{{ String.fromCharCode(65 + index) }}</span>
                <span class="answer-text" v-html="rt(answer.text)"></span>
                <span v-if="questionAnswered && isQuestionCorrect  &&
                            answer.isCorrect" class="answer-indicator correct">✓</span>
                <span v-if="questionAnswered && !isQuestionCorrect &&
                            selectedAnswers.includes(answer.originalIndex) && !answer.isCorrect"
                            class="answer-indicator wrong">✗</span>
                <span v-if="questionAnswered && !isQuestionCorrect &&
                            selectedAnswers.includes(answer.originalIndex) && answer.isCorrect"
                            class="answer-indicator partial-correct">✓</span>
              </button>
              <!-- Inline feedback below each answer -->
              <div v-if="questionAnswered && selectedAnswers.includes(answer.originalIndex)
                         && answer.explanation"
                   :class="['answer-feedback', answer.isCorrect ? 'feedback-correct' : 'feedback-wrong']"
                   v-html="rtg(answer.explanation)">
              </div>
            </div>
          </div>

          <!-- Help, after a wrong answer: a hint; then "show me how" and the solution (each use is recorded) -->
          <div v-if="helpAvailable" class="help-box" id="tutorial-help">
            <div class="help-buttons">
              <button class="tutorial-btn help-btn" id="tutorial-help-hint" :class="{ used: helpUsed.hint }" @click="useHelp('hint')"
                      :title="t('A clue to find the answer')">💡 {{ t('Hint') }}</button>
              <button v-if="helpUsed.hint && currentStep.help.show" class="tutorial-btn help-btn" id="tutorial-help-show"
                      :class="{ used: helpUsed.show }" @click="useHelp('show')"
                      :title="t('The simulator shows where the answer is, or the steps to compute it')">👁 {{ t('Show me how') }}</button>
              <button v-if="helpUsed.hint" class="tutorial-btn help-btn" id="tutorial-help-solution" :class="{ used: helpUsed.solution }"
                      @click="useHelp('solution')" :title="t('Write the right answer, with its explanation')">✔ {{ t('See the solution') }}</button>
            </div>
            <div v-if="helpUsed.hint && currentStep.help.hint" class="help-text" v-html="rtg(currentStep.help.hint)"></div>
            <div v-if="helpUsed.show && currentStep.help.show?.text" class="help-text" v-html="rtg(currentStep.help.show.text)"></div>
          </div>

          <!-- Summary message section -->
          <div v-if="questionAnswered && !currentStep?.predictOnly" class="feedback-section">
            <div v-if="isQuestionCorrect" class="feedback-box feedback-correct">
              <h4>{{ t('✓ Correct!') }}</h4>
            </div>
            <div v-else class="feedback-box feedback-wrong">
              <h4>✗ {{ getErrorMessage() }}</h4>
            </div>
          </div>
        </div>

        <div class="question-actions">
          <button v-if="!onContents" @click="previousStep" :disabled="!canGoBack" data-track="tutorial-previous"
               :title="t('Go to previous step on the tutorial')"
               class="tutorial-btn">
            {{ t('Previous') }}
          </button>

          <!-- a prediction (predictOnly) can be changed after saving it -->
          <button v-if="questionAnswered && isQuestionCorrect && currentStep?.predictOnly"
                  @click="retryQuestion" id="tutorial-change-answer"
                  class="tutorial-btn tutorial-btn-retry">
            {{ t('Change') }}
          </button>

          <button v-if="!questionAnswered"
                  @click="submitAnswer" data-track="tutorial-submit"
                  :disabled="!canSubmit"
                  class="tutorial-btn tutorial-btn-primary">
            {{ t('Submit Answer') }}
          </button>

          <button v-else-if="!isQuestionCorrect" data-track="tutorial-retry"
                  @click="retryQuestion"
                  class="tutorial-btn tutorial-btn-retry">
            {{ t('Try Again') }}
          </button>

          <template v-else-if="isQuestionCorrect && successorSteps.length">
            <button v-for="target in successorSteps" :key="target.id" data-track="tutorial-next"
                    @click="nextStep(target.id)"
                    class="tutorial-btn tutorial-btn-primary">
              <span v-html="rt(target.label)"></span>
            </button>
          </template>
          <button v-else data-track="tutorial-finish"
                  @click="completeTutorial"
                  :title="t('Finish the tutorial')"
                  class="tutorial-btn tutorial-btn-primary">
            {{ t('Finish') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Image Lightbox Popup -->
    <div v-if="showLightbox" class="lightbox-overlay" @click="closeLightbox">
      <div class="lightbox-content" @click.stop>
        <button class="lightbox-close" @click="closeLightbox">&times;</button>
        <img :src="lightboxImage" alt="Enlarged image">
      </div>
    </div>

    <!-- Tutorial Launcher Button -->
    <div v-if="!isActive" class="tutorial-launcher">
      <button @click="toggleTutorialMenu" :title="t('Open Tutorial')" class="tutorial-launcher-btn">
        <span class="tutorial-icon">?</span>
      </button>

      <!-- Tutorial Menu -->
      <div v-if="showTutorialMenu" class="tutorial-menu">
        <h4>{{ t('Available Tutorials') }}</h4>

        <!-- Show resume option if there's a paused tutorial -->
        <div v-if="currentTutorial" class="tutorial-paused-section">
          <div class="tutorial-paused-header">
            <h5>{{ t('📚 Tutorial in Progress') }}</h5>
            <p class="tutorial-paused-info" v-html="rt(currentTutorial.name)"></p>
          </div>

          <div class="tutorial-action-buttons">
            <button @click="resumeTutorial"
              :title="t('Resume the tutorial at the step where was left')"
              class="tutorial-action-btn tutorial-resume-btn">
              <div class="tutorial-action-icon">▶️</div>
              <div class="tutorial-action-content">
                <strong>{{ t('Resume') }}</strong>
                <span>{{ t('Step {n} of {total}', { n: stepIndex + 1, total: currentTutorial.steps.length }) }}</span>
              </div>
            </button>

            <button @click="stopTutorial"
              :title="t('Stop the tutorial and reset tutorial progress to first step')"
              class="tutorial-action-btn tutorial-stop-btn">
              <div class="tutorial-action-icon">⏹️</div>
              <div class="tutorial-action-content">
                <strong>{{ t('Stop') }}</strong>
                <span>{{ t('Start fresh') }}</span>
              </div>
            </button>
          </div>

          <div class="tutorial-menu-separator"></div>
        </div>

        <div v-else class="tutorial-list">
          <div
            v-for="tutorial in visibleTutorials"
            :key="tutorial.id"
            class="tutorial-item-wrapper"
          >
            <button
              @click="startTutorial(tutorial.id)"
              :title="t('Start this tutorial')"
              class="tutorial-menu-item"
            >
              <div class="tutorial-item-content">
                <strong v-html="rt(tutorial.name)"></strong>
                <p v-html="rt(tutorial.description)"></p>
              </div>
            </button>
            <button v-if="!lessonLocked('tutorialEditor')"
              @click="editTutorial(tutorial.id)"
              :title="t('Edit this tutorial in the tutorial editor')"
              class="tutorial-delete-btn tutorial-edit-btn"
            >
            ✎
            </button>
            <button v-if="!lessonLocked('remove')"
              @click="deleteTutorial(tutorial.id)"
              :title="t('Delete this tutorial from the list (and local storage)')"
              id="remove-tutorial-button"
              class="tutorial-delete-btn"
            >
            🧹
            </button>
          </div>

          <button v-if="!lessonLocked('upload')"
            @click="addTutorial"
            :title="t('Upload new tutorial')"
            class="tutorial-menu-item"
          >
            <div class="tutorial-item-content">
              <strong>{{ t('ADD NEW TUTORIAL') }}</strong>
            </div>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { record as logRecord, setLogCard, lessonLog } from '@/lessonLog'

import { ref, toRef, toRaw, computed, inject, reactive, watch, nextTick, onMounted, onUnmounted, onUpdated } from 'vue'
import { useDraggable, useResizeObserver}                                           from '@vueuse/core'
import {
  initResource, removeFromLocalStorage, uploadJSON,
  migrateTutorialFlow
} from '@/common'
import { textScale } from '@/textScale'
import { MAX_CARD_WIDTH, canvasObstacles, cardOptions, chooseFit, coveredArea, moveFrom, setCardSize, fewerLines, balanceShortLines, undoSmaller } from '@/cardFit'
import CardGuide                                                                from './CardGuide.vue'
import { glossary, lessonGlossary }                                             from '@/glossary'
import SelfConclusions                                                          from './SelfConclusions.vue'
import { renderTutorialText, tutorialNumber }                                    from '@/tutorialValues'
import { t, localized, fmtNum, locale }                                          from '@/i18n'
import { linkTerms, firstTermsOnly }                                             from '@/glossaryLinks'
import { cardNumbers }                                                           from '@/cardNumbers'
import { createActionRunner, actionList, takeSnapshot, savedSnapshot, clearSnapshot, timelineOptionsOf } from '@/tutorialActions'
import { processorDraftFrom, processorSignature }                               from '@/editDrafts'
import { evaluateCondition, LESSON_PARTS }                                      from '@/lessons'
import { uiLocked }                                                             from '@/authorMode'
import { cardState, restoreActions, timelineActions }                            from '@/lessonState'
import { tutorialValue }                                                        from '@/tutorialValues'
const simState = inject('simulationState');

// ============================================================================
// Tutorial progress & localStorage
// ============================================================================
const STORAGE_KEY = 'tutorialOptions'

const defaultOptions = {
  available:      [],
  inProgressID:   "",
  progressStep:    0,
  progressStepId: "",
  progressHistory: [],
  cardStates:     {},
  windowWidth:   200,
  windowHeight:  200,
  x_pos:          10,
  y_pos:          10
}

const tutorialOptions  = reactive(defaultOptions)

// Core tutorial state
const currentTutorial = ref(null)
const stepIndex       = ref(0)
const isActive        = ref(false)

  const loadOptions = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        Object.assign(tutorialOptions, JSON.parse(saved))
        console.log('👨‍🎓load options (core)')
      }
      else {
        saveOptions() // Save defaults if no options were saved before
        console.log('👨‍🎓default load options')
      }
    } catch (error) {
      console.error('👨‍🎓❌ Failed to load:', error)
    }
  }

  const saveOptions = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tutorialOptions))
    } catch (error) {
      console.error('👨‍🎓❌ Failed to save (core):', error)
    }
  }

  // During a lesson only its tutorial is offered
  const visibleTutorials = computed(() => simState.lesson
    ? tutorialOptions.available.filter(t => t.id === simState.lesson.tutorial)
    : tutorialOptions.available)
  const lessonLocked = (what) => uiLocked(simState.lesson, what, simState.lessonAllow ?? [])

// ============================================================================
// PROPS & EMITS
// ============================================================================
// emit signal to simulatorView in order to switch panels
const emit  = defineEmits(['requestSwitchPanel', 'requestSwitchFull'])
const props = defineProps({
  activeView: { type: String, default: 'simulationComponent' },   // panel shown on the right
  activeFull: { type: String, default: 'none' },                  // full-screen editor, if any
})

// ============================================================================
// Draggable & resizable full-screen graph container
// ============================================================================

  const HEADER_HEIGHT = 40
  const MIN_W = 100
  const MIN_H = 100
  const VIEWPORT_MARGIN = 16

  const headerRef  = ref(null)
  const contentRef = ref(null)

  const x = toRef(tutorialOptions, 'x_pos')
  const y = toRef(tutorialOptions, 'y_pos')

  useDraggable(headerRef, {
    initialValue: { x: tutorialOptions.x_pos, y: tutorialOptions.y_pos },

    onMove(pos) {

      const rect = contentRef.value?.getBoundingClientRect()
      const w = rect?.width || tutorialOptions.windowWidth
      const h = rect?.height || tutorialOptions.windowHeight

      x.value = clamp(pos.x, VIEWPORT_MARGIN, window.innerWidth - w - VIEWPORT_MARGIN)
      y.value = clamp(pos.y, HEADER_HEIGHT, window.innerHeight - h - VIEWPORT_MARGIN)

      const step = currentStep.value
      if (step) {
        step.x_pos = x.value
        step.y_pos = y.value
      }
    },
    onEnd() { rememberLayout() }
  })

  useResizeObserver(contentRef, (entries) => {
    const { width: w, height: h } = entries[0].contentRect

    const maxWidth  = Math.max(MIN_W, window.innerWidth - VIEWPORT_MARGIN * 2)
    const maxHeight = Math.max(MIN_H, window.innerHeight - HEADER_HEIGHT - VIEWPORT_MARGIN)

    tutorialOptions.windowWidth  = Math.max(MIN_W, Math.min(w, maxWidth))
    tutorialOptions.windowHeight = Math.max(MIN_H, Math.min(h, maxHeight))

    x.value = clamp(x.value, VIEWPORT_MARGIN, window.innerWidth - tutorialOptions.windowWidth - VIEWPORT_MARGIN)
    y.value = clamp(y.value, HEADER_HEIGHT, window.innerHeight - tutorialOptions.windowHeight - VIEWPORT_MARGIN)
    // The measured size is not stored in the step: fixing it as the card style cut the content
    // of some cards (the card grows with its content; a manual resize is kept by the browser)
  })

  const handleWindowResize = () => {
    const step = currentStep.value
    if (step && Number.isFinite(step.x_pos) && Number.isFinite(step.y_pos)) {
      x.value = clamp(x.value, VIEWPORT_MARGIN, window.innerWidth - tutorialOptions.windowWidth - VIEWPORT_MARGIN)
      y.value = clamp(y.value, HEADER_HEIGHT, window.innerHeight - tutorialOptions.windowHeight - VIEWPORT_MARGIN)
      step.x_pos = x.value
      step.y_pos = y.value
    } else if (step) nextTick(positionCurrentTooltip)
  }

  window.addEventListener('resize', handleWindowResize)

// ============================================================================
// Tutorial STATE
// ============================================================================

// refer to this variable to force evaluation of validation state
const validationState  = ref({})
const showTutorialMenu = ref(false)
const highlightElement = ref(null)

// Question state
const selectedAnswers       = ref([])
const questionAnswered      = ref(false)
const shuffledAnswerIndices = ref([])

// Button click tracking
const clickedButtons        = ref(new Set())
const trackedButtonElements = ref([])

// Lightbox state
const lightboxImage = ref('')
const showLightbox  = ref(false)

// Event listeners storage (reactive for proper cleanup)
const validationEventListeners = ref([])

// ============================================================================
// COMPUTED PROPERTIES
// ============================================================================
const currentStep = computed(() =>
   currentTutorial.value?.steps?.[stepIndex.value] ?? null
)

const successorSteps = computed(() => {
  const steps = currentTutorial.value?.steps || []
  const step = currentStep.value
  if (!step) return []
  // Button text: the label written for that successor (nextLabels), or the target title
  return (step.next || [])
    .map((id, slot) => {
      const target = id === 'end'
        ? { id: 'end', title: t('End Tutorial') }
        : steps.find(candidate => candidate.id === id)
      if (!target) return null
      const custom = String(localized(step.nextLabels?.[slot]) ?? '').trim()
      return { id: target.id, title: target.title, label: custom || target.title }   // translated when shown (rt)
    })
    .filter(Boolean)
})

// (the card with the contents of a lesson: no Previous; the parts start from it, and come back to it)
const canGoBack = computed(() => !onContents.value && (
  (Array.isArray(tutorialOptions.progressHistory) && tutorialOptions.progressHistory.length > 0)
  || predecessorIndex() !== -1
))
// the first card that leads to the current one (Previous when the history was lost)
function predecessorIndex() {
  const steps = currentTutorial.value?.steps ?? []
  const id = currentStep.value?.id
  return id ? steps.findIndex(step => (step.next ?? []).includes(id)) : -1
}

const isQuestionStep = computed(() =>
  currentStep.value?.type === 'question'
)

// With branches (cards with two successors) a "k / N" counter is misleading
const isBranchingTutorial = computed(() =>
  (currentTutorial.value?.steps ?? []).some(step => (step.next ?? []).length > 1)
)

// Text of the cards with the live values of the simulator ({{name}})
// Texts of the tutorials can be given in several languages: { en, es, ca } (localized)
// {{answer.ID.K}}: the K-th number answered by the student in the question ID (e.g. a prediction);
// {{answerCheck.ID.K}}: the same with the label of its field, e.g. "2 (Base)", in bold, green if it
// is right (the value of that field of the question, with its tolerance) and red if it is wrong
function answerCheck(id, k, v) {
  const field = (currentTutorial.value?.steps ?? []).find(s => s.id === id)?.numericFields?.[k]
  const label = field?.label ? ` (${rt(field.label)})` : ''
  const target = field ? tutorialNumber(field.value, simState) : null
  if (target === null) return `<b>${v}${label}</b>`
  const ok = Math.abs(Number(v) - target) <= Number(field.tolerance ?? 0.01) + 1e-9
  return `<b style="color:${ok ? '#2e7d32' : '#c62828'}">${v}${label}</b>`
}
// {{choice.ID}}: the label of the choice made in the card ID (e.g. a one-click prediction)
const choiceValue = (id) => {
  const label = (currentTutorial.value?.steps ?? []).find(s => s.id === id)?.choices?.[taskStates.value[id]?.choice]?.label
  return label ? rt(label) : '…'
}
const answerValues = (text) => typeof text !== 'string' ? text : text.replace(/\{\{choice\.([\w-]+)\}\}/g, (_, id) => choiceValue(id)).replace(/\{\{(answer|answerCheck)\.([\w-]+)\.(\d+)\}\}/g, (_, kind, id, k) => {
  const answer = taskStates.value[id]?.answer
  const v = Array.isArray(answer) ? answer[k] : undefined
  if (v === undefined || v === null) return '…'
  return kind === 'answerCheck' ? answerCheck(id, Number(k), v) : String(v)
})
const rt = (text) => renderTutorialText(answerValues(localized(text)), simState)
// a text without its HTML (tooltips and other plain texts: names of programs and processors are marked with spans)
// a text of a card, with the terms of the glossary underlined (glossaryLinks.js; the common glossary,
// public/glossary.json, and the terms of the tutorial, if it has any)
const rtg = (text) => linkTerms(rt(text), glossary.value, locale.value)
watch(() => currentTutorial.value?.glossary, (g) => { lessonGlossary.value = g ?? null }, { immediate: true })
// (in a card, each term of the glossary is underlined once: its first occurrence)
onUpdated(() => firstTermsOnly(contentRef.value))
// the number of the card, in the order of the lesson (cardNumbers.js: 3a for an optional card after the 3)
const numbers = computed(() => cardNumbers(currentTutorial.value))
const cardNumber = computed(() => numbers.value[currentStep.value?.id] ?? String(stepIndex.value + 1))
const plain = (html) => String(html ?? '').replace(/<[^>]*>/g, '')

// Numeric questions (answerMode "number"): numericValue (a number or a live value such as
// "{{minTime}}"), tolerance (absolute, 0.01 by default), numericCorrect / numericWrong texts;
// numericRange [MIN, MAX]: every answer between them is right, and numericClose is the text of the ones
// that are not the exact value ("almost right: ...")
const numericAnswer     = ref('')
const submittedNumeric  = ref('')        // the answer submitted (what is checked, not the input)
const isNumericQuestion = computed(() => currentStep.value?.type === 'question' && currentStep.value.answerMode === 'number')
// Several numbers (answerMode "numbers"): numericFields [{ label, value, tolerance, unit, correct, wrong }];
// with predictOnly the numbers are only saved (a prediction): no answer is right or wrong
const numericAnswers    = ref([])
const submittedNumerics = ref([])
const isMultiNumeric = computed(() => currentStep.value?.type === 'question' && currentStep.value.answerMode === 'numbers')
const toNumber = (s) => Number(String(s ?? '').trim().replace(',', '.'))
const validNumber = (s) => String(s ?? '').trim() !== '' && Number.isFinite(toNumber(s))
function fieldCorrect(k) {
  const field = currentStep.value?.numericFields?.[k]
  if (!field) return false
  const target = tutorialNumber(field.value, simState)
  const given  = toNumber((questionAnswered.value ? submittedNumerics.value : numericAnswers.value)[k])
  return target !== null && Number.isFinite(given) && Math.abs(given - target) <= Number(field.tolerance ?? 0.01) + 1e-9
}
// the feedback of field k: correct, or wrong (wrongHigh, when there is one, for an answer above the value)
function fieldFeedback(k) {
  const field = currentStep.value?.numericFields?.[k]
  if (!field) return null
  if (fieldCorrect(k)) return field.correct
  const target = tutorialNumber(field.value, simState)
  const given  = toNumber((questionAnswered.value ? submittedNumerics.value : numericAnswers.value)[k])
  return (field.wrongHigh && target !== null && Number.isFinite(given) && given > target) ? field.wrongHigh : field.wrong
}
const canSubmit = computed(() => isMultiNumeric.value
  ? (currentStep.value.numericFields ?? []).every((_, k) => validNumber(numericAnswers.value[k]))
  : isNumericQuestion.value
  ? numericAnswer.value.trim() !== '' && Number.isFinite(Number(numericAnswer.value.replace(',', '.')))
  : selectedAnswers.value.length > 0)

// a right answer of a numericRange that is not the exact value (its text: numericClose)
const numericClose = computed(() => {
  const step = currentStep.value
  if (!isNumericQuestion.value || !step.numericClose || !questionAnswered.value) return false
  const target = tutorialNumber(step.numericValue, simState), given = toNumber(submittedNumeric.value)
  return target !== null && Math.abs(given - target) > Number(step.tolerance ?? 0.01) + 1e-9
})
const isQuestionCorrect = computed(() => {
  if (!currentStep.value || currentStep.value.type !== 'question') return false
  if (isMultiNumeric.value) {
    const fields = currentStep.value.numericFields ?? []
    const given  = questionAnswered.value ? submittedNumerics.value : numericAnswers.value
    if (currentStep.value.predictOnly) return fields.every((_, k) => validNumber(given[k]))
    return fields.every((_, k) => fieldCorrect(k))
  }
  if (isNumericQuestion.value) {
    const target = tutorialNumber(currentStep.value.numericValue, simState)
    const given  = Number((questionAnswered.value ? submittedNumeric.value : numericAnswer.value).replace(',', '.'))
    const tol    = Number(currentStep.value.tolerance ?? 0.01)
    const range  = currentStep.value.numericRange
    if (Array.isArray(range) && Number.isFinite(given)) return given >= Number(range[0]) - 1e-9 && given <= Number(range[1]) + 1e-9
    return target !== null && Number.isFinite(given) && Math.abs(given - target) <= tol + 1e-9
  }

  const answers        = currentStep.value.answers || []
  const correctIndices = answers.reduce((acc, a, i) => a.isCorrect ? [...acc, i] : acc, [])

  if (currentStep.value.answerMode === 'single') {
    return selectedAnswers.value.length === 1 && correctIndices.includes(selectedAnswers.value[0])
  }

  const hasAllCorrect = correctIndices.every(i => selectedAnswers.value.includes(i))
  const hasNoWrong    = selectedAnswers.value.every(i => correctIndices.includes(i))
  return hasAllCorrect && hasNoWrong
})

const shuffledAnswers = computed(() => {
  if (!currentStep.value || currentStep.value.type !== 'question') return []
  const answers = currentStep.value.answers || []
  if (!shuffledAnswerIndices.value.length) {
    return answers.map((a, i) => ({ ...a, originalIndex: i }))
  }
  return shuffledAnswerIndices.value.map(i => ({ ...answers[i], originalIndex: i }))
})

// The user can advance when the validation of the card is met and, in a prediction or goal card,
// its task is done. In a prediction card the validation comes first (e.g. look at the C code):
// then the prediction is asked (doneDescription and the prediction box), and only when it is
// saved the simulation can be run (Show me, or the Run Simulation button, blocked until then)
// (the conclusions of the student are still to write, or to compare; not in the replay of a record)
const selfCheckDue = computed(() => {
  const own = taskState.value.own
  return !!currentStep.value?.selfCheck && !own?.done && !own?.skipped && !simState.lesson?.replay
})
const canProceed = computed(() => {
  const type = currentStep.value?.type
  if (type === 'predict' && !taskState.value.result) return false
  if (type === 'goal'    && !taskState.value.done)   return false
  if (exploreNeeded.value) return false
  if (selfCheckDue.value) return false
  if (cacheStopNeeded.value) return false
  if (currentStep.value?.guide && !taskState.value.guideDone) return false               // what to look at, first
  if (currentStep.value?.doneGuide && !taskState.value.doneGuideDone && !simState.lesson?.replay) return false
  if (currentStep.value?.demo?.required && !taskState.value.demoDone) return false      // the animation must be watched
  if (currentStep.value?.choices?.length && taskState.value.choice === undefined) return false
  return validationMet.value || !!taskState.value.solved
})

const validationMet = computed(() => {
  const validation = currentStep.value?.validation
  if (validation && taskState.value.solved && validation.type !== 'simulation_done') return true
  // a prediction with its result: its validation (e.g. look at the code) was met before predicting
  if (validation && currentStep.value?.type === 'predict' && taskState.value.result) return true
  if (!validation) return true

  // Force reactivity
  validationState.value

  try {
    const { type, selector, value, minValue } = validation
    switch (type) {
      case 'program_selected':
        return simState.simulatedProcess?.name === value
      case 'architecture_selected':
        return simState.processorName === value
      case 'input_value':
        return document.querySelector(selector)?.value === value
      case 'input_value_min':
        return parseInt(document.querySelector(selector)?.value) >= minValue
      case 'button_clicked':
        return selector && clickedButtons.value.has(clickKey(currentStep.value, selector))
      case 'element_closed':          // e.g. the window with the C code: met once it is closed
        return !!taskState.value.closed
      default:
        return extraValidation(validation)
    }
  } catch (e) {
    console.warn('👨‍🎓⚠️Validation check error:', e)
    return true
  }
})

// ============================================================================
// HIGHLIGHTING
// ============================================================================
const isElementVisible = (el) => {
  const rect = el.getBoundingClientRect()
  return rect.top < window.innerHeight && rect.bottom > 0 &&
         rect.left < window.innerWidth && rect.right > 0
}

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max))

// ---- Placement of a card in an empty zone near its target ----
// The visible content of the simulator (text, tables, diagrams, controls) is collected as
// obstacles, with a small gap around them; the card goes to the position that covers the least
// content and, among those, the closest to the preferred side of the target (bottom, top,
// right, left; inside-bottom, inside-top, inside-left and inside-top-left place it within the
// target, e.g. a panel used as an anchor). The highlighted target keeps a wider gap.
const CONTENT_TAGS = new Set(['TABLE', 'svg', 'IMG', 'BUTTON', 'SELECT', 'INPUT', 'TEXTAREA', 'PRE', 'H1', 'H2', 'H3', 'H4', 'LABEL'])
const CONTENT_GAP = 10
const MINOR = 0.004             // the weight of what can be covered: it counts for the place, not for the print
const mainOnes = (obstacles) => obstacles.filter(o => o.k !== MINOR)
const TARGET_GAP  = 18
const RESULTS_HEIGHT = 100      // the metrics of a simulation: the large ones and a row
const inflate = (r, g) => ({ left: r.left - g, top: r.top - g, right: r.right + g, bottom: r.bottom + g })
function contentObstacles(avoidRect) {
  const maxArea = window.innerWidth * window.innerHeight * 0.4
  const rects = []
  const roots = [document.querySelector('main.container'), document.querySelector('#lesson-bar-slot')].filter(Boolean)
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
    for (let el = walker.currentNode; el; el = walker.nextNode()) {
      if (el.closest('.tutorial-overlay, .tutorial-system')) continue
      const own = CONTENT_TAGS.has(el.tagName) ||
        [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim())
      if (!own) continue
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2 || r.width * r.height > maxArea) continue
      if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue
      // (the legend and the minimap of the Timeline matter very little: covering them is better than a far jump)
      rects.push(el.closest('#timeline-details, #timeline-minimap') ? { ...inflate(r, 0), k: MINOR } : inflate(r, CONTENT_GAP))
    }
  }
  // a pinned explanation (e.g. the C code of the program) is not covered either
  for (const el of document.querySelectorAll('.pinned-detail')) {
    const r = el.getBoundingClientRect()
    if (r.width > 0) rects.push(inflate(r, TARGET_GAP))
  }
  if (avoidRect) rects.push(inflate(avoidRect, TARGET_GAP))
  // what is drawn in the Timeline
  const timeline = document.querySelector('#canvas-container canvas')
  // (with the gap of the other content: the lower part of a letter can stay out of the cells found)
  if (timeline?.getClientRects().length) rects.push(...canvasObstacles(timeline).map(r => (r.k ? r : inflate(r, CONTENT_GAP))))
  // without results yet, the place where they will be: the card does not cover them after simulating
  const empty = document.querySelector('#no-results')?.getBoundingClientRect()
  if (empty?.width) rects.push(inflate({ left: empty.left, right: empty.right, top: empty.top, bottom: empty.top + RESULTS_HEIGHT }, CONTENT_GAP))
  return rects
}

function placeInEmptyZone(refRect, width, height, preferred, avoidRect, obstacles = contentObstacles(avoidRect), near = null, tallest = height) {
  const margin = VIEWPORT_MARGIN
  const cx = refRect.left + refRect.width / 2, cy = refRect.top + refRect.height / 2
  const side = (preferred || 'bottom').replace('inside-', '')
  const point = { bottom: [cx, refRect.bottom], top: [cx, refRect.top], right: [refRect.right, cy], left: [refRect.left, cy],
                  'top-left': [refRect.left, refRect.top] }[side] ?? [cx, refRect.bottom]
  let xMin = margin, yMin = HEADER_HEIGHT
  let xMax = window.innerWidth - width - margin, yMax = window.innerHeight - height - margin
  if ((preferred || '').startsWith('inside-')) {       // within the anchor, when the card fits in it
    const inner = { xMin: Math.max(xMin, refRect.left + margin), xMax: Math.min(xMax, refRect.right - width - margin),
                    yMin: Math.max(yMin, refRect.top + margin),  yMax: Math.min(yMax, refRect.bottom - height - margin) }
    if (inner.xMin <= inner.xMax) { xMin = inner.xMin; xMax = inner.xMax }
    if (inner.yMin <= inner.yMax) { yMin = inner.yMin; yMax = inner.yMax }
  }
  const STEP = 12
  let best = null
  for (let top = yMin; top <= Math.max(yMin, yMax); top += STEP) {
    for (let left = xMin; left <= Math.max(xMin, xMax); left += STEP) {
      const covered = coveredArea(obstacles, left, top, width, height)
      const dx = Math.max(left - point[0], 0, point[0] - left - width)
      const dy = Math.max(top - point[1], 0, point[1] - top - height)
      // (and, slightly, centered on that point)
      // near the card before ("near"): the eyes of the student do not have to look for the new one
      const side = Math.hypot(dx, dy) + 0.01 * Math.hypot(left + width / 2 - point[0], top + height / 2 - point[1])
      const cost = covered * 4 + (near ? moveFrom(near, left, top, width, height) + (avoidRect ? 0.3 : 0.05) * side : side)
        // better where it will not have to go up when it grows (e.g. with the help of a question)
        + 2 * Math.max(0, top + tallest - (window.innerHeight - margin))
      if (!best || cost < best.cost) best = { cost, covered, left, top }
    }
  }
  return best ?? { left: xMin, top: yMin, covered: 0 }
}

// The place of a card with a fixed "position" in the window (null: near its anchor or its target)
function fixedPlace(step, width, height) {
  const bottom = Math.max(HEADER_HEIGHT, window.innerHeight - height - VIEWPORT_MARGIN)
  const main = document.querySelector('main.container')?.getBoundingClientRect()
  switch (step.position) {
    // "center": in the middle of the window; "bottom-center": at the bottom, centered ("xShift":
    // a fraction of the width of the window to the right, e.g. 0.1)
    case 'center':
    case 'bottom-center':
      return { left: (window.innerWidth - width) / 2 + (Number(step.xShift) || 0) * window.innerWidth,
               top: step.position === 'center' ? (window.innerHeight - height) / 2 : bottom }
    // "top-right": at the right of the simulator, at the top (in the Timeline, under the numbers of the cycles)
    case 'top-right': {
      const canvas = document.querySelector('#canvas-container')?.getBoundingClientRect()
      return { left: (canvas?.right ?? main?.right ?? window.innerWidth) - width - VIEWPORT_MARGIN,
               top: canvas ? canvas.top + 40 : (main?.top ?? 0) + VIEWPORT_MARGIN }
    }
    // "bottom-left" / "bottom-right": at the bottom of the window, at the left / right side of the simulator
    case 'bottom-left':  return { left: (main?.left ?? 0) + VIEWPORT_MARGIN, top: bottom }
    case 'bottom-right': return { left: (main?.right ?? window.innerWidth) - width - VIEWPORT_MARGIN, top: bottom }
    // "top-left": at the top left of the simulator
    case 'top-left':     return { left: (main?.left ?? 0) + VIEWPORT_MARGIN, top: (main?.top ?? HEADER_HEIGHT) + VIEWPORT_MARGIN }
  }
  return null
}

// The print and the width chosen for the card (src/cardFit.js), and the place of the card before
// (or of the last stop of its guide): the next one appears near it, if it covers nothing there
const cardFit = ref({ zoom: 1, width: null })
let lastCard = null
function rememberPlace() {
  for (const el of [document.querySelector('.guide-box'), contentRef.value, questionPanelRef.value]) {
    const r = el?.getBoundingClientRect()
    if (r?.width && !el.matches('.tooltip-hidden, .question-measuring')) { lastCard = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; return }
  }
}

// What a card may show later (the cases of src/cardFit.js; the first one is the usual, the right answer):
// the reply of each choice, the second part of the card, the result of a prediction
const replyHtml = (reply) => {
  const html = rt(reply), mark = html.trim()[0]        // ✓ in green, ✗ in red
  return mark === '✓' || mark === '✗' ? `<span class="${mark === '✓' ? 'reply-right' : 'reply-wrong'}">${html}</span>` : html
}
// (the results that are not there yet take the place of a number)
const withNumbers = (text) => rt(text).replace(/…/g, '0.00')
function stepCases(step, el) {
  const state = taskState.value, actions = el.querySelector('.tutorial-actions'), box = actions?.parentElement
  if (!box || state.solved) return []
  const add = (html) => ({ in: box, before: actions, html }), always = [], cases = []
  if ((step.guide && !state.guideDone) || (step.doneGuide && !state.doneGuideDone))
    always.push(add(`<button class="tutorial-btn card-demo">${guideAgainLabel.value}</button>`))
  if (step.doneDescription && !el.querySelector('.step-done-description')) {
    always.push(add(`<div class="step-description step-done-description">${withNumbers(step.doneDescription)}</div>`))
    const todo = el.querySelector('.step-todo-description')
    if (todo) always.push({ hide: todo })
  }
  const choices = el.querySelector('.card-choices')
  if (choices && state.choice === undefined)
    for (const c of (step.choices ?? []).filter(c => c.reply).sort((a, b) => rt(b.reply).trim().startsWith('✓') - rt(a.reply).trim().startsWith('✓')))
      cases.push([...always, { in: choices, html: `<span class="step-choice-reply">✓ ${replyHtml(c.reply)}</span>` }])
  if (step.type === 'predict' && !state.result) {
    const row = el.querySelector('.task-box') ? '' : `<div class="task-row"><label>${t('Your prediction:')}</label> <input type="text"> <button class="tutorial-btn">${t('Save')}</button></div>`
    for (const comment of [step.predictGood, step.predictFar])
      cases.push([...always, add(`<div class="task-box">${row}<div class="task-status">…</div>${comment ? `<div class="task-comment">${rt(comment)}</div>` : ''}${
        step.resultDescription ? `<div class="step-description step-result-description">${withNumbers(step.resultDescription)}</div>` : ''}</div>`)])
  }
  return cases.length ? cases : always.length ? [always] : []
}
// The same for a question: the right answer, the right answer after the help, and each wrong answer (with the
// right ones, if several can be chosen) with the help
function questionCases(step, el) {
  const body = el.querySelector('.question-body'), actions = el.querySelector('.question-actions')
  if (!body || !actions || (questionAnswered.value && isQuestionCorrect.value)) return []
  const feedback = (ok, html) => `<div class="answer-feedback feedback-${ok ? 'correct' : 'wrong'}">${rt(html)}</div>`
  const result = (ok) => ({ in: body, html: `<div class="feedback-section"><div class="feedback-box feedback-${ok ? 'correct' : 'wrong'}"><h4>${ok ? t('✓ Correct!') : '✗ ' + t('Try again!')}</h4></div></div>` })
  const buttons = (...labels) => [{ hide: actions }, { in: el, html: `<div class="question-actions">${[t('Previous'), ...labels].map(l => `<button class="tutorial-btn">${l}</button>`).join('')}</div>` }]
  const next = successorSteps.value.length ? successorSteps.value.map(s => rt(s.label)) : [t('Finish')]
  const numbers = el.querySelector('.numeric-answer'), fields = [...el.querySelectorAll('.numeric-field')], answers = [...el.querySelectorAll('.answer-wrapper')]
  if (step.predictOnly)
    return [[...(numbers && step.savedText ? [{ in: numbers, html: `<div class="answer-feedback feedback-saved">${rt(step.savedText)}</div>` }] : []), ...buttons(t('Change'), ...next)]]
  const shown = [...el.querySelectorAll('.answer-feedback, .feedback-section, .help-box')].map(hide => ({ hide }))
  const explain = (ok, list) => list.filter(k => shuffledAnswers.value[k].explanation).map(k => ({ in: answers[k], html: feedback(ok(k), shuffledAnswers.value[k].explanation) }))
  const all = answers.map((_, k) => k), right = (k) => !!shuffledAnswers.value[k]?.isCorrect
  const numeric = (ok) => fields.length ? fields.map((f, k) => ({ in: f, html: step.numericFields[k]?.[ok ? 'correct' : 'wrong'] })).filter(c => c.html).map(c => ({ ...c, html: feedback(ok, c.html) }))
    : [{ in: numbers, html: feedback(ok, (ok ? step.numericCorrect : step.numericWrong) ?? '') }]
  const good = [...shown, ...(answers.length ? explain(right, all.filter(right)) : numbers ? numeric(true) : []), ...buttons(...next), result(true)]
  const bad = (answers.length ? all.filter(k => !right(k)).map(k => explain(right, step.answerMode === 'single' ? [k] : all.filter(j => j === k || right(j)))) : numbers ? [numeric(false)] : [])
  const h = step.help, help = !h ? [] : [{ in: body, html: `<div class="help-box"><div class="help-buttons">${
    ['💡 ' + t('Hint'), ...(h.show ? ['👁 ' + t('Show me how')] : []), '✔ ' + t('See the solution')].map(l => `<button class="tutorial-btn help-btn">${l}</button>`).join('')}</div>${
    h.hint ? `<div class="help-text">${rt(h.hint)}</div>` : ''}${h.show?.text ? `<div class="help-text">${rt(h.show.text)}</div>` : ''}</div>` }]
  const close = numbers && !fields.length && step.numericClose ? [[...shown, { in: numbers, html: feedback(true, step.numericClose) }, ...buttons(...next), result(true)]] : []
  return [good, ...close, ...(help.length ? [[...good, ...help]] : []), ...bad.map(c => [...shown, ...c, ...help, result(false), ...buttons(t('Try Again'))])]
}

const positionCurrentTooltip = async () => {
  const step = currentStep.value
  if (!step || !contentRef.value) return

  // Measure the card at its natural size: restore the size from the tutorial file (if any)
  // and place it where it has the whole width, so its text is not wrapped by the old position
  const size = authoredSize.get(toRaw(step)) ?? {}
  step.wWidth  = size.w
  step.wHeight = size.h
  // the size and place given by the student to this card (kept with its state), or else
  // forget a manual resize of the previous card (set by the browser on the element)
  const layout = taskStates.value[step.id]?.layout ?? {}
  if (Number.isFinite(layout.x) && Number.isFinite(layout.y)) { step.x_pos = layout.x; step.y_pos = layout.y }
  const w = layout.w ?? size.w, h = layout.h ?? size.h
  step.wWidth  = w
  step.wHeight = h
  cardFit.value = { zoom: 1, width: null }
  contentRef.value.style.setProperty('--card-zoom', undoSmaller(textScale.value))   // (A− does not make a card smaller)
  contentRef.value.style.width  = w ? `${w}px` : ''
  contentRef.value.style.height = h ? `${h}px` : ''
  // the card is measured out of sight: it appears only at its final place
  measuring.value = true
  const savedX = x.value, savedY = y.value
  x.value = VIEWPORT_MARGIN
  y.value = HEADER_HEIGHT
  await nextTick()

  try {
    const el = contentRef.value
    if (!el) { x.value = savedX; y.value = savedY; return }
    const placed = Number.isFinite(step.x_pos) && Number.isFinite(step.y_pos)
    const ref = cardReference(step)
    const centred = !ref || isTakeaway.value || (step.position === 'center' && !!step.contents)   // over a dark or empty simulator
    const obstacles = centred ? [] : contentObstacles(ref.avoidRect)
    const place = (width, height, tallest) => {
      const at = placed ? { left: step.x_pos, top: step.y_pos } : fixedPlace(step, width, height)
        ?? (ref ? placeInEmptyZone(ref.refRect, width, height, ref.preferred, ref.avoidRect, obstacles, lastCard, tallest)
                : { left: (window.innerWidth - width) / 2, top: (window.innerHeight - height) / 2 })
      const left = clamp(at.left, VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
      const top = clamp(at.top, HEADER_HEIGHT, window.innerHeight - height - VIEWPORT_MARGIN)
      return { left, top, covered: coveredArea(mainOnes(obstacles), left, top, width, height), move: centred ? 0 : moveFrom(lastCard, left, top, width, height) }
    }
    // the largest print that fits in the free space (the student's own size, and style "big": as they are)
    let best = null
    if (step.position === 'under-timeline' && !placed && !layout.w && !h) best = underTimeline(el)
    else if (!isBig.value && !layout.w && !h) {
      // (the width of the file, with the size of the text of the page: A-/A+)
      const scale = Math.max(1, textScale.value), free = (ref?.refRect.width ?? MAX_CARD_WIDTH * scale) - 2 * VIEWPORT_MARGIN
      // ("wMax": the widest the card may be, in px with the normal text, e.g. not to cover a window beside it)
      const maxWidth = Math.min(window.innerWidth - 2 * VIEWPORT_MARGIN, Math.max(w ?? 0, free), Number(step.wMax) * scale || Infinity)
      const options = cardOptions(el, { width: w && w * scale, maxWidth, scale, cases: stepCases(step, el), place })
      best = chooseFit(options,
                       window.innerHeight * (centred ? 0.85 : 0.65), window.innerHeight - HEADER_HEIGHT - VIEWPORT_MARGIN)
      setCardSize(el, best.width, best.zoom)
      // (a little wider if that saves a line to a paragraph: src/cardFit.js; a centred card, over a dark
      //  simulator, may then pass the width of comfortable reading, up to the window)
      const wider = fewerLines(el, best.width, centred ? window.innerWidth - 2 * VIEWPORT_MARGIN : maxWidth)
      balanceShortLines(el)
      if (wider !== best.width) {
        const r = el.getBoundingClientRect()
        best = { ...best, ...place(wider, r.height), width: wider }
      }
      cardFit.value = { zoom: best.zoom, width: best.width }
    }
    const rect = el.getBoundingClientRect(), at = best ?? place(rect.width, rect.height)
    tutorialOptions.windowWidth = rect.width
    tutorialOptions.windowHeight = rect.height
    x.value = at.left
    y.value = at.top
  } finally {
    measuring.value = false
    nextTick(requestSideWidth)
  }
}
// "position": "under-timeline": the card under what the Timeline draws (its rows, and the brace), without
// covering it, and as wide as each paragraph needs to be in one line (at most the width of the window)
function underTimeline(el) {
  const canvas = document.querySelector('#canvas-container canvas'), box = document.querySelector('#canvas-container')?.getBoundingClientRect()
  el.classList.add('one-line')
  setCardSize(el, null, 1)
  const need = Math.ceil(Math.max(...[...el.querySelectorAll('.step-description > *')].map(p => p.scrollWidth + 2), 0) +
                         (el.getBoundingClientRect().width - (el.querySelector('.step-description')?.clientWidth ?? 0)))
  el.classList.remove('one-line')
  const width = Math.min(window.innerWidth - 2 * VIEWPORT_MARGIN, Math.max(need, 360))
  cardFit.value = { zoom: 1, width }
  setCardSize(el, width, 1)
  const drawn = canvas ? canvasObstacles(canvas).filter(r => !r.k) : []
  const bottom = drawn.length ? Math.max(...drawn.map(r => r.bottom)) : (box?.top ?? HEADER_HEIGHT)
  const height = el.getBoundingClientRect().height
  const left = clamp(box?.left ?? VIEWPORT_MARGIN, VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
  const top = clamp(bottom + CONTENT_GAP, HEADER_HEIGHT, window.innerHeight - height - VIEWPORT_MARGIN)
  return { left, top }
}
// "sideWidth": "card": the side panel is widened (the gutter moves right) until the card fits in it,
// so that the card does not cover the panel at the right; the width of before comes back after the card
function requestSideWidth() {
  const step = currentStep.value
  const r = contentRef.value?.getBoundingClientRect()
  simState.sideWidthRequest = isActive.value && step?.sideWidth === 'card' && r?.width ? Math.ceil(r.right + 8) : null
}

// The card is placed near an anchor (a selector used only to place it, e.g. a panel), or the
// highlighted target, or the right panel; the highlighted target is never covered
function cardReference(step) {
  const target = highlightElement.value
  let anchor = null
  if (step.anchor) {
    try { anchor = [...document.querySelectorAll(step.anchor)].find(el => el.getClientRects().length > 0) ?? null } catch { anchor = null }
  }
  const refEl = anchor ?? target ?? document.querySelector('#right-panel')
  const refRect = refEl?.getBoundingClientRect()
  if (!refRect || refRect.width <= 0) return null
  const avoid = target?.getBoundingClientRect()
  return { refRect, preferred: step.position || 'bottom', avoidRect: avoid && avoid.width > 0 ? avoid : null }
}

// When the simulator shows new content (e.g. the results of a simulation started from the card),
// a card that now covers it moves to the place that covers the least (unless it was moved by hand)
let contentObserver = null
let replaceTimer = null
function replaceIfCovering() {
  const step = currentStep.value
  const el = contentRef.value
  if (!step || !el || isQuestionStep.value || measuring.value || actionsRunning.value) return
  if (Number.isFinite(step.x_pos) && Number.isFinite(step.y_pos)) return
  if (['center', 'bottom-center', 'bottom-left', 'bottom-right', 'top-right', 'top-left'].includes(step.position)) return   // a fixed place in the window
  const place = cardReference(step)
  if (!place) return
  const r = el.getBoundingClientRect()
  const obstacles = contentObstacles(place.avoidRect)
  const now = coveredArea(obstacles, r.left, r.top, r.width, r.height)
  if (now === 0) return
  const best = placeInEmptyZone(place.refRect, r.width, r.height, place.preferred, place.avoidRect, obstacles, r)
  if (best.covered < now * 0.8) { x.value = best.left; y.value = best.top }
}
function observeContent() {
  contentObserver?.disconnect()
  const main = document.querySelector('main.container')
  if (!main) return
  contentObserver = new MutationObserver((records) => {
    if (records.every(rec => rec.target.closest?.('.tutorial-system') || rec.target.parentElement?.closest('.tutorial-system'))) return
    clearTimeout(replaceTimer)
    replaceTimer = setTimeout(replaceIfCovering, 400)
  })
  contentObserver.observe(main, { childList: true, subtree: true, characterData: true })
}

// A card grows with its content instead of showing scroll bars: when its text grows (e.g. the
// second part of the card, a result) and the card has a fixed height (from the tutorial file or
// resized by the student), the height grows; the card moves up if it does not fit, and is placed
// again if it now covers the element it refers to (unless the student placed it)
let fitTimer = null
function fitToContent() {
  const step = currentStep.value, el = contentRef.value
  const content = el?.querySelector('.tutorial-content')
  if (!step || !content || measuring.value || placing.value) return
  const extra = content.scrollHeight - content.clientHeight
  if (extra <= 1) return
  const maxH = window.innerHeight - HEADER_HEIGHT - VIEWPORT_MARGIN
  const height = Math.min(maxH, Math.ceil(el.getBoundingClientRect().height + extra + 2))
  if (step.wHeight) step.wHeight = height
  else if (el.style.height) el.style.height = `${height}px`
  else return                                     // already as tall as the window allows
  const layout = taskStates.value[step.id]?.layout
  if (layout?.h) setTask(step.id, { layout: { ...layout, h: height } })
  nextTick(() => {
    y.value = clamp(y.value, HEADER_HEIGHT, window.innerHeight - height - VIEWPORT_MARGIN)
    const place = cardReference(step)
    const r = el.getBoundingClientRect(), t = place?.avoidRect
    const covers = t && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top
    if (covers && !Number.isFinite(layout?.x) && !Number.isFinite(step.x_pos)) {
      const best = placeInEmptyZone(place.refRect, r.width, r.height, place.preferred, place.avoidRect, undefined, r)
      x.value = best.left; y.value = best.top
    }
  })
}
const cardObserver = new MutationObserver(() => { clearTimeout(fitTimer); fitTimer = setTimeout(fitToContent, 100) })
watch(contentRef, (el) => {
  cardObserver.disconnect()
  if (el) cardObserver.observe(el, { childList: true, subtree: true, characterData: true })
})

// A card moved by the student (or placed in the tutorial file) appears directly at its place
const measuring = ref(false)
// "style": "takeaway": a card with a message to remember (centered, larger text, a dark background)
const isTakeaway = computed(() => currentStep.value?.style === 'takeaway')
// "style": "guide": the card is shown as one more stop of its guide (CardGuide.vue): the same box, with its buttons
const asGuide = computed(() => currentStep.value?.style === 'guide' && currentStep.value.type !== 'question')
// a card in large print, with little text (the first look at the simulator)
const isBig = computed(() => currentStep.value?.style === 'big')
// Style of the card: width and height only when the card fixes them. A key given as undefined
// would be cleared by Vue at every redraw (e.g. while the card is moved), undoing a manual resize
const tooltipStyle = computed(() => {
  const style = { left: x.value + 'px', top: y.value + 'px', '--card-zoom': cardFit.value.zoom * undoSmaller(textScale.value) }
  const width = cardFit.value.width ?? currentStep.value?.wWidth
  if (width) style.width = `${width}px`
  if (currentStep.value?.wHeight) style.height = `${currentStep.value.wHeight}px`
  return style
})
watch(currentStep, (step) => {
  const layout = step ? taskStates.value[step.id]?.layout ?? {} : {}
  if (step && Number.isFinite(layout.x) && Number.isFinite(layout.y)) { step.x_pos = layout.x; step.y_pos = layout.y }
  if (step && Number.isFinite(step.x_pos) && Number.isFinite(step.y_pos)) {
    x.value = step.x_pos
    y.value = step.y_pos
  }
}, { flush: 'sync' })

// A card resized by the student (by its bottom right corner): its new size becomes the size of
// the card, or the next redraw (e.g. after a choice) would give it back the size of the file
let pressedOnCard = false
function cardPointerDown(e) { pressedOnCard = !!contentRef.value?.contains(e.target) }
function cardPointerUp() {
  if (!pressedOnCard) return
  pressedOnCard = false
  const step = currentStep.value, el = contentRef.value
  if (!step || !el || measuring.value) return
  const w = parseFloat(el.style.width), h = parseFloat(el.style.height)
  let changed = false
  if (Number.isFinite(w) && w !== (cardFit.value.width ?? step.wWidth)) { step.wWidth = Math.round(w); cardFit.value = { ...cardFit.value, width: null }; changed = true }
  if (Number.isFinite(h) && h !== step.wHeight) { step.wHeight = Math.round(h); changed = true }
  if (changed) rememberLayout()
}
window.addEventListener('pointerdown', cardPointerDown, true)
window.addEventListener('pointerup', cardPointerUp, true)
window.addEventListener('mouseup', cardPointerUp, true)
onUnmounted(() => {
  window.removeEventListener('pointerdown', cardPointerDown, true)
  window.removeEventListener('pointerup', cardPointerUp, true)
  window.removeEventListener('mouseup', cardPointerUp, true)
})

// The place and size that the student gives to a card are kept with its state (layout): the
// card is shown the same way when the student comes back to it
function rememberLayout() {
  const step = currentStep.value, el = contentRef.value
  if (!step || !el || measuring.value) return
  const layout = { ...(taskStates.value[step.id]?.layout ?? {}) }
  if (Number.isFinite(step.x_pos) && Number.isFinite(step.y_pos)) { layout.x = step.x_pos; layout.y = step.y_pos }
  const authored = authoredSize.get(toRaw(step)) ?? {}
  const w = parseFloat(el.style.width), h = parseFloat(el.style.height)
  if (Number.isFinite(w) && w !== authored.w && w !== cardFit.value.width) layout.w = Math.round(w)
  if (Number.isFinite(h) && h !== authored.h) layout.h = Math.round(h)
  if (Object.keys(layout).length) setTask(step.id, { layout })
}

// ============================================================================
// ACTIONS ON THE SIMULATOR (card fields actions / showMe) and state restored at the end
// ============================================================================
const actionsRunning = ref(false)
const showMeActions  = computed(() => actionList(currentStep.value?.showMe))
// In a prediction card, Show me (it simulates) is offered once the prediction is saved
const showMeReady = computed(() => currentStep.value?.type !== 'predict'
  || (validationMet.value && taskState.value.prediction !== undefined))
// Comment after the result of a prediction (texts of the card predictGood / predictFar)
const predictComment = computed(() => {
  const step = currentStep.value, r = taskState.value.result
  if (!step || !r || r.good === null) return ''
  return rt(r.good ? step.predictGood : step.predictFar) || ''
})

// Show me is not offered once what it does is done: the simulation of a prediction, the goal,
// or the validation of the card
const taskAccomplished = computed(() => {
  const step = currentStep.value
  if (!step) return false
  if (step.type === 'predict') return !!taskState.value.result
  if (step.type === 'goal')    return !!taskState.value.done
  return !!step.validation && canProceed.value
})
const tutorialHasActions = (tutorial) =>
  (tutorial?.steps ?? []).some(s => actionList(s.actions).length || actionList(s.showMe).length)

let previewSnapshot = null
async function restoreSnapshot(snap = savedSnapshot()) {
  if (!snap) return
  await runActions([`selectProcessor:${snap.processor}`])
  if (snap.processorConfig && processorSignature(simState.simulatedProcess) !== processorSignature(snap.processorConfig)) {
    const config = JSON.parse(JSON.stringify(snap.processorConfig))
    delete config.name                       // the name of the simulated process is the program's
    Object.assign(simState.simulatedProcess, config)
  }
  await runActions([`selectProgram:${snap.program}`, ...(snap.N ? [`setN:${snap.N}`] : [])])
  if (snap.settings) Object.assign(simState.simulationSettings, snap.settings)
  if (snap.view) emit('requestSwitchPanel', snap.view)
}

const runActions = createActionRunner({
  simState,
  switchPanel: (name) => emit('requestSwitchPanel', name),
  snapshot: { restore: () => restoreSnapshot(previewMode.value ? previewSnapshot : savedSnapshot()) },
})

// (while the actions of a card change the simulator, the automatic simulation does not run: it only
//  follows the changes made by the student)
async function runCardActions(list) {
  if (!actionList(list).length) return
  actionsRunning.value = true
  simState.tutorialActing = true
  try { await runActions(list) } finally {
    actionsRunning.value = false
    await nextTick()
    simState.tutorialActing = false
  }
}

// The contents of a lesson ("contents": { "parts": [{ "label", "minutes", "first", "last" }], "end" }):
// the card shows its parts in order; only the first part not done can be started (a part is done when
// the student went on from its last card, which goes back to this card). When all of them are done,
// a button goes to the card "end" (e.g. the summary of the lesson)
const contents = computed(() => {
  const c = currentStep.value?.contents
  if (!isActive.value || !Array.isArray(c?.parts) || !c.parts.length) return null
  const passed = new Set(tutorialOptions.progressHistory ?? [])
  const parts = c.parts.map(p => ({ ...p, done: passed.has(p.last) }))
  const next = parts.findIndex(p => !p.done)
  const end = next === -1 && c.end ? (currentTutorial.value?.steps ?? []).find(s => s.id === c.end) ?? null : null
  const back = contentsReturn.value ? (currentTutorial.value?.steps ?? []).find(s => s.id === contentsReturn.value) ?? null : null
  return { parts, next, end, endLabel: c.endLabel, back }
})
async function startPart(k) {
  const c = contents.value
  const id = k === 'end' ? c?.end?.id : c?.parts?.[k]?.first
  const index = (currentTutorial.value?.steps ?? []).findIndex(s => s.id === id)
  if (index < 0 || (k !== 'end' && k !== c.next && !c.parts[k].done)) return
  logRecord('part', { k })
  contentsReturn.value = null
  setTask(currentStep.value.id, { solved: true })
  await goToStep(index)
}
// The part of each card (the parts of the card with contents, by the order of the file), for the bar
// of the lesson: { k, n } (k: 0-based; null outside the parts), and whether the contents can be shown
const contentsStepIndex = computed(() => (currentTutorial.value?.steps ?? []).findIndex(s => Array.isArray(s.contents?.parts) && s.contents.parts.length))
const onContents = computed(() => contentsStepIndex.value >= 0 && stepIndex.value === contentsStepIndex.value)
function partOf(stepId) {
  const steps = currentTutorial.value?.steps ?? [], at = steps.findIndex(s => s.id === stepId)
  const parts = steps[contentsStepIndex.value]?.contents?.parts ?? []
  for (let k = 0; k < parts.length; k++) {
    const a = steps.findIndex(s => s.id === parts[k].first), b = steps.findIndex(s => s.id === parts[k].last)
    if (a >= 0 && b >= a && at >= a && at <= b) return k
  }
  return null
}
watch(() => [isActive.value, currentStep.value?.id, contentsStepIndex.value, !!simState.lesson], () => {
  const step = currentStep.value
  simState.lessonPart = isActive.value && simState.lesson && step && contentsStepIndex.value >= 0
    ? { k: partOf(step.id), n: currentTutorial.value.steps[contentsStepIndex.value].contents.parts.length, onContents: stepIndex.value === contentsStepIndex.value }
    : null
}, { immediate: true })
// "Contents" in the bar of the lesson: the card with the contents, and a way back to the card left (the
// history is not changed: going to the contents is not going on from the card)
const contentsReturn = ref(null)
watch(() => simState.lessonTutorial?.nonce, () => {
  if (simState.lessonTutorial?.action !== 'contents' || !isActive.value || contentsStepIndex.value < 0) return
  if (stepIndex.value === contentsStepIndex.value) return
  contentsReturn.value = currentStep.value?.id ?? null
  goToStep(contentsStepIndex.value, { recordHistory: false })
})
async function backFromContents() {
  const index = (currentTutorial.value?.steps ?? []).findIndex(s => s.id === contentsReturn.value)
  contentsReturn.value = null
  if (index >= 0) await goToStep(index, { recordHistory: false })
}

// A choice of the card: its actions, and the choice kept with the state of the card.
// When the choices have a reply (a one-click prediction), the choice is final: its reply and the
// doneDescription of the card are shown once its actions (e.g. a simulation) are done
const choosing = ref(false)
const choiceFinal = computed(() => !!currentStep.value?.choices?.some(c => c.reply))
const choiceMade = computed(() => !currentStep.value?.choices?.length || taskState.value.choice !== undefined)
const chosenReply = computed(() => {
  const c = currentStep.value?.choices?.[taskState.value.choice]
  return c?.reply ? replyHtml(c.reply) : ''
})
async function choose(k) {
  const step = currentStep.value
  const c = step?.choices?.[k]
  if (!c || choosing.value) return
  logRecord('choice', { k })
  choosing.value = true
  try { await runCardActions(c.actions) } finally { choosing.value = false }
  setTask(step.id, { choice: k })
}

// Back in a card whose prediction was made: its results are not there any more, and its text talks
// about them. Its actions (e.g. the simulation) run again
const choiceToRepeat = (step) => step.choices?.find((c, k) => c.reply && k === taskStates.value[step.id]?.choice)
async function repeatChoice(step) {
  const c = choiceToRepeat(step)
  if (!c) return
  choosing.value = true
  try { await runCardActions(c.actions) } finally { choosing.value = false }
}

async function runShowMe() {
  await runCardActions(currentStep.value?.showMe)
  await highlightCurrent()
}

// Simulations done since the card was shown (validation simulation_done). The results of the
// simulation that validated a card are remembered: going back to the card, it is still valid
// while those results are shown (a change of program, processor... clears them)
const simulationCount = ref(0)
let   stepSimulationStart = 0
watch(() => simState.executionResults, (r) => {
  if (!r || !Object.keys(r).length) return
  simulationCount.value++
  const step = currentStep.value
  if (step?.validation?.type === 'simulation_done') setTask(step.id, { results: resultsKey(r) })
  checkTaskAfterSimulation()
})
// the results are identified by their content (the same results may be loaded again as another object)
function resultsKey(r) {
  return [simState.simulatedProcess?.name, simState.processorName, r?.total_cycles, r?.total_instructions, r?.total_iterations].join('|')
}
function resultsStillShown() {
  const r = simState.executionResults
  const key = taskStates.value[currentStep.value?.id]?.results
  return !!r && !!key && key === resultsKey(r)
}

// ============================================================================
// TASKS (cards predict and goal; questions): state per card, recorded in the lesson
// ============================================================================
// taskStates: { cardId: { prediction, predictedAt, result, last, done, best, answer, solved,
// layout, view } }, kept with the progress of the tutorial (tutorialOptions.cardStates): a card
// already solved is shown solved when the tutorial is resumed or the student goes back to it.
// In a lesson, the completed tasks are also kept in simState.lesson.done
const taskStates = ref({})
watch(taskStates, (states) => {
  const id = currentTutorial.value?.id
  if (!id || id === '__preview__') return
  tutorialOptions.cardStates = { ...(tutorialOptions.cardStates ?? {}), [id]: states }
}, { deep: true })
function loadCardStates(id, resuming) {
  const all = { ...(tutorialOptions.cardStates ?? {}) }
  if (!resuming) delete all[id]
  tutorialOptions.cardStates = all
  taskStates.value = resuming ? JSON.parse(JSON.stringify(all[id] ?? {})) : {}
}
const taskState  = computed(() => taskStates.value[currentStep.value?.id] ?? {})
const setTask    = (id, data) => { taskStates.value = { ...taskStates.value, [id]: { ...(taskStates.value[id] ?? {}), ...data } } }

// ============================================================================
// The window of a question can be moved (by its header) and resized (by its bottom right
// corner), like the cards; its place and size are kept with the state of the question (layout)
// ============================================================================
const questionPanelRef = ref(null)
const questionLayout   = ref({})        // { x, y, w, h } (px) of the current question
watch(currentStep, (step) => {
  questionLayout.value = step && isQuestionStep.value ? { ...(taskStates.value[step.id]?.layout ?? {}) } : {}
}, { immediate: true })

const questionPlaced = computed(() => Number.isFinite(questionLayout.value.x) && Number.isFinite(questionLayout.value.y))
// The width is always given (the size of the file, or the one given by the student): Vue sets
// the keys of the style at every redraw, so a manual resize is first copied into questionLayout
// a question with "position": "right" or "left" is a panel at that side, without a dark background
// ("bottom-right": at the right, at the bottom of the window)
const sideQuestion = computed(() => ['right', 'left', 'bottom-right'].includes(currentStep.value?.position))
const questionStyle = computed(() => {
  const step = currentStep.value, l = questionLayout.value, fit = questionFit.value
  // "wWidth": "rightPanel": as wide as the right panel (e.g. a long question that would need a scroll bar)
  const rightWidth = () => Math.max(440, (document.querySelector('#right-panel')?.getBoundingClientRect().width ?? 800) - 32)
  const width = l.w ?? fit?.width ?? (step?.wWidth === 'rightPanel' ? rightWidth() : sideQuestion.value ? step?.wWidth ?? 440 : 800)
  const style = { width: `${width}px`, '--card-zoom': (fit?.zoom ?? 1) * undoSmaller(textScale.value) }
  if (l.h) style.height = `${l.h}px`
  // "wTop": a question at the right starts that many pixels lower (e.g. to leave Run Simulation free)
  if (sideQuestion.value && step?.wTop) style.marginTop = `${step.wTop}px`
  if (questionPlaced.value) {
    Object.assign(style, { position: 'fixed', left: `${l.x}px`, top: `${l.y}px`, margin: 0,
                           maxHeight: `calc(100vh - ${l.y + VIEWPORT_MARGIN}px)` })
  } else if (Number.isFinite(fit?.left)) {
    Object.assign(style, { position: 'fixed', left: `${fit.left}px`, top: `${fit.top}px`, margin: 0,
                           maxHeight: `calc(100vh - ${HEADER_HEIGHT + VIEWPORT_MARGIN}px)` })
  }
  return style
})

// The print, the width and the place of a question (src/cardFit.js), once the simulator is ready and its guide
// is over. With "position": "right", the place that covers the least, near the card before; the others, at their side
const questionReady = ref(false)
const questionFit = ref(null)           // { zoom, width, left, top }; null: not measured yet (it is not shown)
function saveQuestionLayout() {
  const step = currentStep.value
  if (!step || !isQuestionStep.value) return
  const { x, y, w, h } = questionLayout.value
  const layout = {}
  if (Number.isFinite(x) && Number.isFinite(y)) { layout.x = Math.round(x); layout.y = Math.round(y) }
  if (w) layout.w = Math.round(w)
  if (h) layout.h = Math.round(h)
  setTask(step.id, { layout })
}

// The window keeps its place on the screen while it is resized (it is centred, or at the right)
function pinQuestion() {
  const el = questionPanelRef.value
  if (!el || questionPlaced.value) return
  const r = el.getBoundingClientRect()
  questionLayout.value = { ...questionLayout.value, x: r.left, y: r.top }
}
function pinQuestionToResize(e) {
  const r = questionPanelRef.value?.getBoundingClientRect()
  if (r && e.clientX > r.right - 24 && e.clientY > r.bottom - 24) pinQuestion()
}

function startQuestionDrag(e) {
  const el = questionPanelRef.value
  if (!el || e.button !== 0 || e.target.closest('button, a, input')) return
  e.preventDefault()
  const r = el.getBoundingClientRect()
  const dx = e.clientX - r.left, dy = e.clientY - r.top
  const move = (ev) => {
    questionLayout.value = { ...questionLayout.value,
      x: clamp(ev.clientX - dx, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, window.innerWidth - r.width - VIEWPORT_MARGIN)),
      y: clamp(ev.clientY - dy, HEADER_HEIGHT, Math.max(HEADER_HEIGHT, window.innerHeight - HEADER_HEIGHT - VIEWPORT_MARGIN)) }
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    saveQuestionLayout()
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

// A size given by the student with the corner of the window (the browser writes it in its style)
let questionSaveTimer = null
useResizeObserver(questionPanelRef, () => {
  const el = questionPanelRef.value
  if (!el) return
  if (!questionFit.value) return
  // it grows with the feedback of the answers: it goes up to stay inside the window
  const fit = questionFit.value, r = el.getBoundingClientRect()
  if (!questionPlaced.value && Number.isFinite(fit.top) && r.bottom > window.innerHeight - VIEWPORT_MARGIN && fit.top > HEADER_HEIGHT)
    questionFit.value = { ...fit, top: Math.max(HEADER_HEIGHT, window.innerHeight - VIEWPORT_MARGIN - r.height) }
  const bound = questionStyle.value, changed = {}
  if (el.style.width && el.style.width !== bound.width) changed.w = parseFloat(el.style.width)
  if (el.style.height && el.style.height !== (bound.height ?? '')) changed.h = parseFloat(el.style.height)
  if (!Object.keys(changed).length) return
  questionLayout.value = { ...questionLayout.value, ...changed }
  clearTimeout(questionSaveTimer)
  questionSaveTimer = setTimeout(saveQuestionLayout, 300)
})

// A smaller browser window: the question stays inside it
function keepQuestionInside() {
  if (!questionPlaced.value) return
  const el = questionPanelRef.value, l = questionLayout.value
  const w = el?.getBoundingClientRect().width ?? l.w ?? 0
  questionLayout.value = { ...l,
    x: clamp(l.x, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, window.innerWidth - w - VIEWPORT_MARGIN)),
    y: clamp(l.y, HEADER_HEIGHT, Math.max(HEADER_HEIGHT, window.innerHeight - HEADER_HEIGHT - VIEWPORT_MARGIN)) }
}
window.addEventListener('resize', keepQuestionInside)
const formatNumber = (v) => (typeof v === 'number' ? fmtNum(Number(v.toFixed(3))) : String(v ?? '…'))

// the card shown, for the record of the lesson
watch(() => [isActive.value, currentStep.value?.id], () => {
  if (isActive.value && currentStep.value) setLogCard(currentStep.value.id, currentStep.value.type ?? 'step')
}, { immediate: true })

function markTask(id, data = {}) {
  logRecord('task', { task: id, ...data })
  const lesson = simState.lesson
  if (!lesson || !(lesson.tasks ?? []).includes(id)) return
  lesson.done = { ...(lesson.done ?? {}), [id]: { ...(lesson.done?.[id] ?? {}), ...data, done: true } }
}

const predictionInput = ref('')
const validPrediction = computed(() => predictionInput.value.trim() !== '' &&
  Number.isFinite(Number(predictionInput.value.replace(',', '.'))))
function savePrediction() {
  if (!validPrediction.value || taskState.value.result) return
  setTask(currentStep.value.id, { prediction: Number(predictionInput.value.replace(',', '.')), predictedAt: simulationCount.value })
}

function checkTaskAfterSimulation() {
  const step = currentStep.value
  if (!isActive.value || !step) return
  const st = taskStates.value[step.id] ?? {}
  if (step.type === 'predict' && st.prediction !== undefined && !st.result && simulationCount.value > st.predictedAt) {
    const actual = tutorialValue(step.predictValue ?? 'cyclesPerIter', simState)?.value ?? null
    const tol = step.tolerance === undefined ? null : Number(step.tolerance)
    const good = tol === null || actual === null ? null : Math.abs(actual - st.prediction) <= tol + 1e-9
    setTask(step.id, { result: { actual, good } })
    markTask(step.id, { prediction: st.prediction, actual })
  }
  if (step.type === 'goal') {
    if (step.program && simState.simulatedProcess?.name !== step.program) {
      setTask(step.id, { last: { ok: false, message: t('the goal is for program {p}', { p: step.program }), values: {} } })
      return
    }
    const { ok, values, error } = evaluateCondition(step.goal, simState)
    const last = { ok, values, message: error ? t('condition error: {e}', { e: error }) : '' }
    if (!ok) { setTask(step.id, { last }); return }
    const value = step.best ? tutorialValue(step.best, simState)?.value ?? null : null
    const better = value !== null && (st.best === undefined ||
      ((step.bestMode ?? 'min') === 'min' ? value < st.best : value > st.best))
    const best = better ? value : st.best
    setTask(step.id, { last, done: true, best })
    markTask(step.id, { values, ...(best !== undefined ? { best } : {}) })
  }
}

// While a card is shown, the lesson allows what the card lists (e.g. "processor.rob"), and the
// dependence graph window opens where the card says ("graphWindow": "top-right" or "bottom-left")
watch(() => [isActive.value, currentStep.value], () => {
  const step = currentStep.value
  simState.graphWindowPlace = isActive.value ? (step?.graphWindow ?? '') : ''
  simState.lessonAllow = isActive.value && step ? [...(step.allow ?? [])] : []
  // "lock": what the card does not let the student change (program, N, Rep), and "simulation":
  // options of the simulation fixed while the card is shown (e.g. { "speculation": "wrong-path" })
  simState.lessonLock = isActive.value && step ? [...(step.lock ?? [])] : []
  simState.lessonSimulation = isActive.value && step?.simulation ? { ...step.simulation } : null
  // "chain": [1, 2, 4], the instructions of a cyclic chain, marked in the Program panel while the card is shown
  simState.chainCard = isActive.value && Array.isArray(step?.chain) ? [...step.chain] : null
  // "focus": the panels of the simulator are blurred and cannot be used: only the card is read
  document.body.classList.toggle('tutorial-focus', isActive.value && !!step?.focus)
  if (!(isActive.value && step?.sideWidth === 'card')) simState.sideWidthRequest = null
  predictionInput.value = step ? String(taskStates.value[step.id]?.prediction ?? '') : ''
})

// A "focus" card: the keys do not reach the panels of the simulator (only the card and the header)
function focusKeys(e) {
  if (!document.body.classList.contains('tutorial-focus')) return
  if (e.target?.closest?.('.tutorial-overlay, .question-overlay, header, #lesson-bar-slot, .lesson-overlay')) return
  if (e.key === 'Tab') return
  e.stopImmediatePropagation()
}
window.addEventListener('keydown', focusKeys, true)
onUnmounted(() => { window.removeEventListener('keydown', focusKeys, true); document.body.classList.remove('tutorial-focus') })

// The replay of the record of a student (author mode): the answer that the student wrote is written
// and submitted again in the card, and the help that the student used is used again
watch(() => simState.lessonReplayCard?.nonce, async () => {
  const r = simState.lessonReplayCard
  if (r?.kind === 'reset') {                       // going to an event: the card as not seen yet
    const states = { ...taskStates.value }
    delete states[r.card]
    taskStates.value = states
    return
  }
  const step = currentStep.value
  if (!r || !step || step.id !== r.card) return
  if (r.kind === 'help') { await useHelp(r.help); return }
  if (r.kind !== 'answer' || step.type !== 'question') return
  if (questionAnswered.value) retryQuestion()
  await nextTick()
  if (isMultiNumeric.value) numericAnswers.value = [].concat(r.value ?? []).map(String)
  else if (isNumericQuestion.value) numericAnswer.value = String(r.value ?? '')
  else selectedAnswers.value = [].concat(r.value ?? []).map(Number)
  await nextTick()
  submitAnswer()
})

// The lesson starts and stops its tutorial
watch(() => simState.lessonTutorial?.nonce, async () => {
  const request = simState.lessonTutorial
  if (!request || request.action === 'contents') return          // (the contents: see below)
  if (request.action === 'stop') {
    if (currentTutorial.value) await endTutorial(true)
    return
  }
  const { id } = request
  if (request.action === 'jump') {                 // author mode: go to a card of the lesson
    if (currentTutorial.value?.id !== id) await startTutorial(id)
    else if (!isActive.value) resumeTutorial()
    await nextTick()
    await jumpToCard(request.stepId)
    return
  }
  if (request.action === 'resume' && currentTutorial.value?.id === id) {
    if (!isActive.value) resumeTutorial()
    return
  }
  if (!tutorialOptions.available.some(t => t.id === id)) {
    try {
      const t = JSON.parse(localStorage.getItem(`tutorial.${id}`))
      tutorialOptions.available = [...tutorialOptions.available, { id, name: t.name, description: t.description }]
    } catch (e) { console.error('👨‍🎓❌ Lesson tutorial not found:', e); return }
  }
  if (currentTutorial.value && isActive.value) await endTutorial(true)
  await startTutorial(id)
})

// After a lesson, forget the tutorials whose files it removed (embedded in the lesson)
watch(() => simState.lesson, (lesson) => {
  if (lesson) return
  tutorialOptions.available = tutorialOptions.available.filter(t => localStorage.getItem(`tutorial.${t.id}`) !== null)
})

// Validations on the state of the simulator
function extraValidation(v) {
  switch (v.type) {
    case 'simulation_done': {        // a simulation done in this card (or remembered), whose results are shown
      const r = simState.executionResults
      return !!r && Object.keys(r).length > 0 && (simulationCount.value > stepSimulationStart || resultsStillShown())
    }
    case 'chain_selected':  return simState.analysisView?.chain === v.value
    case 'graph_open':      return !!simState.analysisView?.graphOpen
    case 'timeline_option': return v.value === 'critical' ? !!simState.timelineCriticalPathEnabled : true
    case 'results_stored':  {        // a stored result of each program of the list
      const stored = simState.storedResultPrograms ?? []
      return [].concat(v.value ?? []).every(p => stored.includes(p))
    }
    default:                return true
  }
}

const clearHighlights = () => {
  document.querySelectorAll('.tutorial-highlighted').forEach(el => {
    el.classList.remove('tutorial-highlighted', 'tutorial-highlight-pulse')
  })
}

// A question answered before: its answer is shown again (answered)
function restoreAnswer() {
  const answer = taskState.value.answer
  // "prefillFrom": the numbers answered in another question (e.g. a prediction) are written in the
  // inputs of this one, still to be checked and submitted
  const from = currentStep.value?.prefillFrom
  if ((answer === undefined || !taskState.value.solved) && from && isMultiNumeric.value && !numericAnswers.value.length) {
    const given = taskStates.value[from]?.answer
    if (Array.isArray(given)) numericAnswers.value = given.map(v => (v === null || v === undefined ? '' : String(v)))
  }
  if (answer === undefined || !taskState.value.solved) return
  if (isMultiNumeric.value) {
    numericAnswers.value = (Array.isArray(answer) ? answer : []).map(String)
    submittedNumerics.value = [...numericAnswers.value]
  }
  else if (Array.isArray(answer)) selectedAnswers.value = [...answer]
  else { numericAnswer.value = String(answer); submittedNumeric.value = String(answer) }
  questionAnswered.value = true
}

// DEMO of a card: "demo": { "label", "steps": [...], "after": [actions] }. The card hides, a large cursor
// moves over the simulator and acts on it, with a caption; the student only watches (Stop ends it).
// Steps: { "do": "actions", "actions" } | { "do": "click", "target" } | { "do": "highlight", "target", "ms" }
// | { "do": "select", "target", "value", "cursor": false } | { "do": "wait", "ms" } | { "do": "waitPlay" }
// (until the Cache panel stops playing); each step can have "say" (the caption) and "ms" (a pause after it)
const demo = reactive({ running: false, x: 0, y: 0, pressing: false, caption: '' })
let demoStopped = false
const demoMarked = new Set()
const demoCaptionStyle = computed(() => {
  if (currentStep.value?.demo?.caption === 'bottom') {
    const w = Math.min(640, window.innerWidth - 24)
    return { left: `${(window.innerWidth - w) / 2}px`, bottom: '16px', width: `${w}px`, fontSize: '1.15rem', textAlign: 'center' }
  }
  const w = 380
  const left = Math.min(window.innerWidth - w - 12, demo.x + 34), top = Math.min(window.innerHeight - 120, demo.y + 34)
  return { left: `${Math.max(12, left)}px`, top: `${Math.max(HEADER_HEIGHT, top)}px`, maxWidth: `${w}px` }
})
async function demoSleep(ms) {
  const end = performance.now() + ms
  while (performance.now() < end) {
    if (demoStopped) throw new Error('demo stopped')
    await delay(Math.min(100, end - performance.now()))
  }
  if (demoStopped) throw new Error('demo stopped')
}
async function demoElement(selector, ms = 4000) {
  const end = performance.now() + ms
  for (;;) {
    let el = null
    try { el = [...document.querySelectorAll(selector)].find(e => e.getClientRects().length > 0) ?? null } catch { return null }
    if (el || performance.now() > end) return el
    await demoSleep(100)
  }
}
async function demoMove(selector) {
  const el = await demoElement(selector)
  if (!el) return null
  const r = el.getBoundingClientRect()
  demo.x = r.left + r.width / 2
  demo.y = r.top + r.height / 2
  await demoSleep(850)
  return el
}
function demoMark(selector, on) {
  let els = []
  try { els = [...document.querySelectorAll(selector)] } catch { return }
  for (const el of els) {
    el.classList.toggle('demo-mark', on)
    if (on) demoMarked.add(el); else demoMarked.delete(el)
  }
}
async function demoPress() { demo.pressing = true; await demoSleep(220); demo.pressing = false }
async function startDemo() {
  const step = currentStep.value, d = step?.demo
  if (!d || demo.running) return
  demoStopped = false
  demo.x = window.innerWidth / 2; demo.y = window.innerHeight / 2; demo.caption = ''
  demo.running = true
  logRecord('demo', { start: true })
  let finished = false
  try {
    for (const s of d.steps ?? []) {
      demo.caption = s.say ? rt(s.say) : ''
      if (s.do === 'actions') await runCardActions(s.actions)
      else if (s.do === 'click') {
        const el = await demoMove(s.target)
        if (el) { await demoPress(); el.click() }
      } else if (s.do === 'highlight') {
        if (s.cursor !== false) await demoMove(s.target)
        demoMark(s.target, true)
        await demoSleep(s.ms ?? 1500)
        demoMark(s.target, false)
        continue
      } else if (s.do === 'select') {
        const el = s.cursor === false ? await demoElement(s.target) : await demoMove(s.target)
        if (el) {
          if (s.cursor !== false) await demoPress()
          el.value = String(s.value)
          el.dispatchEvent(new Event('input', { bubbles: true }))
          el.dispatchEvent(new Event('change', { bubbles: true }))
        }
      } else if (s.do === 'waitPlay') {
        const end = performance.now() + (s.max ?? 60000)
        await demoSleep(300)
        while (simState.cacheTracePlaying && performance.now() < end) await demoSleep(200)
      } else if (s.do === 'wait') { await demoSleep(s.ms ?? 1000); continue }
      await demoSleep(s.ms ?? 500)
    }
    finished = true
    setTask(step.id, { demoDone: true })
  } catch { /* stopped */ } finally {
    for (const el of [...demoMarked]) el.classList.remove('demo-mark')
    demoMarked.clear()
    demo.caption = ''
    demo.running = false
    logRecord('demo', { end: true, finished })
    if (d.after?.length) await runCardActions(d.after)
  }
}
function stopDemo() { demoStopped = true }
function demoKeys(e) {
  if (!demo.running) return
  if (e.key === 'Escape') stopDemo()
  if (e.key !== 'Tab') { e.preventDefault(); e.stopImmediatePropagation() }
}
window.addEventListener('keydown', demoKeys, true)
onUnmounted(() => { window.removeEventListener('keydown', demoKeys, true); demoStopped = true })
watch(currentStep, () => { if (demo.running) stopDemo() })

// GUIDE of a card: "guide": { "stops": [...] } (CardGuide.vue). It starts by itself the first time that
// the card is shown, and the card appears after the last stop, with a button to see the guide again.
// "doneGuide": the same, once the validation of the card is met and its prediction made (e.g. the results)
const guiding = ref(null)              // null | 'guide' | 'doneGuide'
const simulationAwaited = ref(false)   // the guide ended clicking Run Simulation: the card waits for the doneGuide
let awaitTimer = null
function awaitSimulation(on) {
  clearTimeout(awaitTimer)
  simulationAwaited.value = on
  if (on) awaitTimer = setTimeout(() => { simulationAwaited.value = false }, 10000)     // (e.g. a failed simulation)
}
const doneGuideReady = computed(() => {
  const step = currentStep.value
  return !!step?.doneGuide && isActive.value && !taskState.value.doneGuideDone && !simState.lesson?.replay && !guiding.value &&
         (!step.guide || !!taskState.value.guideDone) && !placing.value && !choosing.value && choiceMade.value && validationMet.value &&
         (!isQuestionStep.value || (questionAnswered.value && isQuestionCorrect.value))       // (a question: once it is answered right)
})
const doneGuideDue = computed(() => doneGuideReady.value || simulationAwaited.value)
watch(doneGuideReady, (ready) => { if (ready) { awaitSimulation(false); guideFrom.value = 0; guiding.value = 'doneGuide' } })
// a question with a guide not seen yet (not in the replay of a record: nobody would click on it)
const questionGuideDue = computed(() => isQuestionStep.value && !!currentStep.value?.guide && !taskState.value.guideDone && !simState.lesson?.replay)
// the button that shows it again ("again" of the guide: another text, e.g. for an animation)
const guideAgainLabel = computed(() => {
  const again = currentStep.value?.guide?.again ?? currentStep.value?.doneGuide?.again
  return again ? `🔁 ${rt(again)}` : `👁 ${t('See the explanation again')}`
})
function startGuide(from = 0) { guideFrom.value = from; guiding.value = 'guide' }

// A card of style "guide": after the stops of its guide, its own stop, with its text, choices and buttons
const guideFrom = ref(0)               // the stop where the guide starts (the last one, coming back from the card)
const cardReady = ref(false)           // the actions of the card are done
const guidePhase = computed(() => {
  if (guiding.value || !asGuide.value) return guiding.value
  return isActive.value && cardReady.value && !placing.value && !doneGuideDue.value && (!currentStep.value.guide || taskState.value.guideDone) ? 'card' : null
})
// the guide leads to the card (it does not end going on to the next card, or with a click, or with the
// results already there: then the doneGuide follows)
const guideToCard = computed(() => {
  const step = currentStep.value, last = step?.guide?.stops.at(-1)
  return asGuide.value && !!last && !last.next && !last.click && !(step.doneGuide && !step.choices?.length && !step.validation)
})
const guideTotal = computed(() => {
  const step = currentStep.value
  if (guiding.value === 'doneGuide') return step.doneGuide.stops.length
  if (guiding.value === 'guide') return step.guide.stops.length + (guideToCard.value ? 1 : 0)
  return guideToCard.value ? step.guide.stops.length + 1 : 0
})
// what it shows: its "targets", or the ones of the last stop of its guide; once it is done, the results
const cardStop = computed(() => {
  const step = currentStep.value, own = step.targets ?? step.guide?.stops.at(-1).targets ?? []
  const done = taskState.value.doneGuideDone ? step.doneGuide?.stops.at(-1).targets : null
  // (coming back to a prediction: its result, instead of the question)
  const result = done && step.choices?.length && step.doneDescription
  return { card: true, text: result ? '' : step.description, wide: step.wide, targets: done ?? own, otherTargets: own, ...(done ? {} : { mark: step.mark, link: step.link }) }
})
function guideBack() {
  if (guidePhase.value === 'card' && guideToCard.value) startGuide(currentStep.value.guide.stops.length - 1)
  else previousStep()
}
async function guideAgain() {
  const step = currentStep.value
  // (it starts from the program, N... of the card, and not from the ones of its last results)
  if (step.guide && !asGuide.value) { await runCardActions(step.actions); if (currentStep.value !== step) return }
  // (the results of a prediction are simulated again: coming back to the card, they are not there)
  const chosen = asGuide.value && step.doneGuide ? step.choices?.[taskState.value.choice] : null
  if (chosen) { await runCardActions(chosen.actions); if (currentStep.value !== step) return }
  setTask(step.id, { doneGuideDone: false })
  if (step.guide) startGuide()
}
function endGuide() {
  const step = currentStep.value, which = guiding.value
  if (!step || !which) return
  const last = step[which].stops.at(-1)
  if (which === 'guide' && last.click && step.doneGuide) awaitSimulation(true)
  rememberPlace()
  guiding.value = null
  guideFrom.value = 0
  setTask(step.id, { [`${which}Done`]: true })
  if (last.next && successorSteps.value.length && canProceed.value) nextStep(successorSteps.value[0].id)
  else if (which === 'guide' && !asGuide.value && step.guide.end && !choiceToRepeat(step)) {     // (the guide has changed what the card must not cover)
    placing.value = true
    // (its simulations are done; what it has drawn on the timeline gets its final state)
    runCardActions(actionList(step.guide.end).filter(a => a.startsWith('timeline:')))
      .then(async () => { if (currentStep.value === step) await highlightCurrent() }).finally(() => { if (currentStep.value === step) placing.value = false })
  }
  else if (which === 'guide' && !asGuide.value && choiceToRepeat(step)) {       // (the explanation, seen again)
    placing.value = true
    repeatChoice(step).then(async () => { if (currentStep.value === step) await highlightCurrent() })
      .finally(() => { if (currentStep.value === step) placing.value = false })
  }
  else if (which === 'doneGuide' && step.doneGuide.end) {         // (e.g. back to the results, after the timeline)
    placing.value = true
    runCardActions(actionList(step.doneGuide.end))
      .then(async () => { if (currentStep.value === step) await highlightCurrent() }).finally(() => { if (currentStep.value === step) placing.value = false })
  }
}
// (what an animation of the timeline hides or draws is only for its card)
watch(currentStep, () => {
  // eslint-disable-next-line no-unused-vars
  const { reveal, brace, cursor, spans, marks, rows, cols, bottomRow, ...rest } = simState.timelineLesson ?? {}
  if (reveal || brace || spans || marks || rows || cols || bottomRow !== undefined) simState.timelineLesson = rest
  // (the rows of some iterations: a card that does not ask for them shows all the rows)
  if (simState.timelineLesson?.iterations && !(currentStep.value?.actions ?? []).some(a => String(a).startsWith('timeline:iterations='))) {
    // eslint-disable-next-line no-unused-vars
    const { iterations, ...others } = simState.timelineLesson
    simState.timelineLesson = others
  }
  if (simState.timelineLesson?.scaleIterations && !(currentStep.value?.actions ?? []).some(a => String(a).startsWith('timeline:scaleIterations='))) {
    // eslint-disable-next-line no-unused-vars
    const { scaleIterations, ...others } = simState.timelineLesson
    simState.timelineLesson = others
  }
  // (the view Step by step, too: a card that does not ask for it shows the detailed view)
  if (simState.lesson && simState.timelineView === 'step' && !(currentStep.value?.actions ?? []).includes('timeline:view=step'))
    simState.timelineView = 'detailed'
  simState.timelineCardNonce++         // (each card starts with the timeline in Fit)
}, { flush: 'sync' })
watch([currentStep, isActive], () => { guiding.value = null; guideFrom.value = 0; awaitSimulation(false) })
// A question is measured and placed when it is going to be shown
const questionShown = computed(() => isQuestionStep.value && isActive.value && questionReady.value && !guiding.value && !questionGuideDue.value)
watch(questionShown, (shown) => { if (shown && !questionFit.value) fitQuestion() }, { flush: 'post' })
// another size of the window, or of the text (A-/A+): the card is fitted again
let refitTimer = null
function refitCard() {
  clearTimeout(refitTimer)
  refitTimer = setTimeout(() => { if (questionShown.value && questionFit.value) fitQuestion() }, 200)
}
window.addEventListener('resize', refitCard)
onUnmounted(() => { clearTimeout(refitTimer); window.removeEventListener('resize', refitCard) })
watch(textScale, () => { if (isQuestionStep.value) refitCard(); else if (isActive.value && currentStep.value) nextTick(positionCurrentTooltip) })
async function fitQuestion() {
  const step = currentStep.value
  await nextTick()
  const el = questionPanelRef.value
  if (!el || currentStep.value !== step) return
  const l = questionLayout.value, panel = document.querySelector('#right-panel')?.getBoundingClientRect()
  if (l.w || l.h || questionPlaced.value || step.wWidth === 'rightPanel' || !panel?.width) { questionFit.value = { zoom: 1 }; return }
  const free = step.position === 'right' && !step.wTop
  const obstacles = sideQuestion.value ? contentObstacles(null) : []
  const place = (width, height, tallest) => {
    if (free) {
      const { left, top } = placeInEmptyZone(panel, width, height, 'inside-right', null, obstacles, lastCard, tallest)
      return { left, top, covered: coveredArea(mainOnes(obstacles), left, top, width, height), move: moveFrom(lastCard, left, top, width, height) }
    }
    const r = el.getBoundingClientRect()
    return { covered: coveredArea(obstacles, r.left, r.top, r.width, r.height) }
  }
  const scale = Math.max(1, textScale.value), widen = free || !sideQuestion.value   // (A−: as the normal size)
  const width = (sideQuestion.value ? step.wWidth ?? 440 : 800) * (widen ? scale : 1)
  const options = cardOptions(el, { width, maxWidth: Math.max(width, panel.width - 2 * VIEWPORT_MARGIN), widen, scale, cases: questionCases(step, el), place })
  const { zoom, width: w, left, top } = chooseFit(options, window.innerHeight * 0.65, window.innerHeight - (sideQuestion.value && !free ? 112 : HEADER_HEIGHT + VIEWPORT_MARGIN))
  questionFit.value = { zoom, width: w, left, top }
  // (Vue writes only what changes: the last size measured is not the one chosen)
  setCardSize(el, w, zoom)
}
watch([currentStep, isActive], () => { cardReady.value = false }, { flush: 'sync' })
watch(currentStep, () => { rememberPlace(); questionReady.value = false; questionFit.value = null }, { flush: 'sync' })

// STOP AT AN ACCESS of the Cache panel: "cacheStop": { "step": N, "selector": "...", "title", "text" }.
// When the student reaches the access N (or passes it: the panel goes back to N), the elements of
// "selector" blink and a message is shown; the card cannot be left until it is closed (Understood)
const cacheStopShown = ref(false)
let cacheStopEls = []
const cacheStopNeeded = computed(() => !!currentStep.value?.cacheStop && !taskState.value.cacheStopped)
watch(() => simState.cacheTraceStep, async (n) => {
  const step = currentStep.value, stop = step?.cacheStop
  if (!isActive.value || !stop || taskState.value.cacheStopped || cacheStopShown.value || !(n >= stop.step)) return
  if (n > stop.step) { simState.cacheTraceRequest = { ...(simState.cacheTraceRequest ?? {}), step: stop.step }; await delay(300) }
  if (currentStep.value !== step) return
  cacheStopShown.value = true
  await nextTick()
  try { cacheStopEls = stop.selector ? [...document.querySelectorAll(stop.selector)] : [] } catch { cacheStopEls = [] }
  for (const el of cacheStopEls) el.classList.add('tutorial-highlighted', 'tutorial-highlight-pulse', 'cache-stop-target')
})
function flashCacheStop() {
  const box = document.getElementById('tutorial-cache-stop')
  box?.classList.remove('cache-stop-shake'); void box?.offsetWidth; box?.classList.add('cache-stop-shake')
}
function closeCacheStop(done = true) {
  for (const el of cacheStopEls) el.classList.remove('tutorial-highlighted', 'tutorial-highlight-pulse', 'cache-stop-target')
  cacheStopEls = []
  cacheStopShown.value = false
  if (done && currentStep.value) setTask(currentStep.value.id, { cacheStopped: true })
}
// while the message is shown, the keys only close it (Enter, Escape)
function cacheStopKeys(e) {
  if (!cacheStopShown.value) return
  if (e.key === 'Enter' || e.key === 'Escape') closeCacheStop()
  if (e.key !== 'Tab') { e.preventDefault(); e.stopImmediatePropagation() }
}
window.addEventListener('keydown', cacheStopKeys, true)
onUnmounted(() => window.removeEventListener('keydown', cacheStopKeys, true))
watch(currentStep, () => { if (cacheStopShown.value) closeCacheStop(false) })

// EXPLORATION MODE: a card with "explore" (true, or "required" to continue) has an Explore button
// that hides the card so that the student can explore the simulator; a button at the bottom right
// (with a message at first) shows the card again. exploreActions run when the exploration starts
// (e.g. a larger timeline) and exploreEndActions when it ends.
const exploring   = ref(false)
const exploreHint = ref(false)
let exploreHintTimer = null
const exploreNeeded = computed(() => ['required', 'auto'].includes(currentStep.value?.explore) && !taskState.value.explored)
// While exploring, a click anywhere else closes the hint and makes the button Continue smaller; the
// button can be dragged to another place (kept for the next explorations)
const exploreCompact = ref(false)
const explorePos = ref(null)            // { left, top } (px) of the button, once it is placed (or moved)
const exploreIntro = ref(false)         // the button appears large…
const exploreMoving = ref(false)        // …and glides to its place, getting smaller
const explorePlace = computed(() => (explorePos.value ? { left: `${explorePos.value.left}px`, top: `${explorePos.value.top}px`, right: 'auto', bottom: 'auto' } : {}))
function exploreOutside(e) {
  if (!exploring.value || !exploreHint.value || e.target?.closest?.('.explore-done')) return
  exploreHint.value = false
}
// When the hint of the exploration closes, the button Continue appears, large, at its usual place
// (bottom right) and glides to the corner of the window farthest from the panel that the card is about
// (the one that covers the least of the simulator, among the corners outside that panel), getting smaller
async function placeExploreButton() {
  exploreCompact.value = false
  explorePos.value = null
  exploreIntro.value = true
  await nextTick()
  const box = document.querySelector('.explore-done')
  if (!box || !exploring.value) { exploreIntro.value = false; return }
  const start = box.getBoundingClientRect()
  explorePos.value = { left: start.left, top: start.top }
  await delay(450)
  if (!exploring.value) return
  const step = currentStep.value
  const ref0 = step ? cardReference(step)?.refRect : null
  const w = 120, h = 34, m = VIEWPORT_MARGIN
  const corners = [{ left: m, top: HEADER_HEIGHT + m }, { left: window.innerWidth - w - m, top: HEADER_HEIGHT + m },
                   { left: m, top: window.innerHeight - h - m }, { left: window.innerWidth - w - m, top: window.innerHeight - h - m }]
  const obstacles = contentObstacles(null)
  const cx = ref0 ? (ref0.left + ref0.right) / 2 : window.innerWidth / 2, cy = ref0 ? (ref0.top + ref0.bottom) / 2 : window.innerHeight / 2
  const inside = (c) => !!ref0 && c.left < ref0.right && c.left + w > ref0.left && c.top < ref0.bottom && c.top + h > ref0.top
  const best = corners.map(c => ({ ...c, inside: inside(c), covered: coveredArea(obstacles, c.left, c.top, w, h), far: Math.hypot(c.left + w / 2 - cx, c.top + h / 2 - cy) }))
    .sort((a, b) => (a.inside - b.inside) || (a.covered - b.covered) || (b.far - a.far))[0]
  exploreMoving.value = true
  exploreIntro.value = false
  exploreCompact.value = true
  explorePos.value = { left: best.left, top: best.top }
  await delay(1000)
  exploreMoving.value = false
}
watch(exploreHint, (open, before) => { if (exploring.value && before && !open) placeExploreButton() })
document.addEventListener('pointerdown', exploreOutside, true)
onUnmounted(() => document.removeEventListener('pointerdown', exploreOutside, true))
let exploreDragged = false
function exploreDragStart(e) {
  if (e.button !== 0) return
  const box = e.currentTarget.closest('.explore-done').getBoundingClientRect()
  const btn = e.currentTarget.getBoundingClientRect()
  const dx = e.clientX - box.left, dy = e.clientY - box.top, x0 = e.clientX, y0 = e.clientY
  exploreDragged = false
  const move = (ev) => {
    if (!exploreDragged && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return
    exploreDragged = true
    exploreCompact.value = true
    exploreMoving.value = false
    explorePos.value = { left: clamp(ev.clientX - dx, 0, window.innerWidth - btn.width / 2), top: clamp(ev.clientY - dy, HEADER_HEIGHT, window.innerHeight - btn.height / 2) }
  }
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}
function exploreDoneClick() {
  if (exploreDragged) { exploreDragged = false; return }     // the end of a drag, not a click
  endExplore()
}

async function startExplore() {
  const step = currentStep.value
  if (!step) return
  rememberLayout()
  exploring.value = true
  exploreCompact.value = false
  // (the hint at its usual place, not at the corner where the button Continue was left)
  explorePos.value = null
  exploreMoving.value = false
  exploreHint.value = true
  clearTimeout(exploreHintTimer)
  // a hint written by the card (how to explore) stays until it is closed; the general one, 10 s
  if (!step.exploreHint) exploreHintTimer = setTimeout(() => { exploreHint.value = false }, 10000)
  await runCardActions(step.exploreActions)
}
async function endExplore() {
  const step = currentStep.value
  exploring.value = false
  exploreHint.value = false
  if (!step) return
  setTask(step.id, { explored: true })
  await runCardActions(step.exploreEndActions)
}
watch(currentStep, () => { exploring.value = false; exploreHint.value = false })

// While the actions of a card run, the card is not shown (a small notice is): it appears at its
// final place when the simulator is ready, instead of moving
const placing = ref(false)

// ---- State of the simulator at the card, computed from the tutorial file (lessonState.js) ----
// The parts hidden by a lesson are always those of the card (the reveal/hide of the cards before
// it, in the file); resuming the tutorial or going back, also the processor, program, side panel,
// program view, panel and timeline settings (only what differs is changed)
let restoring = false
async function applyCardState() {
  const step = currentStep.value
  const steps = currentTutorial.value?.steps
  if (!step || !steps) return
  const lesson = simState.lesson
  let initial = lesson?.initialHidden
  if (lesson && !initial) {
    try { initial = JSON.parse(localStorage.getItem(`lesson.${lesson.id}`))?.hidden } catch { initial = null }
  }
  const state = cardState(steps, stepIndex.value, initial ?? [])
  if (lesson && lesson.tutorial === currentTutorial.value.id)
    lesson.hidden = state.hidden.filter(part => part in LESSON_PARTS)
  if (!restoring) return
  restoring = false
  // (the simulator as the card leaves it: the cards before it and its own actions; its actions, run
  // later, change nothing then, instead of a program or a view of an older card shown for a moment)
  const after = cardState(steps, stepIndex.value + 1, initial ?? [])
  // (the options of the timeline, all of them: one left by the card seen before, e.g. bare=on of a card
  //  that a jump skips, would stay, and the timeline would not take clicks)
  simState.timelineLesson = timelineOptionsOf(timelineActions(after))
  let stored = null
  try { stored = JSON.parse(localStorage.getItem(`processor.${after.processor ?? simState.processorName}`)) } catch { stored = null }
  const acts = restoreActions(after, simState, stored)
  const view = taskStates.value[step.id]?.view
  if (view === 'timelineComponent') acts.push(...timelineActions(after))
  else if (view) emit('requestSwitchPanel', view)
  if (acts.length) {
    if (step.type !== 'question') placing.value = true
    await runCardActions(acts)
  }
}

const showCurrentStep = async () => {
  await applyCardState()
  if (currentStep.value?.type === 'question') {
    placing.value = false
    restoreAnswer()
    clearHighlights()
    highlightElement.value = null
    stepSimulationStart = simulationCount.value
    const question = currentStep.value
    // (the question comes at its place when the simulator is ready, and not later than some seconds)
    const late = setTimeout(() => { if (currentStep.value === question) questionReady.value = true }, 4000)
    try { await runCardActions(question.actions) } finally { clearTimeout(late) }
    if (currentStep.value !== question) return
    questionReady.value = true
    recordView()
    if (questionGuideDue.value && isActive.value) startGuide()
    return
  }

  stepSimulationStart = simulationCount.value

  // Execute step action (old single action) and the actions of the card
  if (currentStep.value.action) {
    try {
      await currentStep.value.action()
      await nextTick()
      await delay(300)
    } catch (e) {
      console.error('👨‍🎓❌ Step action error:', e)
    }
  }
  const step = currentStep.value
  placing.value = actionList(step.actions).length > 0
  try {
    await runCardActions(step.actions)
    if (currentStep.value !== step) return       // the student moved on meanwhile
    // (a guide that is not shown, e.g. coming back to the card: the simulator, as the guide leaves it)
    if (step.guide?.end && (taskStates.value[step.id]?.guideDone || simState.lesson?.replay)) {
      choosing.value = true     // its simulation is not blocked by a pending choice
      try { await runCardActions(step.guide.end) } finally { choosing.value = false }
      if (currentStep.value !== step) return
    }
    if (choiceToRepeat(step)) {
      placing.value = true
      await repeatChoice(step)
      if (currentStep.value !== step) return
    }
    await highlightCurrent()
  } finally {
    if (currentStep.value === step) { placing.value = false; cardReady.value = true }
  }
  setupValidationListeners()
  setupButtonClickTracking()
  recordView()
  // "guide": it starts by itself (the first time); not in the replay of a record: nobody would click on it
  if (step.guide && isActive.value && currentStep.value === step && !taskStates.value[step.id]?.guideDone) {
    if (simState.lesson?.replay) setTask(step.id, { guideDone: true })
    else startGuide()
  // (the page was loaded again before the results: back to the stop that asks for the simulation)
  } else if (asGuide.value && isActive.value && currentStep.value === step && step.guide?.stops.at(-1).click && !validationMet.value && !taskState.value.doneGuideDone && !simState.lesson?.replay)
    startGuide(step.guide.stops.length - 1)
  // "explore": "auto": the exploration starts by itself (the first time)
  if (step.explore === 'auto' && !taskStates.value[step.id]?.explored) startExplore()
}

// The panel shown with each card (after its actions, or chosen by the student): going back to
// the card, that panel is shown again
function recordView() {
  const step = currentStep.value
  if (step && isActive.value) setTask(step.id, { view: props.activeView })
}
watch(() => props.activeView, () => { if (!actionsRunning.value) recordView() })

// A card is solved as soon as it can be left (its validation, prediction or goal is met)
watch(canProceed, (ok) => {
  const step = currentStep.value
  if (ok && step && isActive.value && step.type !== 'question' && !taskStates.value[step.id]?.solved)
    setTask(step.id, { solved: true })
})

// Highlight the element(s) of the selector of the card (a list of selectors may match several
// elements, e.g. two rows of the program) and place the card next to the first one
async function highlightCurrent() {
  clearHighlights()
  const sel = currentStep.value?.selector
  if (!sel) { highlightElement.value = null; await nextTick(); await positionCurrentTooltip(); return }

  let elements = []
  if (sel.includes(':contains(')) {
    const match = sel.match(/^([^:]+):contains\("([^"]+)"\)$/)
    if (match) {
      elements = Array.from(document.querySelectorAll(match[1]))
        .filter(el => el.textContent.includes(match[2])).slice(0, 1)
    }
  } else {
    // a list of selectors ("a, b") highlights every match; a single selector, its first match
    try { elements = sel.includes(',') ? Array.from(document.querySelectorAll(sel)) : [document.querySelector(sel)].filter(Boolean) }
    catch { elements = [] }
  }
  // A hidden element (e.g. a panel replaced by a full-screen editor) cannot be highlighted:
  // the card is then centered instead of being placed next to an invisible box
  elements = elements.filter(el => el.getClientRects().length > 0)
  const element = elements[0] ?? null
  highlightElement.value = element

  tutorialOptions.windowWidth = currentStep.value.wWidth || 320
  tutorialOptions.windowHeight = currentStep.value.wHeight || 180

  for (const el of elements) el.classList.add('tutorial-highlighted', 'tutorial-highlight-pulse')
  if (element && !isElementVisible(element)) element.scrollIntoView({ behavior: 'auto', block: 'center' })

  await nextTick()
  await positionCurrentTooltip()
}

// Card sizes written in the tutorial file (sizes measured at run time are not kept between cards)
const authoredSize = new WeakMap()

const processStepActions = (steps) => steps.map(step => {
  authoredSize.set(toRaw(step), { w: step.wWidth, h: step.wHeight })
  if (step.action && typeof step.action === 'string') {
    const [actionType, param] = step.action.split(':')
    if (actionType === 'switchTo') {
      step.action = () => {
        emit('requestSwitchPanel', param)
        console.log(`👨‍🎓⏺️ STEP action: switchTo ${param}`)
      }
    } else if (actionType === 'switchToFull') {
      step.action = () => {
        emit('requestSwitchFull', param)
        console.log(`👨‍🎓⏺️ STEP action: switchToFull ${param}`)
      }
    }
  }
  return step
})

// ============================================================================
// LIGHTBOX
// ============================================================================
const openLightbox = (src) => { lightboxImage.value = src;  showLightbox.value  = true }
const closeLightbox = () =>   { showLightbox.value = false; lightboxImage.value = '' }

// ============================================================================
// VALIDATION
// ============================================================================
const showValidationMessage = (message) => {
  const div = document.createElement('div')
  div.textContent = message
  div.style.cssText = `
    position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
    background: #ff6b6b; color: white; padding: 15px 25px; border-radius: 8px;
    font-size: 0.875rem; z-index: 10002; box-shadow: 0 4px 12px rgba(0,0,0,0.3);
  `
  document.body.appendChild(div)
  setTimeout(() => div.remove(), 3000)
}

const validateCurrentStep = async () => {
  const v = currentStep.value?.validation
  if (!v) return true

  const getElement = (sel) => document.querySelector(sel)

  const validators = {
    program_selected: () =>      simState.simulatedProcess?.name === v.value,
    architecture_selected: () => simState.processorName === v.value,
    input_value: () =>           getElement(v.selector)?.value === v.value,
    input_value_min: () =>       parseInt(getElement(v.selector)?.value) >= v.minValue,
    button_clicked: () =>        v.selector && clickedButtons.value.has(clickKey(currentStep.value, v.selector))
  }
  validators[v.type] ??= () => extraValidation(v)

  const isValid = validators[v.type]?.() ?? true
  if (!isValid) showValidationMessage(rt(v.message) || t('Please complete this action'))
  return isValid
}

const setupValidationListeners = () => {
  cleanupValidationListeners()
  const v = currentStep.value?.validation
  if (!v) return

  const selectorMap = {
    program_selected:      '#programs-list',
    architecture_selected: '#processors-list',
    input_value:            v.selector,
    input_value_min:        v.selector
  }

  const selector = selectorMap[v.type]
  if (!selector) return

  const el = document.querySelector(selector)
  if (!el) return

  const handler = () => { validationState.value = { t: Date.now() } }

  ;['change', 'input', 'keyup'].forEach(evt => {
    el.addEventListener(evt, handler)
    validationEventListeners.value.push({ element: el, eventType: evt, handler })
  })
}

// a click is required by each card that asks for it (the same element in two cards: two clicks)
const clickKey = (step, selector) => `${step?.id ?? ''}|${selector.trim()}`

let closedObserver = null
const setupButtonClickTracking = () => {
  cleanupButtonClickTracking()
  closedObserver?.disconnect(); closedObserver = null
  const cv = currentStep.value?.validation
  if (cv?.type === 'element_closed' && cv.selector) {
    const step = currentStep.value
    const check = () => {
      if (currentStep.value !== step) { closedObserver?.disconnect(); return }
      if (!document.querySelector(cv.selector)) {
        setTask(step.id, { closed: true })
        closedObserver?.disconnect(); closedObserver = null
      }
    }
    closedObserver = new MutationObserver(check)
    closedObserver.observe(document.body, { childList: true, subtree: true })
    check()
  }

  const v = currentStep.value?.validation
  if (v?.type !== 'button_clicked' || !v.selector) return

  const selector = v.selector.trim()

  const attach = () => {
    const btn = document.querySelector(selector)
    if (!btn) return false

    const key = clickKey(currentStep.value, selector)
    const handler = () => {
      console.log(`👨‍🎓⏺️ Button clicked: ${selector}`)
      clickedButtons.value.add(key)
      validationState.value = { t: Date.now() }
    }
    btn.addEventListener('click', handler)
    trackedButtonElements.value.push({ element: btn, handler })
    return true
  }

  if (!attach()) setTimeout(attach, 500)
}

// ============================================================================
// BUTTON CLICK TRACKING
// ============================================================================

const cleanupValidationListeners = () => {
  validationEventListeners.value.forEach(({ element, eventType, handler }) => {
    element.removeEventListener(eventType, handler)
  })
  validationEventListeners.value = []
}

const cleanupButtonClickTracking = () => {
  trackedButtonElements.value.forEach(({ element, handler }) => {
    try { element.removeEventListener('click', handler) } catch { /* element already detached */ }
  })
  trackedButtonElements.value = []
}

const cleanup = () => {
  exploring.value = false
  clearHighlights()
  cleanupValidationListeners()
  cleanupButtonClickTracking()

  clickedButtons.value = new Set()
  resetQuestionState()
}

// ============================================================================
// QUESTION HANDLING
// ============================================================================

const shuffleAnswers = () => {
  if (currentStep.value?.type !== 'question') {
    shuffledAnswerIndices.value = []
    return
  }
  const indices = (currentStep.value.answers || []).map((_, i) => i)
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[indices[i], indices[j]] = [indices[j], indices[i]]
  }
  shuffledAnswerIndices.value = indices
}

const selectAnswer = (index) => {
  if (questionAnswered.value) return

  if (currentStep.value.answerMode === 'single') {
    selectedAnswers.value = [index]
  } else {
    const idx = selectedAnswers.value.indexOf(index)
    idx === -1 ? selectedAnswers.value.push(index) : selectedAnswers.value.splice(idx, 1)
  }
}

// ---- Help of a question ("help": { hint, show: { text, actions, selector } }): it appears after a
//      wrong answer; "show me how" and the solution, after the hint. Each use is kept with the state of
//      the question and, in a lesson, with its task (lesson.done[id].help) ----
const helpUsed = computed(() => taskState.value.help ?? {})
const helpAvailable = computed(() => isQuestionStep.value && !!currentStep.value?.help && !currentStep.value.predictOnly &&
  (!!taskState.value.wrong || !!taskState.value.help))
function recordHelp(id, kind) {
  setTask(id, { help: { ...(taskStates.value[id]?.help ?? {}), [kind]: true } })
  const lesson = simState.lesson
  if (lesson && (lesson.tasks ?? []).includes(id))
    lesson.done = { ...(lesson.done ?? {}), [id]: { ...(lesson.done?.[id] ?? {}), help: { ...(lesson.done?.[id]?.help ?? {}), [kind]: true } } }
}
async function useHelp(kind) {
  const step = currentStep.value
  if (!step?.help) return
  logRecord('help', { kind })
  recordHelp(step.id, kind)
  if (kind === 'show') {
    await runCardActions(step.help.show?.actions)
    flashTargets(step.help.show?.selector)
  }
  if (kind === 'solution') showSolution(step)
}
// the elements where the answer is read: they blink for a few seconds
function flashTargets(selector) {
  if (!selector) return
  let els = []
  try { els = [...document.querySelectorAll(selector)] } catch { return }
  for (const el of els) {
    el.classList.add('tutorial-highlighted', 'tutorial-highlight-pulse')
    setTimeout(() => el.classList.remove('tutorial-highlighted', 'tutorial-highlight-pulse'), 4000)
  }
}
// the right answer written, and submitted (with its explanation)
function showSolution(step) {
  if (isMultiNumeric.value) {
    numericAnswers.value = (step.numericFields ?? []).map(f => String(tutorialNumber(f.value, simState) ?? ''))
  } else if (isNumericQuestion.value) {
    numericAnswer.value = String(tutorialNumber(step.numericValue, simState) ?? '')
  } else {
    selectedAnswers.value = (step.answers ?? []).reduce((acc, a, i) => a.isCorrect ? [...acc, i] : acc, [])
  }
  questionAnswered.value = false
  submitAnswer()
}

const submitAnswer = () => {
  if (!canSubmit.value) return
  nextTick(() => logRecord('answer', { correct: !!isQuestionCorrect.value,
    value: isMultiNumeric.value ? numericAnswers.value.map(v => String(v)) : isNumericQuestion.value ? String(numericAnswer.value) : [...selectedAnswers.value] }))
  if (isMultiNumeric.value) {
    submittedNumerics.value = [...numericAnswers.value]
    questionAnswered.value = true
    if (!isQuestionCorrect.value && !currentStep.value.predictOnly) setTask(currentStep.value.id, { wrong: true })
    const values = numericAnswers.value.map(toNumber)
    if (isQuestionCorrect.value) {
      setTask(currentStep.value.id, { solved: true, answer: values })
      markTask(currentStep.value.id, { answer: values })
    }
    return
  }
  submittedNumeric.value = numericAnswer.value
  questionAnswered.value = true
  if (!isQuestionCorrect.value && !currentStep.value.predictOnly) setTask(currentStep.value.id, { wrong: true })
  if (isQuestionCorrect.value) setTask(currentStep.value.id, { solved: true, answer: isNumericQuestion.value
    ? Number(numericAnswer.value.replace(',', '.')) : [...selectedAnswers.value] })
  if (isQuestionCorrect.value)
    markTask(currentStep.value.id, isNumericQuestion.value ? { answer: Number(numericAnswer.value.replace(',', '.')) }
                                                           : { answer: [...selectedAnswers.value] })
}

// "solvedActions" of a question: they run when it is answered right (e.g. timeline:spans=..., what the
// explanation of the answer speaks of)
watch(() => isActive.value && questionAnswered.value && isQuestionCorrect.value && currentStep.value?.solvedActions ? currentStep.value : null,
      (step) => { if (step) runCardActions(step.solvedActions) })

const resetQuestionState = () => {
  selectedAnswers.value  = []
  numericAnswer.value    = ''
  submittedNumeric.value = ''
  numericAnswers.value   = []
  submittedNumerics.value = []
  questionAnswered.value = false
}

// Try again (or change a prediction): the numbers written are kept, to be corrected
const retryQuestion = () => {
  if (isMultiNumeric.value) { questionAnswered.value = false; return }
  resetQuestionState()
}

const getAnswerClass = (index) => {
  const classes = ['answer-option']
  if (selectedAnswers.value.includes(index)) classes.push('selected')

  if (questionAnswered.value) {
    const answer = currentStep.value.answers[index]
    if (isQuestionCorrect.value && answer.isCorrect) {
      classes.push('correct')
    } else if (selectedAnswers.value.includes(index)) {
      classes.push(answer.isCorrect ? 'partial-correct' : 'wrong')
    }
  }
  return classes
}

const getErrorMessage = () => {
  if (!questionAnswered.value || isQuestionCorrect.value) return ''

  const answers         = currentStep.value.answers || []
  const correctIndices  = answers.reduce((acc, a, i) => a.isCorrect ? [...acc, i] : acc, [])
  const selectedCorrect = selectedAnswers.value.filter(i => correctIndices.includes(i))
  const selectedWrong   = selectedAnswers.value.filter(i => !correctIndices.includes(i))

  if (isNumericQuestion.value || isMultiNumeric.value) return t('Not quite. Try again!')
  if (currentStep.value.answerMode === 'single')       return t('Incorrect answer. Try again!')
  if (selectedWrong.length && !selectedCorrect.length) return t('Wrong answer selected. Try again!')
  if (selectedWrong.length)                            return t('You selected some correct answers, but also wrong ones. Try again!')
  if (selectedCorrect.length < correctIndices.length)  return t('Not all correct answers selected. Try again!')
  return t('Try again!')
}

// ============================================================================
// NAVIGATION
// ============================================================================

const startTutorial = async (tutorialId) => {

  await loadCurrentTutorial (tutorialId)
  if (!currentTutorial.value) return
  // A tutorial that acts on the simulator restores, when it ends, the previous state
  if (tutorialHasActions(currentTutorial.value))
    takeSnapshot(simState, props.activeView, processorDraftFrom(simState.simulatedProcess))
  else
    clearSnapshot()

  tutorialOptions.progressHistory = []
  tutorialOptions.progressStepId = currentStep.value?.id || ''
  loadCardStates(tutorialId, false)
  resetQuestionState()

  clickedButtons.value        = new Set()
  trackedButtonElements.value = []
  isActive.value              = true
  showTutorialMenu.value      = false

  nextTick(() => {
    shuffleAnswers()
    showCurrentStep()
  })
}

const goToStep = async (newIndex, { recordHistory = true } = {}) => {
  if (newIndex < 0 || newIndex >= currentTutorial.value.steps.length) return
  rememberLayout()
  if (recordHistory && currentStep.value)
    tutorialOptions.progressHistory.push(currentStep.value.id)

  isActive.value = false
  stepIndex.value = newIndex
  tutorialOptions.progressStep =  newIndex  // fire options saving
  tutorialOptions.progressStepId = currentTutorial.value.steps[newIndex].id
  resetQuestionState()
  shuffleAnswers    ()
  isActive.value = true
  await nextTick()

  await showCurrentStep()
}

const nextStep = async (targetId) => {
  if (!currentStep.value) return
  if (currentStep.value.type === 'question' && !isQuestionCorrect.value) return
  if (!currentStep.value.next?.includes(targetId)) return
  if (targetId === 'end') {
    await completeTutorial()
    return
  }
  // (a card already done, seen again: what it asked for is not asked again)
  if (currentStep.value.type !== 'question' && currentStep.value.validation && !taskState.value.solved) {
    if (!await validateCurrentStep()) return
  }
  const targetIndex = currentTutorial.value.steps.findIndex(step => step.id === targetId)
  if (targetIndex === -1) return
  setTask(currentStep.value.id, { solved: true })
  await goToStep(targetIndex)
}

// Author mode ("Jump to" of the bar of the lesson): go to a card as if the cards before it (in
// the order of the file) had been done: questions answered with the right answers, predictions,
// goals and explorations done, validations met, tasks of the lesson completed. The state of the
// simulator is the one of the card (as when going back). Previous goes through those cards.
async function jumpToCard(stepId) {
  const steps = currentTutorial.value?.steps ?? []
  const target = steps.findIndex(s => s.id === stepId)
  if (target < 0) return
  rememberLayout()
  for (const step of steps.slice(0, target)) {
    const data = { solved: true, explored: true, cacheStopped: true, demoDone: true, guideDone: true, doneGuideDone: true, ...(step.selfCheck && !taskStates.value[step.id]?.own ? { own: { skipped: true } } : {}) }
    if (step.type === 'question') {
      const answer = step.answerMode === 'numbers' ? (step.numericFields ?? []).map(f => tutorialNumber(f.value, simState))
                   : step.answerMode === 'number'  ? tutorialNumber(step.numericValue, simState)
                   : (step.answers ?? []).reduce((acc, a, i) => a.isCorrect ? [...acc, i] : acc, [])
      data.answer = answer
      markTask(step.id, { answer })
    } else if (step.type === 'predict') {
      Object.assign(data, { prediction: '—', result: { skipped: true, good: null } })
      markTask(step.id, {})
    } else if (step.type === 'goal') {
      data.done = true
      markTask(step.id, {})
    }
    setTask(step.id, data)
  }
  tutorialOptions.progressHistory = steps.slice(0, target).map(s => s.id)
  restoring = true
  await goToStep(target, { recordHistory: false })
}

const previousStep = async () => {
  restoring = true
  while (tutorialOptions.progressHistory.length) {
    const previousId = tutorialOptions.progressHistory.pop()
    const previousIndex = currentTutorial.value.steps.findIndex(step => step.id === previousId)
    if (previousIndex !== -1) {
      await goToStep(previousIndex, { recordHistory: false })
      return
    }
  }
  const index = predecessorIndex()
  if (index !== -1) await goToStep(index, { recordHistory: false })
}

// ============================================================================
// PREVIEW from the tutorial editor: runs the draft from a given card without changing
// the progress of the tutorial in progress; when it ends, the editor is shown again.
// ============================================================================
const previewMode = ref(false)
let savedProgress = null

const startPreview = async () => {
  const request = simState.tutorialPreview
  if (!request) return
  let draft
  try {
    draft = migrateTutorialFlow(JSON.parse(localStorage.getItem('tutorialPreview')))
  } catch (e) {
    alert(t('Cannot preview this tutorial: {1}', { 1: e.message }))
    return
  }
  if (!draft.steps.length) return

  if (!previewMode.value) {
    savedProgress = {
      tutorial:  currentTutorial.value,
      stepIndex: stepIndex.value,
      options:   {
        progressStep:    tutorialOptions.progressStep,
        progressStepId:  tutorialOptions.progressStepId,
        progressHistory: [...(tutorialOptions.progressHistory || [])],
      },
    }
  }
  cleanup()
  if (!previewMode.value && tutorialHasActions(draft))
    previewSnapshot = { program: simState.simulatedProcess?.name, processor: simState.processorName,
                        N: document.querySelector('#program-iterations')?.value ?? '',
                        settings: { ...simState.simulationSettings }, view: props.activeView,
                        processorConfig: processorDraftFrom(simState.simulatedProcess) }
  draft.steps = processStepActions(draft.steps)
  draft.id    = '__preview__'
  currentTutorial.value = draft
  stepIndex.value = Math.max(0, draft.steps.findIndex(step => step.id === request.stepId))
  tutorialOptions.progressHistory = []
  previewMode.value = true

  emit('requestSwitchPanel', props.activeView)   // leave the full-screen editor
  resetQuestionState()
  clickedButtons.value        = new Set()
  trackedButtonElements.value = []
  showTutorialMenu.value      = false
  isActive.value              = true
  await nextTick()
  shuffleAnswers()
  showCurrentStep()
}

const endPreview = async () => {
  cleanup()
  isActive.value    = false
  previewMode.value = false
  if (previewSnapshot) { await restoreSnapshot(previewSnapshot); previewSnapshot = null }
  if (savedProgress) {
    currentTutorial.value = savedProgress.tutorial
    stepIndex.value       = savedProgress.stepIndex
    Object.assign(tutorialOptions, savedProgress.options)
    savedProgress = null
  }
  emit('requestSwitchFull', 'tutorial')   // back to the tutorial editor
}

watch(() => simState.tutorialPreview?.nonce, (nonce) => { if (nonce) startPreview() })

// Edit a tutorial of the menu in the tutorial editor
const editTutorial = (tutorialId) => {
  simState.tutorialToEdit = { id: tutorialId, nonce: Date.now() }
  showTutorialMenu.value  = false
  if (props.activeFull !== 'tutorial') emit('requestSwitchFull', 'tutorial')
}

const endTutorial = async (fullReset = false) => {
  if (previewMode.value) { endPreview(); return }
  rememberLayout()
  cleanup()
  isActive.value = false
  if (fullReset) {
    // finished or stopped: the simulator returns to its state before the tutorial
    // (closing with × only pauses the tutorial, and keeps its state)
    if (savedSnapshot()) { await restoreSnapshot(); clearSnapshot() }
    currentTutorial.value  = null
    stepIndex.value        = 0
    highlightElement.value = null
    tutorialOptions.inProgressID = ""   // fire options saving
    tutorialOptions.progressStep =  0
    tutorialOptions.progressStepId = ""
    tutorialOptions.progressHistory = []
    const all = { ...(tutorialOptions.cardStates ?? {}) }
    delete all[currentTutorial.value?.id]
    tutorialOptions.cardStates = all
  }
}

const completeTutorial = async () => {
  if (currentStep.value.validation && !await validateCurrentStep()) return
  // the tutorial of a lesson: finishing it is finishing the lesson (LessonPanel asks for confirmation
  // only with a record not downloaded; exiting stops the tutorial, staying keeps its last card)
  if (simState.lesson && simState.lesson.tutorial === currentTutorial.value?.id) {
    simState.lessonExitAsk = Date.now()
    return
  }
  endTutorial(true)
}

const closeTutorial = () => endTutorial(false)
const stopTutorial  = () => endTutorial(true)

const resumeTutorial = () => {
  if (!currentTutorial.value) return
  restoring = true
  isActive.value         = true
  showTutorialMenu.value = false
  nextTick(showCurrentStep)
}

const toggleTutorialMenu = () => {
  showTutorialMenu.value = !showTutorialMenu.value
}

// ============================================================================
// TUTORIAL: Init, loadCurrent & add
// ============================================================================

const initTutorial = async () => {
  const inProgressID = tutorialOptions.inProgressID  // Copy before modification by InitResource
  if (!Array.isArray(tutorialOptions.progressHistory))
    tutorialOptions.progressHistory = []
  await initResource('tutorial', tutorialOptions, 'inProgressID', 'available')

  // replace list of tutorial names by list of tutorial descriptions
  const tutorials = []
  for (const name of tutorialOptions.available) {
    try {
      const jsonString = localStorage.getItem(`tutorial.${name}`)
      const source = JSON.parse(jsonString)
      const wasLegacy = source.flowVersion == null || source.flowVersion === 1
      const tutorial = migrateTutorialFlow(source)
      if (wasLegacy && name === inProgressID) {
        const savedIndex = Math.max(0, Math.min(tutorialOptions.progressStep, tutorial.steps.length - 1))
        if (!tutorialOptions.progressHistory.length && savedIndex > 0)
          tutorialOptions.progressHistory = tutorial.steps.slice(0, savedIndex).map(step => step.id)
        tutorialOptions.progressStepId = tutorial.steps[savedIndex]?.id || ''
      }
      localStorage.setItem(`tutorial.${name}`, JSON.stringify(tutorial))
      tutorial.id      = name
      tutorials.push({
        id:          name,
        name:        tutorial.name,
        description: tutorial.description
      })
    } catch (e) {
      console.error(`👨‍🎓❌ Failed to load tutorial: ${name}`, e)
    }
  }
  // the tutorial of the lesson in progress (stored by the lesson, not in the distribution list)
  const lessonTutorialId = simState.lesson?.tutorial
  if (lessonTutorialId && !tutorials.some(t => t.id === lessonTutorialId)) {
    try {
      const t = JSON.parse(localStorage.getItem(`tutorial.${lessonTutorialId}`))
      if (t) tutorials.push({ id: lessonTutorialId, name: t.name, description: t.description })
    } catch { /* the lesson starts its tutorial again */ }
  }
  tutorialOptions.available = tutorials   // fire options saving
  await loadCurrentTutorial (inProgressID)
  // a lesson in progress (e.g. after reloading the page): its card is shown again where it was,
  // with the cards visited before (Previous)
  if (lessonTutorialId && currentTutorial.value?.id === lessonTutorialId && !isActive.value) resumeTutorial()
}

const loadCurrentTutorial = async (ID) => {
  let tutorial = null
  if ( ID !== "")
    tutorial = tutorialOptions.available.find(t => t.id === ID)

  if ( ID === "" || !tutorial) { // no tutorial in progress
    tutorialOptions.inProgressID = ""
    tutorialOptions.progressStep =  0
    tutorialOptions.progressStepId = ""
    tutorialOptions.progressHistory = []
    currentTutorial.value         = null
    stepIndex.value               = 0
    console.log('👨‍🎓🚦No tutorial in progress')
    return
  }

  const jsonString      = localStorage.getItem(`tutorial.${ID}`)
  const sourceTutorial  = JSON.parse(jsonString)
  const wasLegacy       = sourceTutorial.flowVersion == null || sourceTutorial.flowVersion === 1
  const fullTutorial    = migrateTutorialFlow(sourceTutorial)
  if (wasLegacy) localStorage.setItem(`tutorial.${ID}`, JSON.stringify(fullTutorial))
  fullTutorial.steps    = processStepActions(fullTutorial.steps)
  fullTutorial.id       = ID
  currentTutorial.value = fullTutorial
  const isResuming      = tutorialOptions.inProgressID === ID
  if (!Array.isArray(tutorialOptions.progressHistory))
    tutorialOptions.progressHistory = []
  tutorialOptions.progressHistory = tutorialOptions.progressHistory
    .filter(stepId => fullTutorial.steps.some(step => step.id === stepId))
  let savedIndex        = isResuming && tutorialOptions.progressStepId
    ? fullTutorial.steps.findIndex(step => step.id === tutorialOptions.progressStepId)
    : -1
  // a new version of the tutorial without that card: the closest card visited before that exists
  if (isResuming && savedIndex < 0 && Array.isArray(tutorialOptions.progressHistory)) {
    for (const id of [...tutorialOptions.progressHistory].reverse()) {
      const i = fullTutorial.steps.findIndex(step => step.id === id)
      if (i >= 0) { savedIndex = i; break }
    }
  }
  stepIndex.value       = isResuming
    ? (savedIndex >= 0 ? savedIndex : Math.min(tutorialOptions.progressStep, fullTutorial.steps.length - 1))
    : 0
  if (!isResuming) tutorialOptions.progressHistory = []
  else if (wasLegacy && !tutorialOptions.progressHistory.length)
    tutorialOptions.progressHistory = fullTutorial.steps.slice(0, stepIndex.value).map(step => step.id)
  tutorialOptions.progressStepId = fullTutorial.steps[stepIndex.value]?.id || ''
  tutorialOptions.inProgressID = ID
  tutorialOptions.progressStep = stepIndex.value
  if (isResuming) loadCardStates(ID, true)
  console.log(`👨‍🎓🔄 Tutorial in progress: ${ID} (Step ${stepIndex.value+1})`)
}

const addTutorial = async () => {
  try {
    const uploaded = await uploadJSON(null, 'tutorial');
    if (!uploaded) return
    const data = migrateTutorialFlow({
      ...uploaded,
      id: uploaded.id || uploaded.name
    })
    let included = false

    for (const tut of tutorialOptions.available) {
      if (tut.id === data.id)
        included = true
    }
    if (included) {
      alert(t('A tutorial with name: "{1}" has been already loaded.', { 1: data.id }))
      return
    }
    tutorialOptions.available.push({
      id:          data.id,
      name:        data.name,
      description: data.description
    })
    const key    = `tutorial.${data.id}`;
    const str    = JSON.stringify(data, null, 2);
    localStorage.setItem(key, str);
    console.log(`👨‍🎓✅ Added tutorial to local storage: ${data.id}`);
  } catch (error) {
    console.error('👨‍🎓❌ Failed to upload/save tutorial', error);
  }
}

function deleteTutorial (tutorialId) {
  removeFromLocalStorage('tutorial', tutorialId)

  const index = tutorialOptions.available.findIndex(
    tutorial => tutorial.id === tutorialId
  )
  if (index !== -1) {
    tutorialOptions.available.splice(index, 1);
  }
  tutorialOptions.inProgressID = ''
  tutorialOptions.progressStep = 0
  tutorialOptions.progressStepId = ''
  tutorialOptions.progressHistory = []
  if ( tutorialOptions.available.length == 0)
  {
    alert(t('Removing all tutorial configurations forces to load the original tutorials provided in the distribution'))
    initTutorial()
  }
  showTutorialMenu.value = true
}

// ============================================================================
// EVENT HANDLERS: click, windowChange;  WATCHES: tutorial, globalState
// ============================================================================

watch(() => simState.state, (newValue) => {
  if (newValue == 4) { // Tutorial Editor has set tutorial on localStorage
    console.log('👨‍🎓📥 Include tutorials in available list');
    initTutorial()
    simState.state = 5;   // acknowledge tutorials have been included in list
  }
});

watch(  // Watch for tutorial changes on specific properties
  () => ({
    available:    tutorialOptions.available,
    inProgressID: tutorialOptions.inProgressID,
    progressStep: tutorialOptions.progressStep,
    progressStepId: tutorialOptions.progressStepId,
    progressHistory: tutorialOptions.progressHistory,
    cardStates:   tutorialOptions.cardStates,
    windowWidth:  tutorialOptions.windowWidth,
    windowHeight: tutorialOptions.windowHeight,
    x_pos:        tutorialOptions.x_pos,
    y_pos:        tutorialOptions.y_pos,
  }),
  () => {
    saveOptions()
  },
  { deep: true }
)

const handleClickOutside = (e) => {
  // Only run if the tutorial menu is currently shown
  if (!showTutorialMenu.value) return

  // Get references to the menu and its launch button
  const menu = document.querySelector('.tutorial-menu')
  const btn  = document.querySelector('.tutorial-launcher-btn')

  // Check if click was OUTSIDE both the menu AND the button
  if (menu && !menu.contains(e.target) && btn && !btn.contains(e.target)) {
    // If clicked outside both, hide the menu
    showTutorialMenu.value = false
  }
}

// ============================================================================
// LIFECYCLE:  Mount/unMount
// ============================================================================

// The Run Simulation button is blocked while a prediction card waits for its prediction (also a
// prediction with one click: choices with replies, whose actions simulate: flush sync; and the
// numbers of a question with predictOnly). Not during the guide of the card: its stops can simulate
watch(() => !isActive.value ? ''
    : currentStep.value?.type === 'predict' && !taskState.value.result && !(validationMet.value && taskState.value.prediction !== undefined) ? 'save'
    : isQuestionStep.value && currentStep.value?.predictOnly && !questionAnswered.value ? 'save'
    : choiceFinal.value && !choiceMade.value && !choosing.value && guidePhase.value !== 'guide' ? 'choose' : '',
  (blocked) => { simState.simulationBlocked = blocked === 'save' ? t('First save your prediction (tutorial card)')
                                            : blocked === 'choose' ? t('First choose your prediction (tutorial card)') : '' },
  { immediate: true, flush: 'sync' })

onMounted(async () => {
  loadOptions()
  document.addEventListener('click', handleClickOutside)
  observeContent()
  console.log('👨‍🎓🎯 TutorialEngine mounted')
})

onUnmounted(() => {
  console.log('👨‍🎓🧹 Tutorial Engine unmounted')
  document.removeEventListener('click', handleClickOutside)
  window.removeEventListener('resize', handleWindowResize)
  window.removeEventListener('resize', keepQuestionInside)
  clearTimeout(questionSaveTimer)
  contentObserver?.disconnect()
  clearTimeout(replaceTimer)
  cardObserver.disconnect()
  clearTimeout(fitTimer)
  simState.simulationBlocked = ''
  cleanup ()
})
</script>

<style>
  /* "focus" card: the panels of the simulator blurred, and not usable (the header and the bar of the
     lesson stay: language, text size, exit) */
  body.tutorial-focus #process-panel, body.tutorial-focus #right-panel, body.tutorial-focus #panels-gutter,
  body.tutorial-focus #side-panel-expand {
    filter: blur(3px) grayscale(0.4); opacity: 0.55; pointer-events: none; user-select: none;
    transition: filter 0.3s, opacity 0.3s;
  }
  /* a demo of a card: the large cursor (it glides), its caption, a shield and Stop */
  .card-demo { display: block; width: fit-content; margin: 0.4em auto 0.7em; border: 1.5px solid #6a1b9a; background: #f6effa; color: #6a1b9a; font-weight: 600; }
  .demo-mark { outline: 3px solid #f57c00 !important; outline-offset: 3px; border-radius: 4px; background-color: #fff3c4 !important;
               animation: demo-mark 1s ease-in-out infinite; position: relative; z-index: 5; }
  @keyframes demo-mark { 0%, 100% { box-shadow: 0 0 0 0 rgba(245, 124, 0, 0.55); } 50% { box-shadow: 0 0 0 10px rgba(245, 124, 0, 0); } }
  .demo-shield { position: fixed; inset: 0; z-index: 3450; background: transparent; cursor: default; }
  .demo-cursor { position: fixed; z-index: 3470; pointer-events: none; transform: translate(-6px, -3px);
                 transition: left 0.8s cubic-bezier(.45,.05,.3,1), top 0.8s cubic-bezier(.45,.05,.3,1); filter: drop-shadow(0 3px 5px rgba(0,0,0,0.45)); }
  .demo-cursor svg { transition: transform 0.15s; }
  .demo-cursor.pressing svg { transform: scale(0.8); }
  .demo-ripple { position: absolute; left: -14px; top: -14px; width: 36px; height: 36px; border-radius: 50%; border: 3px solid #f57c00; opacity: 0; }
  .demo-cursor.pressing .demo-ripple { animation: demo-ripple 0.5s ease-out; }
  @keyframes demo-ripple { from { transform: scale(0.4); opacity: 1; } to { transform: scale(1.8); opacity: 0; } }
  .demo-caption { position: fixed; z-index: 3460; pointer-events: none; background: #263238; color: #fff; border-radius: 8px; padding: 8px 12px;
                  font-size: 0.95rem; line-height: 1.35; box-shadow: 0 6px 18px rgba(0,0,0,0.3); transition: left 0.8s, top 0.8s; }
  .demo-stop { position: fixed; right: 24px; bottom: 24px; z-index: 3480; border: none; border-radius: 20px; padding: 8px 16px;
               background: #6a1b9a; color: #fff; font-weight: 700; cursor: pointer; box-shadow: 0 4px 12px rgba(0,0,0,0.3); }
  /* "cacheStop": the message at an access of the Cache panel (the panel stays visible behind it) */
  .cache-stop-backdrop { position: fixed; inset: 0; z-index: 3400; background: rgba(0, 0, 0, 0.08); }
  .cache-stop { position: fixed; left: 50%; top: 46%; transform: translateX(-50%); width: min(560px, 92vw);
                background: #fffdf5; border: 2px solid #b26a00; border-radius: 10px; box-shadow: 0 8px 30px rgba(0,0,0,0.3);
                padding: 12px 16px; font-size: 0.95rem; }
  .cache-stop-title { font-weight: 700; color: #8a4f00; margin-bottom: 6px; font-size: 1.05em; }
  .cache-stop-text p { margin: 0 0 8px; }
  .cache-stop button { float: right; }
  .cache-stop::after { content: ''; display: block; clear: both; }
  .cache-stop-shake { animation: cache-stop-shake 0.4s; }
  @keyframes cache-stop-shake { 0%, 100% { transform: translateX(-50%); } 25% { transform: translateX(calc(-50% - 8px)); } 75% { transform: translateX(calc(-50% + 8px)); } }
  .cache-stop-target { position: relative; z-index: 3401; outline: 3px solid #b26a00; outline-offset: 1px; }
  body.tutorial-focus #timeline-button, body.tutorial-focus #simulation-button, body.tutorial-focus #analysis-button,
  body.tutorial-focus #cache-trace-button { opacity: 0.45; pointer-events: none; }


  /* description of a card (HTML): paragraphs <p> are separated by a small space */
  .step-description         { margin: 0.2em 0 1em; color: #666; line-height: 1.5; }
  /* the print of the cards, chosen by the free space (src/cardFit.js) */
  .tutorial-tooltip > .tutorial-header, .tutorial-tooltip > .tutorial-content,
  .question-panel > .question-header, .question-panel > .question-body, .question-panel > .question-actions { zoom: var(--card-zoom, 1); }
  .card-one-line * { white-space: nowrap !important; }
  .question-panel.question-measuring { visibility: hidden; animation: none; }
  .step-description pre     { margin: 0.3em 0 0.6em; padding: 6px 10px; background: #f6f8fa; border-radius: 4px; color: #333; font-size: 0.9em; line-height: 1.35; }
  .step-description p       { margin: 0 0 7.5px; }
  .step-description p:last-child { margin-bottom: 0; }
  /* a card being placed (or waiting for its actions): hidden with all its content at once
     (the buttons have transitions, which would keep them visible for a moment) */
  .tutorial-tooltip.tooltip-hidden { opacity: 0 !important; pointer-events: none !important; }
  .tutorial-system .question-overlay.question-side.question-side-left { justify-content: flex-start; padding: 96px 0 0 16px; }
  .tutorial-system .question-overlay.question-side.question-side-bottom { align-items: flex-end; padding: 96px 16px 16px 0; }
  /* a takeaway card: what to remember of a part of the lesson */
  .tutorial-overlay.overlay-takeaway { background: rgba(0, 0, 0, 0.45); transition: background 0.4s; }
  .tutorial-tooltip.card-takeaway { border: 5px solid #f9a825; background: #fffbea; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45); }
  .tutorial-tooltip.card-takeaway .tutorial-header { background: #fff3c4; border-bottom: 2px solid #f9a825; }
  .tutorial-tooltip.card-takeaway .tutorial-header { justify-content: flex-start; }
  .tutorial-tooltip.card-takeaway .tutorial-header h3 { font-size: 1.25rem; flex: 1 1 auto; }
  .tutorial-tooltip.card-takeaway .step-description { font-size: 1.08rem; color: #333; }
  .tutorial-header span.takeaway-badge { flex: 0 0 auto; width: auto; margin-right: 12px; padding: 2px 10px; border-radius: 12px; background: #f9a825; color: #fff;
                    font-weight: bold; font-size: 0.85rem; letter-spacing: 0.02em; }
  .step-todo-description { color: #b35900; font-weight: 600; }
  .tutorial-system .question-overlay.question-side {
    background: transparent; pointer-events: none; justify-content: flex-end;
    padding: 96px 16px 0 0; box-sizing: border-box;
  }
  .tutorial-system .question-overlay.question-side .question-panel {
    pointer-events: auto; max-height: calc(100vh - 112px);
  }
  .tutorial-tooltip.tooltip-hidden * { visibility: hidden !important; transition: none !important; }
  /* exploration mode: the button that brings the card back, at the bottom right */
  .explore-done {
    position: fixed; right: 24px; bottom: 24px; z-index: 10003; pointer-events: auto;
    display: flex; flex-direction: column; align-items: flex-end; gap: 10px;
  }
  .explore-hint-close {
    float: right; border: none; background: none; cursor: pointer; color: #999; font-size: 0.875rem; margin: -4px -6px 0 6px;
  }
  .explore-hint-text { margin-bottom: 8px; }
  .explore-hint-text p { margin: 0 0 6px; }
  .explore-hint {
    max-width: 340px; background: #fff8e1; border: 2px solid #f57c00; border-radius: 10px;
    padding: 10px 14px; color: #333; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25); font-size: 0.9375rem;
  }
  .explore-done-btn {
    background: #f57c00; color: #fff; border: none; border-radius: 30px; padding: 14px 26px;
    font-size: 1.125rem; font-weight: bold; cursor: pointer; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3);
    animation: explore-pulse 1.6s ease-in-out infinite;
  }
  .explore-done-btn:hover { background: #ef6c00; }
  .explore-done.compact .explore-done-btn { padding: 7px 13px; font-size: 0.8rem; }
  /* the button appears large and glides to its place, getting smaller */
  .explore-done.explore-moving { transition: left 0.9s cubic-bezier(.45,.05,.3,1), top 0.9s cubic-bezier(.45,.05,.3,1); }
  .explore-done-btn { transition: padding 0.9s, font-size 0.9s, transform 0.9s; }
  .explore-done.explore-intro .explore-done-btn { transform: scale(1.6); transform-origin: bottom right; animation: explore-pop 0.45s ease-out; }
  @keyframes explore-pop { from { transform: scale(0.6); opacity: 0; } to { transform: scale(1.6); opacity: 1; } }
  .explore-done-btn { touch-action: none; }
  @keyframes explore-pulse {
    0%, 100% { box-shadow: 0 0 0 0 rgba(245, 124, 0, 0.6); }
    50%      { box-shadow: 0 0 0 14px rgba(245, 124, 0, 0); }
  }
  .tutorial-btn-explore { background: #fff3e0; border-color: #f57c00; color: #e65100; font-weight: bold; }
  .tutorial-btn-explore.explore-needed { animation: explore-pulse 1.6s ease-in-out infinite; }
  .reply-right { color: #2e7d32; }
  .reply-wrong { color: #c62828; }
  .guide-veil { position: fixed; inset: 0; z-index: 3290; background: rgba(15, 23, 42, 0.72); }
  .tutorial-guide.guide-replay { z-index: 2400; }      /* (under the bar of the replay) */
  .tutorial-acting {
    position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 10002;
    background: #fff; border: 1px solid #ccc; border-radius: 6px; padding: 6px 14px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2); color: #555; pointer-events: none;
  }
  /* letters of the stages of an instruction (D, E, L, W, R) in the texts of the cards */
  .stage { font-weight: bold; color: #000; }
  /* a symbol of a cell of the timeline (· -), in a square, as in the timeline */
  .cell-sym { display: inline-block; min-width: 1.35em; height: 1.35em; line-height: 1.25em; text-align: center; vertical-align: middle;
              border: 1.5px solid #555; border-radius: 3px; background: #fff; font-family: monospace; font-weight: bold; color: #000; margin: 0 0.1em; }
  /* the question that a card asks the student to think about */
  .card-ask { font-size: 1.15em; }
  .question-text p { margin: 0 0 6px; }
  .question-text p:last-child { margin-bottom: 0; }
  .step-done-description    { margin-top: 0.4em; padding-top: 0.4em; border-top: 1px solid #e5e7eb; }
  .card-contents { list-style: none; margin: 0.4em 0 0.6em; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .card-part { display: flex; align-items: baseline; gap: 10px; width: 100%; text-align: left; border: 1.5px solid #c9d6ea; background: #f7f9fc; color: #607d8b; }
  .card-contents .now .card-part { border-color: #1a4fb3; background: #eef4ff; color: #1a4fb3; font-weight: 600; animation: explore-pulse 1.6s ease-in-out infinite; }
  .card-contents .done .card-part { border-color: #81c784; background: #f1f8f1; color: #2e7d32; }
  .card-part:disabled { cursor: default; opacity: 1; }
  .card-part-mark { flex: 0 0 1.6em; height: 1.6em; line-height: 1.6em; border-radius: 50%; text-align: center; color: #fff; background: #90a4ae; }
  .card-contents .now .card-part-mark { background: #1a4fb3; }
  .card-contents .done .card-part-mark { background: #2e7d32; }
  .card-part-time { font-weight: 400; color: #78909c; }
  .card-contents-end { align-self: flex-end; }
  /* the buttons of a card are centred, and the ones of another action (see again / answer) are apart */
  .card-choices { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 12px; margin: 0.8em 0 0.9em; }
  .help-box { margin: 10px 0 4px; padding: 8px 10px; border: 1px dashed #c9a227; border-radius: 8px; background: #fffbea; }
  .help-buttons { display: flex; flex-wrap: wrap; gap: 6px; }
  .help-btn { border: 1px solid #c9a227; background: #fff; color: #7a5b00; padding: 3px 10px; }
  .help-btn.used { background: #fff3c4; }
  .help-text { margin-top: 6px; color: #333; line-height: 1.45; }
  .card-choice  { border: 1.5px solid #7aa2e3; background: #f4f8ff; color: #1a4fb3; }
  .card-choice.chosen { background: #1a4fb3; color: #fff; border-color: #1a4fb3; }
  .card-choice:disabled:not(.chosen) { opacity: 0.55; cursor: default; }
  .card-choice.chosen:disabled { opacity: 1; cursor: default; }
  .step-choice-reply { flex: 0 0 100%; text-align: center; font-size: 1.3rem; line-height: 1.25; font-weight: 700; color: #1a4fb3; }
  /* a point that starts with its own letter: (A), (B) */
  .step-description .card-point { padding-left: 1.9em; text-indent: -1.9em; }
  /* a discreet note */
  .question-text .card-note, .step-description .card-note { margin: 0.5em 0 0; color: #777; font-size: 0.86em; font-weight: 400; line-height: 1.4; }
  /* an important sentence of a card */
  .one-line .step-description > * { white-space: nowrap; }
  /* the cards under a short timeline: low, with less room around the header, the texts and the buttons */
  .tutorial-tooltip.card-flat .tutorial-header { padding: 1px 16px; }
  .tutorial-tooltip.card-flat .tutorial-header h3 { margin: 0.05em 0; }
  .tutorial-tooltip.card-flat .tutorial-content { padding: 5px 10px 6px; }
  .tutorial-tooltip.card-flat .step-description { margin: 0 0 0.25em; }
  .tutorial-tooltip.card-flat .step-description p { margin-bottom: 2px; }
  .tutorial-tooltip.card-flat .card-key { margin: 0.15em 0 0.3em !important; padding: 0.3em 0.9em; }
  .tutorial-tooltip.card-flat .card-demo { margin: 0.1em auto 0.3em; padding-top: 2px; padding-bottom: 2px; }
  .tutorial-tooltip.card-flat .tutorial-actions .tutorial-btn { padding-top: 2px; padding-bottom: 2px; }   /* (measured in one line: position under-timeline) */
  .card-key { margin: 0.7em 0 !important; padding: 0.5em 0.9em; border-left: 5px solid #f9a825; border-radius: 6px; background: #fff3c4; color: #333; font-size: 1.12em; font-weight: 600; }
  .tutorial-tooltip.card-big .step-choice-reply { font-size: clamp(1.2rem, 3vh, 1.7rem); }
  /* style "big": large print and little text */
  .tutorial-tooltip.card-big .tutorial-header h3 { font-size: clamp(1.05rem, 3.4vh, 1.75rem); }
  .tutorial-tooltip.card-big .step-description { font-size: clamp(0.95rem, 2.6vh, 1.5rem); line-height: 1.4; color: #333; }
  .tutorial-tooltip.card-big .step-description p, .tutorial-tooltip.card-big .tutorial-content .step-description li { font-size: inherit; line-height: inherit; color: inherit; }
  .tutorial-tooltip.card-big .card-choice { font-size: clamp(0.95rem, 2.4vh, 1.35rem); padding: 0.3em 0.9em; }
  .tutorial-tooltip.card-big .card-demo { font-size: clamp(0.95rem, 2.1vh, 1.2rem); }
  .tutorial-tooltip.card-big .tutorial-actions .tutorial-btn { font-size: clamp(0.95rem, 2vh, 1.15rem); }
  #tutorial-predict .task-row { display: flex; align-items: center; flex-wrap: wrap; gap: 0.4em 1em; }
  #tutorial-predict #tutorial-prediction { width: 6em; }
  #tutorial-predict { margin-bottom: 0.8em; }
  #tutorial-predict .task-status { margin-top: 0.5em; }
  #tutorial-predict .task-comment { margin-top: 0.4em; color: #555; }
  #tutorial-predict .step-result-description { margin-top: 0.5em; }
  .task-status.task-ok  { color: #2e7d32; }
  .task-status.task-far { color: #c62828; }

  .tutorial-highlight-pulse {
    animation:        tutorial-pulse 5s infinite ease-in-out;
    transform-origin: center center;
  }

  @keyframes tutorial-pulse {
    0%   { box-shadow: 0 0 0 0    rgba(0, 122, 204, 0.7); }
    70%  { box-shadow: 0 0 0 10px rgba(0, 122, 204, 0);   }
    100% { box-shadow: 0 0 0 0    rgba(0, 122, 204, 0);   }
  }

  /* Highlight with an outline: unlike a border or a scale transform, it does not change the
     size or position of the element, so large panels are not cut or pushed over others */
  .tutorial-highlighted {
    position:       relative;
    z-index:        9998 !important;
    outline:        4px solid #007acc !important;
    outline-offset: 2px !important;
    border-radius:  6px !important;
    box-shadow:     0 0 20px rgba(0, 122, 204, 0.5) !important;
  }

  .tutorial-system {
    position: fixed;
    z-index: 9999;
  }

  .tutorial-overlay {
    top:    0;
    left:   0;
    width:  100vw;
    height: 100vh;
    z-index:  9999;
    position: fixed;
    background: transparent;
    pointer-events: none;
    transition:     opacity 0.3s ease-in-out;
  }

  .tutorial-tooltip {
    display:        flex;
    flex-direction: column;
    position:    fixed;
    overflow:    hidden;
    width:       fit-content;
    max-width:   calc(100vw - 32px);
    max-height:  calc(100vh - 56px);
    background:  white;
    box-shadow:  0 8px 24px rgba(0, 0, 0, 0.3);
    padding:     0;
    opacity:     0;

    z-index:    10001;
    pointer-events: auto;
    resize:     both;
    transition: opacity 0.8s cubic-bezier(0.25, 0.46, 0.45, 0.94),
              transform 0.8s cubic-bezier(0.25, 0.46, 0.45, 0.94);

    border-radius: 10px;
    transform:     translateY(-10px) scale(0.95);
    animation:     tutorial-tooltip-appear 0.8s ease-out forwards;

    will-change:   transform, opacity;
    box-sizing:    border-box;
  }

  @keyframes tutorial-tooltip-appear {
    from {
      opacity: 0;
      transform: translateY(-10px) scale(0.95);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .tutorial-tooltip .tutorial-header {
    padding: 6px 20px 6px 20px;
    border-bottom: 1px solid #e9ecef;
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-shrink: 0;
  }

  .tutorial-tooltip .tutorial-content {
    padding: 10px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    word-wrap: break-word;
  }

  .tutorial-header {
    background:  white;
    font-weight:    600;
    border-radius:  8px 8px 0 0;
    cursor:         grab;
    user-select:    none;
  }

  .tutorial-header h3 {
    margin:    0 0 1px 0;
    color:     #333;
    font-size: 1.125rem;
  }

  .tutorial-header:active {
    cursor: grabbing;
  }

  .tutorial-header span {
    flex: 1;
    text-align: center;
  }

  .tutorial-content h3 {
    margin:    0 0 1px 0;
    color:     #333;
    font-size: 1.125rem;
  }

  .tutorial-content p {
    margin:      0 0 7.5px 0;
    color:       #666;
    line-height: 1.5;
    font-size:   1rem;
  }

  /* the points of a list, in the same print as the paragraphs */
  .tutorial-tooltip:not(.card-takeaway) .tutorial-content .step-description li { color: #666; line-height: 1.5; font-size: 1rem; }

  .tutorial-content :deep(code) {
    background:    #f4f4f4;
    padding:       2px 4px;
    border-radius: 3px;
    font-family:   monospace;
    font-size:     0.875rem;
  }

  .tutorial-actions {
    gap:     10px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
  }

  .tutorial-btn {
    padding:       4px 16px;
    border:        1px solid #ddd;
    border-radius: 4px;
    background:    white;
    cursor:        pointer;
    font-size:     1rem;
    transition:    all 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94);
    transform:     translateY(0);
  }

  .tutorial-btn:hover:not(:disabled) {
    background: #f5f5f5;
    transform:  translateY(-1px);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  .tutorial-btn:disabled {
    opacity: 0.5;
    cursor:  not-allowed;
  }

  .tutorial-btn-primary {
    background:   #007acc;
    color:        white;
    border-color: #007acc;
  }

  .tutorial-btn-primary:hover:not(:disabled) {
    background: #005999;
    transform:  translateY(-1px);
    box-shadow: 0 2px 12px rgba(0, 122, 204, 0.3);
  }

  .tutorial-btn-disabled {
    background:   #cccccc !important;
    color:        #666666 !important;
    border-color: #cccccc !important;
    cursor:  not-allowed !important;
    opacity: 0.7;
  }

  .tutorial-btn-disabled:hover {
    background: #cccccc !important;
    transform:  none !important;
    box-shadow: none !important;
  }

  .tutorial-progress {
    font-size:   0.875rem;
    color:       #666;
    white-space: nowrap;
  }

  .tutorial-close {
    position:    absolute;
    top:         0px;
    right:       0px;
    background:  none;
    border:      none;
    font-size:   1.125rem;
    cursor:      pointer;
    color:       #999;
    line-height: 0.8;
  }

  .tutorial-close:hover {
    color: #333;
  }

  .tutorial-launcher {
    position: fixed;
    bottom:   20px;
    right:    20px;
    z-index:  10000;
  }

  .tutorial-launcher-btn {
    width:         50px;
    height:        50px;
    border-radius: 50%;
    background:    #007acc;
    color:         white;
    border:        none;
    cursor:        pointer;
    box-shadow:    0 4px 12px rgba(0, 122, 204, 0.4);
    transition:    all 0.3s;
    display:       flex;
    align-items:   center;
    justify-content: center;
  }

  .tutorial-launcher-btn:hover {
    background:  #005999;
    transform:   scale(1.1);
  }

  .tutorial-icon {
    font-size:   2rem;
    font-weight: bolder;
  }

  .tutorial-menu {
    bottom:  20px;
    right:   20px;
    padding: 8px;
    width:      360px;
    max-height: 500px;
    position:   absolute;
    background: white;
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
    overflow-y: auto;
  }

  .tutorial-menu h4 {
    margin:    0 0 10px 0;
    color:     #333;
    font-size: 1rem;
  }

  .tutorial-list {
    display: flex;
    gap:     4px;
    flex-direction: column;
  }

  .tutorial-menu-item {
    background: none;
    border:     2px solid #ddd;
    padding:    5px;
    cursor:     pointer;
    text-align: left;
    transition: all 0.2s;
    border-radius: 6px;
  }

  .tutorial-menu-item:hover {
    background:  #f5f5f5;
    border-color: #007acc;
  }

  .tutorial-item-content strong {
    display:       block;
    color:         #333;
    margin-bottom: 2px;
    font-size:     1rem;
  }

  .tutorial-item-content p {
    margin:     0;
    color:      #666;
    font-size:  0.875rem;
    line-height: 1.4;
  }

  .tutorial-item-wrapper {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
  }

  .tutorial-delete-btn.tutorial-edit-btn {
    background: #d6e4fb;
    color:      #1a4fb3;
    margin-right: 4px;
  }
  .tutorial-delete-btn.tutorial-edit-btn:hover {
    background: #b9d0f7;
  }

  .preview-badge,
  .tutorial-header .preview-badge,
  .question-header .preview-badge {
    flex:          0 0 auto;
    width:         auto;
    align-self:    center;
    margin-left:   auto;
    margin-right:  8px;
    padding:       1px 6px;
    border-radius: 4px;
    background:    #fff3c4;
    color:         #7a5a00;
    font-size:     0.875rem;
    font-weight:   700;
    letter-spacing: 0.05em;
  }

  .tutorial-delete-btn {
    background: #eed1d1;
    color: white;
    border: none;
    border-radius: 50%;
    width: 30px;
    height: 30px;
    font-size: 1rem;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s ease;
    flex-shrink: 0;
  }

  .tutorial-delete-btn:hover {
    background: #ff0000;
    transform: scale(1.1);
  }

  .tutorial-delete-btn:active {
    transform: scale(0.95);
  }

  .tutorial-menu-separator {
    height:     3px;
    background: #eee;
    margin:     4px 0;
  }

  .tutorial-paused-section {
    border-bottom:  2px solid #eee;
  }

  .tutorial-paused-header {
    text-align:    center;
    margin-bottom: 8px;
  }

  .tutorial-paused-header h5 {
    margin:      0 0 2px 0;
    color:       #333;
    font-size:   1.125rem;
    font-weight: 600;
  }

  .tutorial-paused-info {
    margin:     0;
    color:      #666;
    font-size:  1rem;
    font-style: italic;
  }

  .tutorial-action-buttons {
    display:       flex;
    gap:           8px;
    margin-bottom: 4px;
  }

  .tutorial-action-btn {
    flex: 1;
    display: flex;
    align-items: center;
    gap:     8px;
    padding: 8px 12px;
    border:  none;
    border-radius: 8px;
    cursor:      pointer;
    transition: all 0.3s ease;
    text-align: left;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  }

  .tutorial-action-icon {
    font-size:   1.125rem;
    line-height: 1;
  }

  .tutorial-action-content {
    display:        flex;
    flex-direction: column;
    gap: 2px;
  }

  .tutorial-action-content strong {
    font-size:   1rem;
    font-weight: bold;
    line-height: 1.2;
  }

  .tutorial-action-content span {
    font-size:   0.875rem;
    opacity:     0.8;
    line-height: 1.2;
  }

  .tutorial-resume-btn {
    background: linear-gradient(135deg, #28a745, #20893e);
    color: white;
  }

  .tutorial-resume-btn:hover {
    background: linear-gradient(135deg, #218838, #1e7e34);
    transform: translateY(-1px);
    box-shadow: 0 4px 8px rgba(40, 167, 69, 0.3);
  }

  .tutorial-stop-btn {
    background: linear-gradient(135deg, #dc3545, #c82333);
    color: white;
  }

  .tutorial-stop-btn:hover {
    background: linear-gradient(135deg, #c82333, #bd2130);
    transform: translateY(-1px);
    box-shadow: 0 4px 8px rgba(220, 53, 69, 0.3);
  }

.question-overlay {
  display:  flex;
  position: fixed;
  top:      0;
  left:     0;
  width:    100vw;
  height:   100vh;
  background: rgba(0, 0, 0, 0.6);
  z-index: 10000;
  align-items:     flex-start;
  justify-content: center;
  animation:       fadeIn 0.3s ease-out;
}

@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

.question-panel {
  background:     white;
  border-radius:  15px;
  max-width:      calc(100vw - 32px);
  max-height:     calc(100vh - 10px);
  min-width:      260px;
  min-height:     140px;
  box-sizing:     border-box;
  display:        flex;
  flex-direction: column;
  box-shadow:     0 16px 48px rgba(0, 0, 0, 0.3);
  animation:      slideUp 0.4s ease-out;
  position:       relative;
  overflow:       hidden;
  resize:         both;      /* by its bottom right corner, like the cards */
}

@keyframes slideUp {
  from {
    opacity: 0;
    transform: translateY(30px) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.question-close {
  position: absolute;
  top:      0px;
  right:    0px;
  background:  none;
  border:      none;
  font-size:   1.5rem;
  cursor:      pointer;
  color:       #999;
  line-height: 1;
  z-index:     10;
  transition:  color 0.2s;
}

.question-close:hover {
  color: #333;
}

.question-header {
  padding:       4px 8px;
  border-bottom: 1px solid #f0f0f0;
  background:    linear-gradient(135deg, #8b5cf6, #7c3aed);
  color:         white;
  display:       flex;
  align-items:   center;
  gap:           12px;
  width:         100%;
  box-sizing:    border-box;
  cursor:        move;
  user-select:   none;
  touch-action:  none;
}

.question-badge {
  display:       inline-block;
  background:    rgba(255, 255, 255, 0.2);
  padding:       3px 3px;
  border-radius: 16px;
  font-size:     0.875rem;
  font-weight:   bold;
  margin-bottom: 0px;
  background:    #007bff;
  color:         white;
  flex-shrink:   0;
}

.question-header h2 {
  margin:      0;
  margin-right: 30px;
  font-size:   1rem;
  font-weight: 600;
  flex:        1;
  min-width:   0; /* Importante para que funcione text-overflow */
  overflow:    hidden;
  text-overflow: ellipsis;
  white-space:  nowrap;
}

.question-body {
  padding:    10px 10px;
  overflow-y: auto;
  flex:       1;
}

.question-text {
  font-size: 1rem;
  line-height: 1.6;
  color: #333;
  margin: 0 0 3px 0;
}

.question-text :deep(code) {
  background:    #f4f4f4;
  padding:       2px 6px;
  border-radius: 3px;
  font-family:   monospace;
}

.question-image {
  margin-bottom: 5px;
  text-align:    center;
  cursor:        pointer;
  position:      relative;
}

.step-image {
  margin:     5px 0;
  text-align: center;
  cursor:     pointer;
  position:   relative;
}

.question-image img,
.step-image img {
  max-width:     100%;
  max-height:    300px;
  border-radius: 8px;
  border:        1px solid #e5e7eb;
  box-shadow:    0 2px 8px rgba(0, 0, 0, 0.1);
  transition:    transform 0.2s, box-shadow 0.2s;
}

.question-image:hover img,
.step-image:hover img {
  transform:  scale(1.02);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.15);
}

.question-image .image-hint,
.step-image .image-hint {
  display:    block;
  font-size:  0.875rem;
  color:      #6b7280;
  margin-top: 2px;
  opacity:    0.7;
}

.question-image:hover .image-hint,
.step-image:hover .image-hint {
  opacity: 1;
}

.lightbox-overlay {
  position: fixed;
  top:      0;
  left:     0;
  right:    0;
  bottom:   0;
  background:      rgba(0, 0, 0, 0.85);
  display:         flex;
  align-items:     center;
  justify-content: center;
  z-index:         100000;
  animation:       fadeIn 0.2s ease-out;
}

.lightbox-content {
  position:   relative;
  max-width:  90vw;
  max-height: 90vh;
  display:     flex;
  align-items: center;
  justify-content: center;
}

.lightbox-content img {
  max-width:  90vw;
  max-height: 90vh;
  width:      auto;
  height:     auto;
  min-width:  400px;
  min-height: 400px;
  object-fit: contain;
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
  background: white;
}

.lightbox-close {
  position: absolute;
  top: -40px;
  right: 0;
  background: none;
  border: none;
  color: white;
  font-size: 2rem;
  cursor: pointer;
  padding: 8px;
  line-height: 1;
  opacity: 0.8;
  transition: opacity 0.2s;
}

.lightbox-close:hover {
  opacity: 1;
}

  .question-mode-info {
    background: #f5f3ff;
    padding: 6px 14px;
    border-radius: 8px;
    font-size: 0.875rem;
    color: #6b7280;
    margin-bottom: 8px;
  }

  .answers-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .answer-option {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 16px;
    border: 2px solid #e5e7eb;
    border-radius: 10px;
    background: white;
    cursor: pointer;
    transition: all 0.2s;
    text-align: left;
    width: 100%;
  }

  .answer-option:hover:not(:disabled) {
    border-color: #8b5cf6;
    background: #faf5ff;
  }

  .answer-option.selected {
    border-color: #8b5cf6;
    background: #f5f3ff;
  }

  .answer-option.correct {
    border-color: #10b981;
    background: #ecfdf5;
  }

  .answer-option.partial-correct {
    border-color: #10b981;
    background: #ecfdf5;
  }

  .answer-option.wrong {
    border-color: #ef4444;
    background: #fef2f2;
  }

  .answer-option:disabled {
    cursor: default;
  }

  .answer-wrapper {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .answer-letter {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    background: #e5e7eb;
    color: #374151;
    font-weight: 600;
    font-size: 0.875rem;
    border-radius: 6px;
    flex-shrink: 0;
  }

  .answer-option.selected .answer-letter {
    background: #8b5cf6;
    color: white;
  }

  .answer-option.correct .answer-letter,
  .answer-option.partial-correct .answer-letter {
    background: #10b981;
    color: white;
  }

  .answer-option.wrong .answer-letter {
    background: #ef4444;
    color: white;
  }

  .answer-text {
    flex: 1;
    font-size: 1rem;
    color: #374151;
    line-height: 1.4;
  }

  .answer-text :deep(code) {
    background: #f4f4f4;
    padding: 2px 6px;
    border-radius: 3px;
    font-family: monospace;
  }

  .answer-indicator {
    font-size: 1rem;
    font-weight: bold;
  }

  .answer-indicator.correct {
    color: #10b981;
  }

  .answer-indicator.partial-correct {
    color: #10b981;
  }

  .answer-indicator.wrong {
    color: #ef4444;
  }

  .answer-feedback {
    margin-top: 6px;
    margin-left: 40px;
    padding: 0px 12px;
    border-radius: 6px;
    font-size: 0.875rem;
    line-height: 1.4;
    animation: fadeIn 0.3s ease-out;
  }

  .answer-feedback :deep(code) {
    background: rgba(0, 0, 0, 0.1);
    padding: 2px 6px;
    border-radius: 3px;
    font-family: monospace;
  }

  .answer-feedback.feedback-correct {
    background: #ecfdf5;
    color: #065f46;
    border-left: 3px solid #10b981;
  }

  .answer-feedback.feedback-wrong {
    background: #fef2f2;
    color: #991b1b;
    border-left: 3px solid #ef4444;
  }

  .feedback-section {
    margin-top: 4px;
    animation: fadeIn 0.3s ease-out;
  }

  .feedback-box {
    padding: 2px 16px;
    border-radius: 8px;
  }

  .feedback-box h4 {
    margin: 0 0 0px 0;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .feedback-correct {
    background: #ecfdf5;
    border: 1px solid #10b981;
  }

  .feedback-correct h4 {
    color: #059669;
  }

  .feedback-wrong {
    background: #fef2f2;
    border: 1px solid #ef4444;
  }

  .feedback-wrong h4 {
    color: #dc2626;
  }

  .question-actions {
    padding: 6px 20px;
    border-top: 1px solid #f0f0f0;
    display: flex;
    justify-content: space-between;
    gap: 10px;
    background: #f9fafb;
  }

  .tutorial-btn-retry {
    background: #f59e0b;
    color: white;
    border-color: #f59e0b;
  }

  .tutorial-btn-retry:hover:not(:disabled) {
    background: #d97706;
    transform: translateY(-1px);
    box-shadow: 0 2px 12px rgba(245, 158, 11, 0.3);
  }

  @keyframes tutorial-message-appear {
    from {
      opacity: 0;
      transform: translate(-50%, -50%) scale(0.8);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
  }


  /* Actions of the cards on the simulator, and numeric answers */
  .tutorial-running {
    margin: 0.4em 0; padding: 0.3em 0.6em; border-radius: 4px;
    background: #fff7e0; color: #7a5a00; font-size: 0.9em;
  }
  .tutorial-btn-showme {
    background: #e8f5e9; border-color: #66bb6a; color: #1b5e20; font-weight: 600;
  }
  .tutorial-btn-showme:disabled { opacity: 0.6; cursor: wait; }
  .numeric-answer { margin: 0.8em 0; }
  .numeric-answer input {
    width: 9em; padding: 0.4em 0.6em; font-size: 1.1em;
    border: 1px solid #b0b8c4; border-radius: 6px;
  }
  .numeric-unit { margin-left: 0.5em; color: #555; }
  .numeric-answer .answer-feedback { margin-top: 0.6em; }
  .numeric-field { margin-bottom: 0.6em; }
  .numeric-field-row { display: flex; align-items: center; gap: 0.5em; flex-wrap: wrap; }
  .numeric-label { min-width: 7em; font-weight: 600; color: #333; }
  .numeric-field-row .numeric-unit { margin-left: 0; white-space: nowrap; }
  .numeric-field-row input { width: 6em; }
  .numeric-field-row .answer-indicator { position: static; font-weight: bold; }
  .numeric-field-row .answer-indicator.correct { color: #2e7d32; }
  .numeric-field-row .answer-indicator.wrong { color: #c62828; }
  .feedback-saved { background: #eef3fb; border-left: 3px solid #3b6fb6; color: #333; }

</style>

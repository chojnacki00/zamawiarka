<template>
  <div class="work-time-entry-editor-overlay" @click.self="requestClose">
    <section class="work-time-entry-editor" role="dialog" aria-modal="true" aria-labelledby="work-time-entry-editor-title">
      <button class="work-time-entry-editor-close" type="button" aria-label="Zamknij" :disabled="pending" @click="requestClose">×</button>
      <h2 id="work-time-entry-editor-title">Edytuj obecność</h2>
      <p class="work-time-entry-editor-person">Osoba: <strong>{{ employeeName }}</strong></p>

      <div class="work-time-entry-editor-dates">
        <WorkTimeDateTimeRow
          v-model:date-value="form.startDate"
          v-model:time-value="form.startTime"
          date-label="Data od"
          time-label="Godzina od"
          time-placeholder="08:00"
          @time-blur="normalizeTime('startTime')"
        />
        <label v-if="isOpenEntry" class="work-time-entry-editor-toggle">
          <input :checked="form.finishEntry" type="checkbox" :disabled="pending" @change="setFinishEntry($event.target.checked)">
          <span>Zakończ obecność</span>
        </label>
        <WorkTimeDateTimeRow
          v-if="!isOpenEntry || form.finishEntry"
          v-model:date-value="form.endDate"
          v-model:time-value="form.endTime"
          date-label="Data do"
          time-label="Godzina do"
          time-placeholder="16:00"
          @time-blur="normalizeTime('endTime')"
        />
      </div>

      <label class="work-time-entry-editor-field">
        Opis zmiany <span>(opcjonalnie)</span>
        <textarea v-model="form.description" maxlength="200" rows="3" placeholder="Dodaj krótki opis" :disabled="pending"></textarea>
      </label>
      <label v-if="timeChanged" class="work-time-entry-editor-field">
        Powód korekty godzin
        <textarea v-model="form.reason" maxlength="200" rows="3" placeholder="Podaj powód zmiany godzin" :disabled="pending"></textarea>
      </label>

      <div v-if="form.confirming" class="work-time-entry-editor-preview">
        <strong>Potwierdź zmianę</strong>
        <span>Przed: {{ beforeLabel }}</span>
        <span>Po: {{ afterLabel }}</span>
        <span v-if="form.description.trim()">Opis: {{ form.description.trim() }}</span>
        <span v-if="timeChanged">Powód: {{ form.reason.trim() }}</span>
      </div>
      <p v-if="visibleError" class="work-time-entry-editor-error" role="alert">{{ visibleError }}</p>

      <div class="work-time-entry-editor-actions">
        <button type="button" :disabled="pending" @click="form.confirming ? (form.confirming = false) : requestClose()">
          {{ form.confirming ? 'Wróć' : 'Anuluj' }}
        </button>
        <button class="primary" type="button" :disabled="pending" @click="form.confirming ? submit() : prepareConfirmation()">
          {{ pending ? 'Zapisywanie…' : form.confirming ? confirmationLabel : saveLabel }}
        </button>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, reactive, watch } from 'vue'
import WorkTimeDateTimeRow from './WorkTimeDateTimeRow.vue'
import {
  formatWorkTimeDateTime,
  localDateTimeToMillis,
  normalizeWorkTimeClockInput
} from '../../utils/workTime.js'

const props = defineProps({
  entry: { type: Object, required: true },
  employeeName: { type: String, required: true },
  timeZone: { type: String, default: 'Europe/Warsaw' },
  serverNowMillis: { type: Number, required: true },
  pending: { type: Boolean, default: false },
  error: { type: String, default: '' }
})
const emit = defineEmits(['cancel', 'save'])

const form = reactive({
  startDate: '', startTime: '', endDate: '', endTime: '',
  initialStartDate: '', initialStartTime: '', initialEndDate: '', initialEndTime: '',
  description: '', initialDescription: '', reason: '', finishEntry: false,
  confirming: false, error: ''
})

const originalStart = computed(() => Number(
  props.entry?.effectiveStartedAtMillis ?? props.entry?.startedAtMillis
))
const originalEnd = computed(() => {
  const value = props.entry?.effectiveEndedAtMillis ?? props.entry?.endedAtMillis
  return value == null ? null : Number(value)
})
const isOpenEntry = computed(() => !Number.isFinite(originalEnd.value))

const localInputParts = millis => {
  if (!Number.isFinite(Number(millis))) return { date: '', time: '' }
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: props.timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(Number(millis)))
    .filter(part => part.type !== 'literal')
    .map(part => [part.type, part.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

const reset = () => {
  const start = localInputParts(originalStart.value)
  const end = localInputParts(originalEnd.value)
  const description = props.entry?.description || ''
  Object.assign(form, {
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    initialStartDate: start.date,
    initialStartTime: start.time,
    initialEndDate: end.date,
    initialEndTime: end.time,
    description,
    initialDescription: description,
    reason: '',
    finishEntry: false,
    confirming: false,
    error: ''
  })
}

watch(() => [props.entry?.id, props.entry?.revision], reset, { immediate: true })

const startedAtMillis = computed(() => {
  if (
    form.startDate === form.initialStartDate &&
    form.startTime === form.initialStartTime
  ) return originalStart.value
  return localDateTimeToMillis({ date: form.startDate, time: form.startTime, timeZone: props.timeZone })
})
const endedAtMillis = computed(() => {
  if (isOpenEntry.value && !form.finishEntry) return null
  if (
    !isOpenEntry.value &&
    form.endDate === form.initialEndDate &&
    form.endTime === form.initialEndTime
  ) return originalEnd.value
  return localDateTimeToMillis({ date: form.endDate, time: form.endTime, timeZone: props.timeZone })
})
const timeChanged = computed(() => (
  startedAtMillis.value !== originalStart.value || endedAtMillis.value !== originalEnd.value
))
const descriptionChanged = computed(() => (
  (form.description.trim() || null) !== (form.initialDescription || null)
))
const beforeLabel = computed(() => `${formatWorkTimeDateTime(originalStart.value, props.timeZone)} – ${
  isOpenEntry.value ? 'obecność trwa' : formatWorkTimeDateTime(originalEnd.value, props.timeZone)
}`)
const afterLabel = computed(() => {
  if (!Number.isFinite(startedAtMillis.value)) return 'Nieprawidłowa data lub godzina'
  if (endedAtMillis.value == null) return `${formatWorkTimeDateTime(startedAtMillis.value, props.timeZone)} – obecność trwa`
  if (!Number.isFinite(endedAtMillis.value)) return 'Nieprawidłowa data lub godzina'
  return `${formatWorkTimeDateTime(startedAtMillis.value, props.timeZone)} – ${formatWorkTimeDateTime(endedAtMillis.value, props.timeZone)}`
})
const visibleError = computed(() => form.error || props.error)
const saveLabel = computed(() => isOpenEntry.value && form.finishEntry ? 'Zapisz i zakończ' : 'Zapisz')
const confirmationLabel = computed(() => isOpenEntry.value && form.finishEntry
  ? 'Potwierdź, zapisz i zakończ'
  : 'Potwierdź i zapisz')

const normalizeTime = field => { form[field] = normalizeWorkTimeClockInput(form[field]) }
const setFinishEntry = value => {
  form.finishEntry = Boolean(value)
  form.confirming = false
  form.error = ''
  if (!form.finishEntry) {
    form.endDate = ''
    form.endTime = ''
    return
  }
  const end = localInputParts(props.serverNowMillis)
  form.endDate = end.date
  form.endTime = end.time
}
const requestClose = () => { if (!props.pending) emit('cancel') }

const prepareConfirmation = () => {
  normalizeTime('startTime')
  if (!isOpenEntry.value || form.finishEntry) normalizeTime('endTime')
  form.error = ''
  if (!Number.isFinite(startedAtMillis.value)) {
    form.error = 'Wybierz prawidłową datę i godzinę wejścia.'
    return
  }
  if (startedAtMillis.value > props.serverNowMillis) {
    form.error = 'Godzina wejścia nie może być z przyszłości.'
    return
  }
  if (endedAtMillis.value != null && (
    !Number.isFinite(endedAtMillis.value) ||
    endedAtMillis.value <= startedAtMillis.value
  )) {
    form.error = 'Godzina wyjścia musi być późniejsza od godziny wejścia.'
    return
  }
  if (endedAtMillis.value != null && endedAtMillis.value > props.serverNowMillis) {
    form.error = 'Godzina wyjścia nie może być z przyszłości.'
    return
  }
  if (!timeChanged.value && !descriptionChanged.value) {
    form.error = 'Nie zmieniono godzin ani opisu.'
    return
  }
  if (timeChanged.value && form.reason.trim().length < 3) {
    form.error = 'Podaj krótki powód korekty godzin.'
    return
  }
  form.confirming = true
}

const submit = () => {
  if (props.pending) return
  emit('save', {
    startedAtMillis: startedAtMillis.value,
    endedAtMillis: endedAtMillis.value,
    description: form.description.trim() || null,
    reason: timeChanged.value ? form.reason.trim() : null
  })
}
</script>

<style scoped>
.work-time-entry-editor-overlay{position:fixed;inset:0;z-index:1400;display:grid;place-items:center;padding:12px;background:rgba(15,23,42,.48);backdrop-filter:blur(3px)}
.work-time-entry-editor{position:relative;width:min(100%,560px);max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box;padding:22px;border-radius:20px;background:#fff;box-shadow:0 24px 70px rgba(15,23,42,.32)}
.work-time-entry-editor h2{margin:0 44px 8px 0}.work-time-entry-editor-person{margin:0 0 14px;color:#475569}
.work-time-entry-editor-close{position:absolute;top:12px;right:12px;width:40px;height:40px;border:0;border-radius:50%;color:#fff;background:#ef4444;font-size:26px;font-weight:900}
.work-time-entry-editor-dates{display:grid;gap:12px;margin:16px 0}.work-time-entry-editor-toggle{display:flex;align-items:center;gap:10px;min-height:44px;padding:0 12px;border:1px solid #bfdbfe;border-radius:12px;color:#1e3a8a;background:#eff6ff;font-size:14px;font-weight:850}.work-time-entry-editor-toggle input{width:20px;height:20px;margin:0;accent-color:#2563eb}
.work-time-entry-editor-field{display:grid;gap:7px;margin-top:12px;color:#334155;font-size:13px;font-weight:850}.work-time-entry-editor-field span{font-weight:650}.work-time-entry-editor-field textarea{width:100%;min-height:76px;box-sizing:border-box;resize:vertical;padding:11px;border:1px solid #cbd5e1;border-radius:12px;font:inherit}
.work-time-entry-editor-preview{display:grid;gap:5px;margin-top:14px;padding:12px;border-radius:12px;color:#334155;background:#f1f5f9;font-size:13px}.work-time-entry-editor-error{padding:11px 13px;border-radius:12px;color:#991b1b;background:#fee2e2;font-weight:750}
.work-time-entry-editor-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:16px}.work-time-entry-editor-actions button{min-height:46px;padding:0 16px;border:1px solid #cbd5e1;border-radius:12px;background:#fff;font-weight:850}.work-time-entry-editor-actions .primary{border-color:#2563eb;color:#fff;background:#2563eb}
@media(max-width:520px){.work-time-entry-editor{padding:20px 16px}.work-time-entry-editor-actions{display:grid;grid-template-columns:1fr}.work-time-entry-editor-actions button{width:100%}}
</style>

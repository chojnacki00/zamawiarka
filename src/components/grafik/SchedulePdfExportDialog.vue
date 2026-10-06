<template>
  <div
    class="app-dialog-overlay schedule-pdf-overlay"
    role="presentation"
    @click.self="emitClose"
  >
    <section
      class="app-dialog-card schedule-pdf-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="schedule-pdf-title"
    >
      <button
        class="schedule-pdf-close"
        type="button"
        aria-label="Zamknij eksport PDF"
        :disabled="isGenerating"
        @click="emitClose"
      >×</button>

      <div class="schedule-pdf-heading">
        <PdfDocumentIcon :size="34" />
        <div>
          <h3 id="schedule-pdf-title">Czy generować PDF?</h3>
          <p>
            Grafik pracowników z dniami, stanowiskami i pełnymi godzinami
            zmian.
          </p>
        </div>
      </div>

      <div class="schedule-pdf-date-grid">
        <label>
          <span>Data od</span>
          <input
            v-model="dateFrom"
            type="date"
            :min="schedule.dateFrom"
            :max="schedule.dateTo"
            :disabled="isGenerating"
          >
        </label>
        <label>
          <span>Data do</span>
          <input
            v-model="dateTo"
            type="date"
            :min="schedule.dateFrom"
            :max="schedule.dateTo"
            :disabled="isGenerating"
          >
        </label>
      </div>

      <fieldset class="schedule-pdf-groups">
        <legend>Grupy pracowników</legend>
        <label class="schedule-pdf-group-option">
          <input
            :checked="includeAllGroups"
            type="checkbox"
            :disabled="isGenerating"
            @change="toggleAllGroups"
          >
          <span>Wszyscy</span>
          <small>Także pracownicy bez przypisanej grupy</small>
        </label>
        <label
          v-for="group in groups"
          :key="group.id"
          class="schedule-pdf-group-option"
        >
          <input
            :checked="selectedGroupIds.includes(group.id)"
            type="checkbox"
            :disabled="isGenerating"
            @change="toggleGroup(group.id, $event)"
          >
          <span>{{ group.name }}</span>
        </label>
        <p v-if="!groups.length" class="schedule-pdf-groups-empty">
          Brak zdefiniowanych grup pracowniczych.
        </p>
      </fieldset>

      <div v-if="validationError" class="schedule-pdf-error" role="alert">
        {{ validationError }}
      </div>
      <div v-else-if="error" class="schedule-pdf-error" role="alert">
        {{ error }}
      </div>

      <div class="schedule-pdf-actions">
        <button
          class="schedule-pdf-cancel"
          type="button"
          :disabled="isGenerating"
          @click="emitClose"
        >Anuluj</button>
        <button
          class="schedule-pdf-generate"
          type="button"
          :disabled="isGenerating || Boolean(validationError)"
          @click="emitGenerate"
        >{{ isGenerating ? 'Generowanie…' : 'Generuj PDF' }}</button>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import PdfDocumentIcon from '../PdfDocumentIcon.vue'
import { validateSchedulePdfRange } from '../../utils/schedulePdf.js'

const props = defineProps({
  schedule: {
    type: Object,
    required: true
  },
  isGenerating: {
    type: Boolean,
    default: false
  },
  error: {
    type: String,
    default: ''
  },
  groups: {
    type: Array,
    default: () => []
  }
})
const emit = defineEmits(['close', 'generate'])

const dateFrom = ref(props.schedule.dateFrom || '')
const dateTo = ref(props.schedule.dateTo || '')
const includeAllGroups = ref(true)
const selectedGroupIds = ref([])
const validationError = computed(() => {
  const rangeError = validateSchedulePdfRange({
    schedule: props.schedule,
    dateFrom: dateFrom.value,
    dateTo: dateTo.value
  })
  if (rangeError) return rangeError
  if (!includeAllGroups.value && !selectedGroupIds.value.length) {
    return 'Wybierz „Wszyscy” albo co najmniej jedną grupę pracowniczą.'
  }
  return ''
})

watch(() => props.schedule?.id, () => {
  dateFrom.value = props.schedule.dateFrom || ''
  dateTo.value = props.schedule.dateTo || ''
  includeAllGroups.value = true
  selectedGroupIds.value = []
})

const toggleAllGroups = event => {
  includeAllGroups.value = event.target.checked
  if (includeAllGroups.value) selectedGroupIds.value = []
}

const toggleGroup = (groupId, event) => {
  includeAllGroups.value = false
  if (event.target.checked) {
    selectedGroupIds.value = [
      ...new Set([...selectedGroupIds.value, groupId])
    ]
  } else {
    selectedGroupIds.value = selectedGroupIds.value.filter(
      selectedId => selectedId !== groupId
    )
  }
}

const emitClose = () => {
  if (!props.isGenerating) emit('close')
}

const emitGenerate = () => {
  if (props.isGenerating || validationError.value) return
  emit('generate', {
    dateFrom: dateFrom.value,
    dateTo: dateTo.value,
    includeAllGroups: includeAllGroups.value,
    selectedGroupIds: [...selectedGroupIds.value]
  })
}
</script>

<style scoped>
.schedule-pdf-overlay {
  z-index: 3600;
}

.schedule-pdf-dialog {
  width: min(92vw, 470px);
  max-width: calc(100vw - 24px);
  max-height: min(88dvh, 700px);
  box-sizing: border-box;
  overflow-y: auto;
  text-align: left;
}

.schedule-pdf-dialog > * {
  min-width: 0;
  box-sizing: border-box;
}

.schedule-pdf-close {
  position: sticky;
  z-index: 2;
  top: 0;
  display: grid;
  width: 42px;
  height: 42px;
  margin: -8px -4px 5px auto;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: #ffffff;
  background: #ef4444;
  box-shadow: 0 5px 14px rgba(220, 38, 38, 0.2);
  font-size: 27px;
  line-height: 1;
}

.schedule-pdf-close:disabled {
  opacity: 0.55;
}

.schedule-pdf-heading {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 12px;
}

.schedule-pdf-heading h3 {
  margin: 0;
  color: #0f172a;
  font-size: 21px;
}

.schedule-pdf-heading p {
  margin: 7px 0 0;
  color: #64748b;
  font-size: 13px;
  line-height: 1.45;
}

.schedule-pdf-date-grid {
  display: grid;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 20px;
  box-sizing: border-box;
}

.schedule-pdf-date-grid label {
  display: flex;
  width: 230px;
  inline-size: 230px;
  max-width: 100%;
  max-inline-size: 100%;
  min-width: 0;
  min-inline-size: 0;
  align-self: flex-start;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
}

.schedule-pdf-date-grid span {
  color: #475569;
  font-size: 12px;
  font-weight: 800;
}

.schedule-pdf-date-grid input[type="date"] {
  display: block;
  width: 230px;
  inline-size: 230px;
  max-width: 100%;
  max-inline-size: 100%;
  min-width: 0;
  min-inline-size: 0;
  min-height: 48px;
  padding: 10px 12px;
  border: 1px solid #bfdbfe;
  border-radius: 12px;
  box-sizing: border-box;
  color: #0f172a;
  background: #eff6ff;
  font: inherit;
  font-size: 16px;
  line-height: 1.25;
  -webkit-min-logical-width: 0;
}

.schedule-pdf-groups {
  display: grid;
  gap: 8px;
  margin-top: 14px;
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 13px;
  background: #f8fafc;
}

.schedule-pdf-groups legend {
  padding: 0 5px;
  color: #334155;
  font-size: 13px;
  font-weight: 850;
}

.schedule-pdf-group-option {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  min-height: 42px;
  align-items: center;
  column-gap: 9px;
  padding: 5px 8px;
  border-radius: 10px;
  color: #334155;
  background: #ffffff;
  font-size: 14px;
  font-weight: 750;
}

.schedule-pdf-group-option input {
  grid-row: 1 / span 2;
  width: 20px;
  height: 20px;
  accent-color: #2563eb;
}

.schedule-pdf-group-option small {
  color: #64748b;
  font-size: 11px;
  font-weight: 600;
}

.schedule-pdf-groups-empty {
  margin: 0;
  color: #64748b;
  font-size: 12px;
}

.schedule-pdf-error {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 11px;
  color: #b91c1c;
  background: #fee2e2;
  font-size: 12px;
  font-weight: 700;
}

.schedule-pdf-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
  margin-top: 18px;
}

.schedule-pdf-actions button {
  min-height: 46px;
  padding: 0 12px;
  border: 0;
  border-radius: 13px;
  font-size: 14px;
  font-weight: 850;
}

.schedule-pdf-cancel {
  color: #334155;
  background: #e2e8f0;
}

.schedule-pdf-generate {
  color: #ffffff;
  background: #2563eb;
}

.schedule-pdf-actions button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

@media (max-width: 390px) {
  .schedule-pdf-overlay {
    padding: 10px;
  }

  .schedule-pdf-dialog {
    width: calc(100vw - 20px);
    padding-right: 16px;
    padding-left: 16px;
  }

  .schedule-pdf-date-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

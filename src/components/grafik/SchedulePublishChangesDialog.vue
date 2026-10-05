<template>
  <div
    v-if="schedule"
    class="app-dialog-overlay schedule-publish-changes-overlay"
    @click.self="close"
  >
    <div class="app-dialog-card schedule-publish-changes-dialog">
      <div class="app-dialog-icon schedule-publish-changes-icon">↑</div>
      <div class="app-dialog-title">Opublikować najnowsze zmiany?</div>
      <div class="app-dialog-message">
        Obecna wersja widoczna dla pracowników zostanie zastąpiona.
      </div>
      <div v-if="errorMessage" class="schedule-publish-changes-error">
        {{ errorMessage }}
      </div>
      <div class="app-dialog-actions">
        <button
          class="app-dialog-button app-dialog-cancel"
          type="button"
          :disabled="isPublishing"
          @click="close"
        >
          Anuluj
        </button>
        <button
          class="app-dialog-button app-dialog-ok"
          type="button"
          :disabled="isPublishing"
          @click="confirm"
        >
          {{ isPublishing ? 'Publikowanie...' : 'Opublikuj zmiany' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useScheduleDraftsStore } from '../../stores/scheduleDraftsStore.js'

const props = defineProps({
  schedule: {
    type: Object,
    default: null
  }
})

const emit = defineEmits(['close', 'published'])
const scheduleDraftsStore = useScheduleDraftsStore()
const isPublishing = ref(false)
const errorMessage = ref('')

watch(() => props.schedule?.id, () => {
  errorMessage.value = ''
})

const close = () => {
  if (isPublishing.value) return
  emit('close')
}

const confirm = async () => {
  const selectedSchedule = props.schedule
  if (!selectedSchedule || isPublishing.value) return

  isPublishing.value = true
  errorMessage.value = ''

  try {
    await scheduleDraftsStore.publishScheduleChanges({
      scheduleId: selectedSchedule.id,
      expectedSchedule: {
        id: selectedSchedule.id,
        dateFrom: selectedSchedule.dateFrom,
        dateTo: selectedSchedule.dateTo,
        publicationStatus: selectedSchedule.publicationStatus,
        publishedUntil: selectedSchedule.publishedUntil ?? null,
        publishedRevision: Number(selectedSchedule.publishedRevision) || 0,
        notificationPublicationSequence:
          Number(selectedSchedule.notificationPublicationSequence) || 0
      }
    })
    emit('published')
  } catch (error) {
    console.error('Błąd publikowania zmian grafiku:', error)
    errorMessage.value =
      'Nie udało się opublikować zmian. Poprzednia wersja pozostaje dostępna dla pracowników.'
  } finally {
    isPublishing.value = false
  }
}
</script>

<style scoped>
.schedule-publish-changes-overlay {
  z-index: 4200;
}

.schedule-publish-changes-dialog {
  width: min(92vw, 430px);
}

.schedule-publish-changes-icon {
  color: #ffffff;
  background: #0f766e;
}

.schedule-publish-changes-error {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 11px;
  color: #b91c1c;
  background: #fee2e2;
  font-size: 12px;
  font-weight: 750;
}
</style>

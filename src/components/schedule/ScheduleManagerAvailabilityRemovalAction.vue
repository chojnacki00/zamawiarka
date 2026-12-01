<template>
  <div class="schedule-manager-removal-action">
    <button
      type="button"
      class="schedule-manager-removal-button"
      :disabled="entriesCount === 0 || pending"
      @click="openConfirmation"
    >
      Usuń dyspozycje managera ({{ entriesCount }})
    </button>

    <p v-if="entriesCount === 0">
      W zaznaczonych dniach nie ma dyspozycji managera do usunięcia.
    </p>

    <Teleport to="body">
      <AppConfirmationDialog
        class="schedule-manager-removal-confirmation"
        :open="isConfirmationOpen"
        title="Usunąć dyspozycje managera?"
        :message="confirmationMessage"
        confirm-label="Usuń dyspozycje managera"
        pending-label="Usuwanie..."
        cancel-label="Anuluj"
        :pending="pending"
        :danger="true"
        :error="error"
        @cancel="cancelConfirmation"
        @confirm="$emit('confirm')"
      />
    </Teleport>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import AppConfirmationDialog from '../common/AppConfirmationDialog.vue'

const props = defineProps({
  employeeName: { type: String, required: true },
  entriesCount: { type: Number, default: 0 },
  pending: { type: Boolean, default: false },
  error: { type: String, default: '' }
})

const emit = defineEmits(['open', 'cancel', 'confirm'])
const isConfirmationOpen = ref(false)

const formatEntriesCount = count => {
  if (count === 1) return '1 wpis'
  if (
    count % 10 >= 2 &&
    count % 10 <= 4 &&
    (count % 100 < 12 || count % 100 > 14)
  ) {
    return `${count} wpisy`
  }
  return `${count} wpisów`
}

const confirmationMessage = computed(() => (
  `Pracownik: ${props.employeeName}. ` +
  `Usunięte zostaną ${formatEntriesCount(props.entriesCount)} managera ` +
  'z zaznaczonych dni. Własne dyspozycje pracownika pozostaną zachowane.'
))

const openConfirmation = () => {
  if (props.entriesCount === 0 || props.pending) return
  isConfirmationOpen.value = true
  emit('open')
}

const cancelConfirmation = () => {
  if (props.pending) return
  isConfirmationOpen.value = false
  emit('cancel')
}

watch(() => props.entriesCount, count => {
  if (count === 0) {
    isConfirmationOpen.value = false
  }
})
</script>

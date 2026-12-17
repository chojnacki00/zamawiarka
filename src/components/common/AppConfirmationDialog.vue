<template>
  <div
    v-if="open"
    class="confirmation-overlay"
    role="presentation"
    @click.self="cancel"
  >
    <section
      ref="dialogRef"
      class="confirmation-card"
      role="alertdialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      :aria-describedby="messageId"
      tabindex="-1"
      @keydown.esc.prevent="cancel"
    >
      <button
        class="confirmation-close"
        type="button"
        :disabled="pending"
        aria-label="Zamknij"
        @click="cancel"
      >×</button>
      <h2 :id="titleId">{{ title }}</h2>
      <p :id="messageId">{{ message }}</p>
      <div v-if="$slots.default" class="confirmation-content">
        <slot />
      </div>
      <p v-if="error" class="confirmation-error" role="alert">{{ error }}</p>
      <div class="confirmation-actions">
        <button
          class="confirmation-cancel"
          type="button"
          :disabled="pending"
          @click="cancel"
        >{{ cancelLabel }}</button>
        <button
          class="confirmation-submit"
          :class="{ danger }"
          type="button"
          :disabled="pending"
          @click="$emit('confirm')"
        >{{ pending ? pendingLabel : confirmLabel }}</button>
      </div>
    </section>
  </div>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  message: { type: String, required: true },
  confirmLabel: { type: String, default: 'Potwierdź' },
  pendingLabel: { type: String, default: 'Zapisywanie…' },
  cancelLabel: { type: String, default: 'Anuluj' },
  pending: { type: Boolean, default: false },
  danger: { type: Boolean, default: false },
  error: { type: String, default: '' }
})

const emit = defineEmits(['cancel', 'confirm'])
const dialogRef = ref(null)
const titleId = `confirmation-title-${Math.random().toString(36).slice(2)}`
const messageId = `confirmation-message-${Math.random().toString(36).slice(2)}`

const cancel = () => {
  if (!props.pending) emit('cancel')
}

watch(() => props.open, async open => {
  if (!open) return
  await nextTick()
  dialogRef.value?.focus()
})
</script>

<style scoped>
.confirmation-overlay { position: fixed; inset: 0; z-index: 6000; display: grid; place-items: center; box-sizing: border-box; padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom)); background: rgba(15, 23, 42, .48); }
.confirmation-card { position: relative; display: grid; width: min(430px, 100%); max-height: calc(100dvh - 32px); box-sizing: border-box; gap: 14px; overflow-y: auto; padding: 24px 20px 20px; border-radius: 20px; outline: none; background: #fff; box-shadow: 0 22px 55px rgba(15, 23, 42, .24); }
.confirmation-card h2 { margin: 0; padding-right: 46px; color: #111827; font-size: 21px; line-height: 1.2; }
.confirmation-card p { margin: 0; color: #475569; line-height: 1.5; }
.confirmation-content { min-width: 0; }
.confirmation-close { position: absolute; top: 10px; right: 10px; display: grid; width: 42px; height: 42px; place-items: center; border: 0; border-radius: 50%; color: #fff; background: #ef4444; font-size: 27px; line-height: 1; }
.confirmation-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 4px; }
.confirmation-actions button { min-height: 48px; box-sizing: border-box; padding: 11px 14px; border-radius: 13px; font: inherit; font-weight: 800; }
.confirmation-cancel { border: 1px solid #bfdbfe; color: #1d4ed8; background: #eff6ff; }
.confirmation-submit { border: 0; color: #fff; background: #007aff; }
.confirmation-submit.danger { background: #dc2626; }
.confirmation-error { padding: 10px 12px; border: 1px solid #fecaca; border-radius: 12px; color: #991b1b !important; background: #fef2f2; font-weight: 700; }
button:disabled { opacity: .52; }
@media (max-width: 380px), (max-height: 520px) { .confirmation-actions { grid-template-columns: 1fr; }.confirmation-submit { order: -1; } }
</style>

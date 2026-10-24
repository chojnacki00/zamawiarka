<template>
  <Teleport to="body">
    <div class="backup-result-overlay">
      <section
        class="backup-result-dialog"
        :class="`backup-result-${result.type}`"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="backup-result-title"
        aria-describedby="backup-result-message"
      >
        <header>
          <h2 id="backup-result-title">{{ result.title }}</h2>
          <button
            class="backup-result-close"
            type="button"
            aria-label="Zamknij wynik przywracania"
            @click="$emit('close')"
          >×</button>
        </header>
        <div class="backup-result-content">
          <p id="backup-result-message">{{ result.message }}</p>
          <div class="backup-result-actions">
            <button
              v-if="result.actionLabel"
              class="backup-result-primary"
              type="button"
              @click="$emit('action')"
            >
              {{ result.actionLabel }}
            </button>
            <button type="button" @click="$emit('close')">Zamknij</button>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
defineProps({
  result: { type: Object, required: true }
})

defineEmits(['close', 'action'])
</script>

<style scoped>
.backup-result-overlay {
  position: fixed; z-index: 6150; inset: 0; display: flex;
  box-sizing: border-box; align-items: center; justify-content: center;
  padding: max(14px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right))
    max(14px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
  background: rgba(15, 23, 42, .42);
}
.backup-result-dialog {
  width: min(450px, 100%); max-height: calc(100dvh - 28px); box-sizing: border-box;
  overflow: hidden; border: 1px solid #cbd5e1; border-radius: 22px;
  background: #fff; box-shadow: 0 24px 70px rgba(15, 23, 42, .28);
}
.backup-result-dialog header {
  display: flex; align-items: center; gap: 12px; padding: 16px 16px 10px;
}
.backup-result-dialog h2 {
  flex: 1; margin: 0; color: #111827; font-size: 20px; line-height: 1.3;
}
.backup-result-close {
  display: grid; width: 42px; height: 42px; flex: 0 0 auto; place-items: center;
  padding: 0; border: 0; border-radius: 50%; color: #fff; background: #ef4444;
  font-size: 25px; line-height: 1; cursor: pointer;
}
.backup-result-content {
  max-height: calc(100dvh - 100px); overflow-y: auto; padding: 0 16px 16px;
  overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
}
.backup-result-content p {
  margin: 0; padding: 12px; border-radius: 13px; color: #334155;
  background: #f8fafc; font-size: 14px; line-height: 1.55;
}
.backup-result-success .backup-result-content p { color: #166534; background: #dcfce7; }
.backup-result-error .backup-result-content p { color: #991b1b; background: #fee2e2; }
.backup-result-warning .backup-result-content p { color: #92400e; background: #fef3c7; }
.backup-result-actions {
  display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; margin-top: 16px;
}
.backup-result-actions button {
  min-height: 46px; padding: 10px 14px; border: 1px solid #cbd5e1;
  border-radius: 12px; color: #334155; background: #fff;
  font: inherit; font-weight: 800; cursor: pointer;
}
.backup-result-actions .backup-result-primary {
  border-color: #2563eb; color: #fff; background: #2563eb;
}
.backup-result-close:focus-visible, .backup-result-actions button:focus-visible {
  outline: 3px solid rgba(37, 99, 235, .3); outline-offset: 2px;
}
@media (max-width: 420px) {
  .backup-result-actions { display: grid; grid-template-columns: 1fr; }
  .backup-result-actions button { width: 100%; }
}
</style>

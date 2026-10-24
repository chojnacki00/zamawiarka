<template>
  <Teleport to="body">
    <div class="backup-progress-overlay" role="status" aria-live="polite" aria-busy="true">
      <div class="backup-progress-card">
        <span class="backup-progress-spinner" aria-hidden="true"></span>
        <strong>{{ message }}</strong>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
defineProps({
  message: { type: String, required: true }
})
</script>

<style scoped>
.backup-progress-overlay {
  position: fixed; z-index: 6100; inset: 0; display: grid; place-items: center;
  box-sizing: border-box;
  padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right))
    max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  background: rgba(15, 23, 42, .42); backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
}
.backup-progress-card {
  display: grid; width: min(340px, 100%); justify-items: center; gap: 14px;
  box-sizing: border-box; padding: 24px 20px; border: 1px solid #cbd5e1;
  border-radius: 20px; color: #0f172a; background: rgba(255, 255, 255, .97);
  box-shadow: 0 22px 60px rgba(15, 23, 42, .25); text-align: center;
}
.backup-progress-card strong { font-size: 16px; line-height: 1.4; }
.backup-progress-spinner {
  width: 42px; height: 42px; box-sizing: border-box; border: 4px solid #bfdbfe;
  border-top-color: #2563eb; border-radius: 50%; animation: backup-spin .8s linear infinite;
}
@keyframes backup-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .backup-progress-spinner { animation-duration: 1.6s; }
}
</style>

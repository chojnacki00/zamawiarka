<template>
  <Teleport to="body">
    <div
      class="owner-reauth-overlay"
      @click.self="cancel"
      @keydown.esc="cancel"
    >
      <section
        class="owner-reauth-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="owner-reauth-title"
        aria-describedby="owner-reauth-description"
      >
        <header>
          <h2 id="owner-reauth-title">Potwierdź tożsamość</h2>
          <button
            class="owner-reauth-close"
            type="button"
            aria-label="Zamknij potwierdzenie tożsamości"
            :disabled="busy"
            @click="cancel"
          >×</button>
        </header>

        <div class="owner-reauth-content">
          <p id="owner-reauth-description">{{ description }}</p>
          <form @submit.prevent="confirm">
            <label>
              <span>Hasło</span>
              <span class="owner-reauth-password-field">
                <input
                  ref="passwordInput"
                  v-model="password"
                  :type="passwordVisible ? 'text' : 'password'"
                  autocomplete="current-password"
                  :disabled="busy"
                >
                <button
                  class="owner-reauth-password-toggle"
                  type="button"
                  :aria-label="passwordVisible ? 'Ukryj hasło' : 'Pokaż hasło'"
                  :aria-pressed="passwordVisible"
                  :disabled="busy"
                  @click="passwordVisible = !passwordVisible"
                >
                  <svg v-if="passwordVisible" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 3l18 18M10.6 10.7a2 2 0 0 0 2.7 2.7M9.9 4.3A10.8 10.8 0 0 1 12 4c5.5 0 9 5.5 9 5.5a15.2 15.2 0 0 1-2.4 3.1M6.6 6.6C4.3 8 3 9.5 3 9.5S6.5 15 12 15c.8 0 1.6-.1 2.3-.3" />
                  </svg>
                  <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 12s3.5-5.5 9-5.5 9 5.5 9 5.5-3.5 5.5-9 5.5S3 12 3 12Z" />
                    <circle cx="12" cy="12" r="2.5" />
                  </svg>
                </button>
              </span>
            </label>
            <p v-if="error" class="owner-reauth-error" role="alert">
              {{ error }}
            </p>
            <div class="owner-reauth-actions">
              <button type="button" :disabled="busy" @click="cancel">
                Anuluj
              </button>
              <button
                class="owner-reauth-confirm"
                type="submit"
                :disabled="busy || !password"
              >
                {{ busy ? 'Sprawdzanie…' : 'Potwierdź' }}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'

const props = defineProps({
  description: { type: String, required: true },
  error: { type: String, default: '' },
  busy: { type: Boolean, default: false }
})

const emit = defineEmits(['confirm', 'cancel'])
const password = ref('')
const passwordVisible = ref(false)
const passwordInput = ref(null)

const focusPassword = () => nextTick(() => passwordInput.value?.focus())

const cancel = () => {
  if (props.busy) return
  password.value = ''
  passwordVisible.value = false
  emit('cancel')
}

const confirm = () => {
  if (props.busy || !password.value) return
  emit('confirm', password.value)
}

watch(() => props.error, error => {
  if (!error) return
  password.value = ''
  focusPassword()
})

onMounted(focusPassword)
</script>

<style scoped>
.owner-reauth-overlay {
  position: fixed; z-index: 6200; inset: 0; display: flex;
  box-sizing: border-box; align-items: center; justify-content: center;
  padding: max(14px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right))
    max(14px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
  background: rgba(15, 23, 42, .42);
}
.owner-reauth-dialog {
  display: flex; width: min(430px, 100%); max-height: calc(100dvh - 28px);
  box-sizing: border-box; flex-direction: column; overflow: hidden;
  border: 1px solid rgba(148, 163, 184, .35); border-radius: 22px;
  background: #fff; box-shadow: 0 24px 70px rgba(15, 23, 42, .28);
}
.owner-reauth-dialog header {
  display: flex; flex: 0 0 auto; align-items: center; gap: 12px;
  padding: 16px 16px 10px; background: #fff;
}
.owner-reauth-dialog h2 {
  flex: 1; margin: 0; color: #111827; font-size: 20px; line-height: 1.25;
}
.owner-reauth-close {
  display: grid; width: 42px; height: 42px; flex: 0 0 auto; place-items: center;
  padding: 0; border: 0; border-radius: 50%; color: #fff; background: #ef4444;
  font-size: 25px; line-height: 1; cursor: pointer;
}
.owner-reauth-content {
  min-height: 0; overflow-y: auto; padding: 0 16px 16px;
  overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
}
.owner-reauth-content > p {
  margin: 0 0 14px; color: #475569; font-size: 14px; line-height: 1.5;
}
.owner-reauth-content form, .owner-reauth-content label { display: grid; gap: 7px; }
.owner-reauth-content label { color: #334155; font-size: 14px; font-weight: 800; }
.owner-reauth-password-field { position: relative; display: block; min-width: 0; }
.owner-reauth-content input {
  min-width: 0; width: 100%; min-height: 48px; box-sizing: border-box;
  padding: 10px 54px 10px 12px; border: 1px solid #94a3b8; border-radius: 12px;
  color: #111827; background: #fff; font-size: 16px;
}
.owner-reauth-password-toggle {
  position: absolute; top: 50%; right: 4px; display: grid; width: 42px; height: 42px;
  padding: 0; transform: translateY(-50%); place-items: center; border: 0;
  border-radius: 10px; color: #475569; background: transparent; cursor: pointer;
}
.owner-reauth-password-toggle svg {
  width: 23px; height: 23px; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.owner-reauth-error {
  margin: 4px 0 0; padding: 10px 12px; border-radius: 11px;
  color: #991b1b; background: #fee2e2; font-size: 13px; font-weight: 700;
}
.owner-reauth-actions {
  display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px;
}
.owner-reauth-actions button {
  min-height: 48px; padding: 10px 12px; border: 1px solid #cbd5e1;
  border-radius: 13px; color: #334155; background: #f8fafc;
  font: inherit; font-weight: 800; cursor: pointer;
}
.owner-reauth-actions .owner-reauth-confirm {
  border-color: #2563eb; color: #fff; background: #2563eb;
}
.owner-reauth-close:disabled, .owner-reauth-actions button:disabled {
  cursor: default; opacity: .55;
}
.owner-reauth-close:focus-visible, .owner-reauth-actions button:focus-visible,
.owner-reauth-password-toggle:focus-visible, .owner-reauth-content input:focus-visible {
  outline: 3px solid rgba(37, 99, 235, .3); outline-offset: 2px;
}
@media (max-height: 520px) {
  .owner-reauth-overlay { align-items: flex-start; }
  .owner-reauth-dialog { max-height: calc(100dvh - 20px); }
  .owner-reauth-dialog header { padding-top: 10px; padding-bottom: 6px; }
  .owner-reauth-content { padding-bottom: 10px; }
  .owner-reauth-content > p { margin-bottom: 8px; }
}
</style>

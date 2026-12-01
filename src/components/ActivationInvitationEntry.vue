<template>
  <section class="invitation-entry" aria-labelledby="invitation-entry-title">
    <div class="invitation-entry-copy">
      <h2 id="invitation-entry-title">Aktywuj dostęp na tym urządzeniu</h2>
      <p v-if="isStandalone">
        Aplikacja z ikonki ma osobną pamięć. Wklej tutaj otrzymany,
        niewykorzystany link zaproszenia. Jeśli konto zostało już utworzone,
        zaloguj się nim i dokończ aktywację — nie zakładaj kolejnego konta.
      </p>
      <p v-else>
        Masz zaproszenie dla tego urządzenia? Otwórz je bezpośrednio w tej
        aplikacji.
      </p>
    </div>

    <button
      v-if="!isOpen"
      class="invitation-entry-button"
      type="button"
      :disabled="disabled"
      @click="open"
    >
      Użyj linku zaproszenia
    </button>

    <div v-else class="invitation-entry-form">
      <label for="device-invitation-link">Link zaproszenia</label>
      <input
        id="device-invitation-link"
        ref="linkInput"
        v-model="link"
        type="url"
        inputmode="url"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        placeholder="https://…/aktywacja?t=…"
        :disabled="disabled"
        @keydown.enter.prevent="openInvitation"
      >
      <p v-if="errorMessage" class="invitation-entry-error" role="alert">
        {{ errorMessage }}
      </p>
      <div class="invitation-entry-actions">
        <button
          class="invitation-entry-button muted"
          type="button"
          :disabled="disabled"
          @click="close"
        >
          Anuluj
        </button>
        <button
          class="invitation-entry-button"
          type="button"
          :disabled="disabled || !link.trim()"
          @click="openInvitation"
        >
          Otwórz zaproszenie
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { nextTick, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  isStandaloneWebApp,
  parseActivationInvitationLink
} from '../utils/installedAppActivation.js'

defineProps({
  disabled: {
    type: Boolean,
    default: false
  }
})

const router = useRouter()
const isStandalone = isStandaloneWebApp()
const isOpen = ref(false)
const link = ref('')
const errorMessage = ref('')
const linkInput = ref(null)

const open = async () => {
  errorMessage.value = ''
  isOpen.value = true
  await nextTick()
  linkInput.value?.focus()
}

const close = () => {
  errorMessage.value = ''
  link.value = ''
  isOpen.value = false
}

const openInvitation = async () => {
  errorMessage.value = ''
  try {
    const route = parseActivationInvitationLink({ value: link.value })
    await router.push(route)
  } catch (error) {
    errorMessage.value = error?.message || 'Nie udało się otworzyć zaproszenia.'
  }
}
</script>

<style scoped>
.invitation-entry {
  display: grid;
  gap: 14px;
  padding: 18px;
  border: 1px solid #bfdbfe;
  border-radius: 18px;
  background: linear-gradient(145deg, #f8fbff 0%, #eff6ff 100%);
  box-shadow: 0 10px 28px rgba(37, 99, 235, .08);
}
.invitation-entry-copy { display: grid; gap: 7px; }
.invitation-entry h2 {
  margin: 0;
  color: #172554;
  font-size: 17px;
  font-weight: 850;
  line-height: 1.25;
}
.invitation-entry p { margin: 0; color: #475569; font-size: 14px; line-height: 1.55; }
.invitation-entry-form { display: grid; gap: 9px; }
.invitation-entry-form label { color: #475569; font-size: 12px; font-weight: 800; }
.invitation-entry-form input {
  width: 100%;
  min-height: 48px;
  box-sizing: border-box;
  padding: 11px 12px;
  border: 1px solid #bfdbfe;
  border-radius: 12px;
  color: #111827;
  background: #fff;
  font-size: 16px;
}
.invitation-entry-form input:focus { outline: none; border-color: #60a5fa; box-shadow: 0 0 0 3px #dbeafe; }
.invitation-entry-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.invitation-entry-button {
  width: 100%;
  min-height: 48px;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid #2563eb;
  border-radius: 12px;
  color: #fff;
  background: #2563eb;
  font-size: 14px;
  font-weight: 800;
}
.invitation-entry-button.muted { color: #475569; border-color: #cbd5e1; background: #fff; }
.invitation-entry-button:disabled { opacity: .48; }
.invitation-entry-error { color: #b91c1c !important; }
@media (max-width: 360px) {
  .invitation-entry { padding: 15px; }
  .invitation-entry-actions { grid-template-columns: 1fr; }
}
</style>

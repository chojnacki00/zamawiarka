<template>
  <section
    v-if="showGuide"
    class="activation-install-guide"
    aria-labelledby="activation-install-title"
  >
    <div class="activation-install-copy">
      <h2 id="activation-install-title">
        Chcesz korzystać z aplikacji z ikonki na telefonie?
      </h2>
      <p class="activation-install-optional">
        Instalacja jest opcjonalna. Możesz też dokończyć aktywację w tej
        przeglądarce.
      </p>
    </div>

    <ol class="activation-install-steps">
      <li>
        <strong>Skopiuj link zaproszenia</strong>
        <span>Zachowaj ten sam niewykorzystany link na czas instalacji.</span>
        <button
          class="activation-copy-link-button"
          type="button"
          :disabled="copyPending || !invitationLink"
          @click="copyInvitationLink"
        >
          {{ copyPending ? 'Kopiowanie…' : 'Skopiuj link zaproszenia' }}
        </button>
        <p
          v-if="copyMessage"
          class="activation-copy-message"
          :class="{ error: copyFailed }"
          :role="copyFailed ? 'alert' : 'status'"
          aria-live="polite"
        >
          {{ copyMessage }}
        </p>
      </li>
      <li>
        <strong>Dodaj do ekranu głównego</strong>
        <button
          class="activation-install-details-button"
          type="button"
          :aria-expanded="instructionsOpen ? 'true' : 'false'"
          aria-controls="activation-install-instructions"
          @click="instructionsOpen = !instructionsOpen"
        >
          <span>Jak dodać do ekranu głównego?</span>
          <span aria-hidden="true">{{ instructionsOpen ? '−' : '+' }}</span>
        </button>
        <div
          v-if="instructionsOpen"
          id="activation-install-instructions"
          class="activation-install-instructions"
        >
          <section>
            <h3>iPhone — Safari</h3>
            <ol>
              <li>Wybierz ikonę udostępniania.</li>
              <li>Wybierz „Do ekranu głównego”, a następnie „Dodaj”.</li>
            </ol>
          </section>
          <section>
            <h3>Android — Chrome</h3>
            <ol>
              <li>Wybierz menu z trzema kropkami.</li>
              <li>Wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.</li>
            </ol>
          </section>
        </div>
      </li>
      <li>
        <strong>Uruchom ikonkę</strong>
        <span>Otwórz GastroManager z nowej ikonki na ekranie głównym.</span>
      </li>
      <li>
        <strong>Użyj linku zaproszenia i wklej ten sam link</strong>
        <span>
          Wybierz „Użyj linku zaproszenia” i wklej skopiowany wcześniej adres.
          Safari nie przekazuje go automatycznie do aplikacji z ikonki.
        </span>
      </li>
      <li>
        <strong>Dokończ aktywację</strong>
        <span>
          Jeśli masz już konto, przejdziesz do logowania hasłem. Jeśli nie masz
          konta, wybierz utworzenie konta i dokończ rejestrację.
        </span>
      </li>
    </ol>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import {
  copyEmployeeActivationInvitationLink,
  shouldShowEmployeeActivationInstallGuide
} from '../utils/employeeActivationInstallation.js'

const props = defineProps({
  invitationLink: {
    type: String,
    default: ''
  }
})

const showGuide = shouldShowEmployeeActivationInstallGuide()
const instructionsOpen = ref(false)
const copyPending = ref(false)
const copyMessage = ref('')
const copyFailed = ref(false)

const copyInvitationLink = async () => {
  if (copyPending.value) return
  copyPending.value = true
  copyMessage.value = ''
  copyFailed.value = false
  try {
    await copyEmployeeActivationInvitationLink({
      value: props.invitationLink
    })
    copyMessage.value = 'Link skopiowany.'
  } catch (error) {
    copyFailed.value = true
    copyMessage.value = error?.message || 'Nie udało się skopiować linku.'
  } finally {
    copyPending.value = false
  }
}
</script>

<style scoped>
.activation-install-guide {
  display: grid;
  gap: 12px;
  padding: 16px;
  border: 1px solid #bfdbfe;
  border-radius: 16px;
  background: linear-gradient(145deg, #f8fbff 0%, #eff6ff 100%);
}
.activation-install-copy { display: grid; gap: 8px; }
.activation-install-copy h2 {
  margin: 0;
  color: #172554;
  font-size: 17px;
  line-height: 1.3;
}
.activation-install-copy p {
  margin: 0;
  color: #334155;
  font-size: 14px;
  line-height: 1.5;
}
.activation-install-copy .activation-install-optional {
  color: #475569;
  font-size: 13px;
}
.activation-install-steps {
  display: grid;
  gap: 12px;
  margin: 0;
  padding-left: 24px;
  color: #334155;
}
.activation-install-steps > li {
  display: grid;
  gap: 7px;
  padding-left: 3px;
  font-size: 14px;
  line-height: 1.45;
}
.activation-install-steps > li::marker {
  color: #1d4ed8;
  font-weight: 850;
}
.activation-install-steps strong {
  color: #172554;
  font-size: 15px;
}
.activation-install-details-button,
.activation-copy-link-button {
  width: 100%;
  min-height: 48px;
  box-sizing: border-box;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 800;
}
.activation-install-details-button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 13px;
  border: 1px solid #bfdbfe;
  color: #1e3a8a;
  background: #fff;
  text-align: left;
}
.activation-copy-link-button {
  padding: 10px 12px;
  border: 1px solid #2563eb;
  color: #fff;
  background: #2563eb;
}
.activation-copy-link-button:disabled { opacity: .48; }
.activation-install-instructions {
  display: grid;
  gap: 12px;
  padding: 13px;
  border-radius: 12px;
  color: #334155;
  background: #fff;
}
.activation-install-instructions section { display: grid; gap: 6px; }
.activation-install-instructions h3 {
  margin: 0;
  color: #172554;
  font-size: 14px;
}
.activation-install-instructions ol {
  display: grid;
  gap: 5px;
  margin: 0;
  padding-left: 20px;
  font-size: 13px;
  line-height: 1.45;
}
.activation-copy-message {
  margin: 0;
  color: #166534;
  font-size: 13px;
  font-weight: 750;
  text-align: center;
}
.activation-copy-message.error { color: #b91c1c; }

@media (max-width: 360px) {
  .activation-install-guide { padding: 14px; }
}
</style>

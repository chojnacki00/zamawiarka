<template>
  <main class="screen-with-topbar terminals-screen">
    <div class="zamawiarka-menu-topbar terminals-topbar">
      <button class="zamawiarka-menu-back" type="button" aria-label="Wróć" @click="router.push('/czas-pracy/ustawienia')">←</button>
      <h1 class="zamawiarka-menu-title">TERMINALE QR</h1>
    </div>

    <div class="terminals-content">
      <p class="lead">Terminal wyświetla wyłącznie odnawiany kod QR. Nie otrzymuje dostępu do danych zespołu.</p>
      <section class="terminal-page-link" aria-label="Adres strony terminala">
        <span>Strona terminala:</span>
        <a :href="terminalPageUrl" target="_blank" rel="noopener noreferrer">{{ terminalPageUrl }}</a>
        <div class="terminal-page-actions">
          <button type="button" @click="copySetupValue(terminalPageUrl, 'Link skopiowany')">Kopiuj link</button>
          <a class="open-terminal-link" :href="terminalPageUrl" target="_blank" rel="noopener noreferrer">Otwórz w nowej karcie</a>
        </div>
      </section>

      <button class="primary add" type="button" :disabled="busy" @click="openCreate()">+ Dodaj terminal</button>
      <p v-if="errorMessage" class="error" role="alert">{{ errorMessage }}</p>
      <p v-if="loading" class="empty" role="status">Pobieramy terminale…</p>

      <template v-else>
        <section v-if="pendingActivations.length" class="pending-list" aria-label="Oczekujące terminale">
          <article
            v-for="pending in pendingActivations"
            :key="pending.id"
            class="pending-card"
            :class="{ ready: pending.status === 'awaiting_approval' }"
          >
            <div class="pending-card-heading">
              <div>
                <span class="pending-eyebrow">Aktywacja terminala</span>
                <h2>{{ pending.name }}</h2>
              </div>
              <span class="pending-expiry">Ważna do {{ formatDate(pending.expiresAtMillis) }}</span>
            </div>
            <button
              class="trash-button"
              type="button"
              :aria-label="`Usuń terminal ${pending.name}`"
              :disabled="busy"
              @click="confirmDelete({ id: pending.terminalId, name: pending.name })"
            ><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5" /></svg></button>
            <template v-if="pending.status === 'awaiting_approval'">
              <strong class="approval-title">Urządzenie czeka na Twoje zatwierdzenie</strong>
              <button
                class="primary approval-button"
                type="button"
                :disabled="busy"
                @click="approvePendingActivation(pending)"
              >
                <span v-if="isOperation(`approve:${pending.id}`)" class="button-spinner" aria-hidden="true" />
                {{ isOperation(`approve:${pending.id}`) ? 'Zatwierdzanie…' : 'Zatwierdź terminal' }}
              </button>
            </template>
            <p v-else class="pending-message">Oczekujemy na wpisanie kodu na urządzeniu terminala.</p>
          </article>
        </section>

        <section class="terminal-list">
          <article v-for="terminal in terminals" :key="terminal.id" class="terminal-card">
            <div class="card-head">
              <h2>{{ terminal.name }}</h2>
              <span class="status" :class="terminal.status">{{ terminal.status === 'active' ? 'Aktywny' : 'Zablokowany' }}</span>
            </div>
            <dl>
              <div><dt>Aktywacja</dt><dd>{{ formatDate(terminal.activatedAtMillis) }}</dd></div>
              <div><dt>Ostatni kontakt</dt><dd>{{ formatDate(terminal.lastSeenAtMillis) }}</dd></div>
            </dl>
            <div class="actions">
              <button type="button" :disabled="busy" @click="openRename(terminal)">Zmień nazwę</button>
              <button v-if="terminal.status === 'active'" class="danger" type="button" :disabled="busy" @click="confirmRevoke(terminal)">Zablokuj</button>
              <button v-else type="button" :disabled="busy" @click="openCreate(terminal)">Aktywuj ponownie</button>
              <button class="trash-button" type="button" :aria-label="`Usuń terminal ${terminal.name}`" :disabled="busy" @click="confirmDelete(terminal)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5" /></svg></button>
            </div>
          </article>
          <p v-if="!terminals.length" class="empty">Nie dodano jeszcze terminali.</p>
        </section>
      </template>
    </div>

    <div v-if="dialog" class="modal-overlay" @click.self="closeDialog">
      <section class="modal-card" role="dialog" aria-modal="true">
        <button class="close" type="button" aria-label="Zamknij" :disabled="busy" @click="closeDialog">×</button>
        <template v-if="dialog === 'create'">
          <h2>{{ targetTerminal ? 'Ponowna aktywacja terminala' : 'Dodaj terminal' }}</h2>
          <template v-if="!activation">
            <label>Nazwa terminala<input v-model.trim="terminalName" maxlength="80" autocomplete="off"></label>
            <button class="primary wide" type="button" :disabled="busy || terminalName.length < 2" @click="createActivation">
              <span v-if="isOperation('create')" class="button-spinner" aria-hidden="true" />
              {{ isOperation('create') ? 'Generowanie…' : 'Utwórz kod' }}
            </button>
          </template>
          <template v-else>
            <p>Na terminalu otwórz poniższy adres i wpisz kod:</p>
            <div class="setup-value">
              <span>Adres strony terminala</span>
              <a :href="terminalPageUrl" target="_blank" rel="noopener noreferrer">{{ terminalPageUrl }}</a>
              <div class="setup-actions">
                <button type="button" :disabled="busy" @click="copySetupValue(terminalPageUrl, 'Link skopiowany')">Kopiuj link</button>
                <a :href="terminalPageUrl" target="_blank" rel="noopener noreferrer">Otwórz stronę terminala</a>
              </div>
            </div>
            <span class="setup-label">Kod aktywacyjny</span>
            <output class="activation-code">{{ activation.activationCode }}</output>
            <button class="copy-code" type="button" :disabled="busy" @click="copySetupValue(activation.activationCode, 'Kod skopiowany')">Kopiuj kod</button>
            <p class="hint">Kod jest jednorazowy i ważny do {{ formatDate(activation.expiresAtMillis) }}.</p>
            <p v-if="activationStatus === 'created'">Oczekujemy na wpisanie kodu na terminalu.</p>
            <div v-else-if="activationStatus === 'awaiting_approval'" class="approval">
              <strong class="approval-title">Urządzenie czeka na Twoje zatwierdzenie</strong>
              <button class="primary approval-button" type="button" :disabled="busy" @click="approveActivation">
                <span v-if="isOperation(`approve:${activation.activationId}`)" class="button-spinner" aria-hidden="true" />
                {{ isOperation(`approve:${activation.activationId}`) ? 'Zatwierdzanie…' : 'Zatwierdź terminal' }}
              </button>
            </div>
            <p v-else-if="activationStatus === 'expired'" class="error" role="alert">Kod aktywacyjny wygasł. Wygeneruj nowy kod.</p>
          </template>
        </template>

        <template v-else-if="dialog === 'rename'">
          <h2>Zmień nazwę terminala</h2>
          <label>Nazwa terminala<input v-model.trim="terminalName" maxlength="80"></label>
          <button class="primary wide" type="button" :disabled="busy || terminalName.length < 2" @click="renameTerminal">
            <span v-if="isOperation(`rename:${targetTerminal?.id}`)" class="button-spinner" aria-hidden="true" />
            {{ isOperation(`rename:${targetTerminal?.id}`) ? 'Zapisywanie…' : 'Zapisz' }}
          </button>
        </template>

        <template v-else-if="dialog === 'revoke'">
          <h2>Zablokować terminal?</h2>
          <p>Terminal <strong>{{ targetTerminal?.name }}</strong> natychmiast straci dostęp. Wyświetlone przez niego kody przestaną działać.</p>
          <div class="confirm-actions">
            <button type="button" :disabled="busy" @click="closeDialog">Anuluj</button>
            <button class="danger solid" type="button" :disabled="busy" @click="revokeTerminal">
              <span v-if="isOperation(`revoke:${targetTerminal?.id}`)" class="button-spinner light" aria-hidden="true" />
              {{ isOperation(`revoke:${targetTerminal?.id}`) ? 'Blokowanie…' : 'Zablokuj' }}
            </button>
          </div>
        </template>
        <template v-else-if="dialog === 'delete'">
          <h2>Usunąć terminal „{{ targetTerminal?.name }}”?</h2>
          <p>Terminal utraci dostęp i zniknie z listy. Aby użyć go ponownie, trzeba będzie dodać go jako nowy terminal.</p>
          <div class="confirm-actions">
            <button type="button" :disabled="busy" @click="closeDialog">Wróć</button>
            <button class="danger solid" type="button" :disabled="busy" @click="deleteTerminal">
              <span v-if="isOperation(`delete:${targetTerminal?.id}`)" class="button-spinner light" aria-hidden="true" />
              {{ isOperation(`delete:${targetTerminal?.id}`) ? 'Usuwanie…' : 'Usuń terminal' }}
            </button>
          </div>
        </template>
        <p v-if="dialogError" class="error" role="alert">{{ dialogError }}</p>
      </section>
    </div>

    <div v-if="copySuccessMessage" class="app-dialog-overlay copy-success-overlay" role="status" aria-live="polite">
      <div class="app-dialog-card copy-success-card">
        <div class="app-dialog-icon copy-success-icon">✓</div>
        <div class="app-dialog-title">{{ copySuccessMessage }}</div>
      </div>
    </div>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { approveWorkTimeQrTerminalActivation, createWorkTimeQrTerminalActivation, deleteWorkTimeQrTerminal, listWorkTimeQrTerminals, renameWorkTimeQrTerminal, revokeWorkTimeQrTerminal } from '../services/workTimeTerminals.js'
import { copyWorkTimeTerminalValue, resolveWorkTimeTerminalPageUrl } from '../utils/workTimeTerminalPresentation.js'
import { createExclusiveTerminalOperationRunner } from '../utils/workTimeTerminalOperation.js'

const router = useRouter()
const authorizationStore = useAuthorizationStore()
const terminals = ref([])
const pendingActivations = ref([])
const loading = ref(true)
const activeOperation = ref('')
const errorMessage = ref('')
const dialogError = ref('')
const dialog = ref('')
const targetTerminal = ref(null)
const terminalName = ref('')
const activation = ref(null)
const activationStatus = ref('')
const copySuccessMessage = ref('')
const terminalPageUrl = resolveWorkTimeTerminalPageUrl()
const busy = computed(() => Boolean(activeOperation.value))
const operationRunner = createExclusiveTerminalOperationRunner({
  onChange: value => { activeOperation.value = value }
})
let pollTimer = null
let pollInFlight = false
let copyTimer = null
let loadGeneration = 0
let mounted = false

const restaurantId = () => authorizationStore.restaurantId
const accessStillCurrent = (generation, requestedRestaurantId) => (
  generation === loadGeneration && canManageTerminals.value &&
  requestedRestaurantId === restaurantId()
)
const canManageTerminals = computed(() => (
  authorizationStore.isOwner ||
  authorizationStore.hasPermission('can_manage_work_time_qr_terminals')
))
const isOperation = key => activeOperation.value === key
const formatDate = value => value ? new Intl.DateTimeFormat('pl-PL', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Brak kontaktu'

const stopPolling = () => {
  if (pollTimer) window.clearInterval(pollTimer)
  pollTimer = null
}
const startPolling = () => {
  if (pollTimer) return
  pollTimer = window.setInterval(async () => {
    if (pollInFlight) return
    pollInFlight = true
    try { await load({ silent: true }) } finally { pollInFlight = false }
  }, 2000)
}
const syncPolling = () => {
  if (activation.value || pendingActivations.value.length) startPolling()
  else stopPolling()
}
const load = async ({ silent = false } = {}) => {
  if (!canManageTerminals.value || !restaurantId()) return
  const generation = loadGeneration
  const requestedRestaurantId = restaurantId()
  if (!silent) loading.value = true
  try {
    const result = await listWorkTimeQrTerminals(requestedRestaurantId)
    if (
      generation !== loadGeneration || !canManageTerminals.value ||
      requestedRestaurantId !== restaurantId()
    ) return
    terminals.value = result.terminals || []
    pendingActivations.value = result.pendingActivations || []
    if (activation.value) {
      const current = pendingActivations.value.find(item => item.id === activation.value.activationId)
      if (current) activationStatus.value = current.status
      else if (Date.now() >= Number(activation.value.expiresAtMillis || 0)) activationStatus.value = 'expired'
    }
    errorMessage.value = ''
  } catch (error) {
    if (generation !== loadGeneration) return
    errorMessage.value = error?.message || 'Nie udało się pobrać terminali.'
  } finally {
    if (generation !== loadGeneration) return
    if (!silent) loading.value = false
    syncPolling()
  }
}

const openCreate = (terminal = null) => {
  targetTerminal.value = terminal
  terminalName.value = terminal?.name || ''
  activation.value = null
  activationStatus.value = ''
  dialogError.value = ''
  dialog.value = 'create'
}
const openRename = terminal => {
  targetTerminal.value = terminal
  terminalName.value = terminal.name
  dialogError.value = ''
  dialog.value = 'rename'
}
const confirmRevoke = terminal => {
  targetTerminal.value = terminal
  dialogError.value = ''
  dialog.value = 'revoke'
}
const confirmDelete = terminal => {
  targetTerminal.value = terminal
  dialogError.value = ''
  dialog.value = 'delete'
}

const clearCopySuccess = () => {
  if (copyTimer) window.clearTimeout(copyTimer)
  copyTimer = null
  copySuccessMessage.value = ''
}
const showCopySuccess = message => {
  clearCopySuccess()
  copySuccessMessage.value = message
  copyTimer = window.setTimeout(() => {
    copySuccessMessage.value = ''
    copyTimer = null
  }, 2000)
}
const copySetupValue = async (value, message) => {
  if (dialog.value) dialogError.value = ''
  else errorMessage.value = ''
  try {
    await copyWorkTimeTerminalValue({ value })
    showCopySuccess(message)
  } catch (error) {
    const messageText = error?.message || 'Nie udało się skopiować.'
    if (dialog.value) dialogError.value = messageText
    else errorMessage.value = messageText
  }
}

const closeDialog = () => {
  if (busy.value) return
  dialog.value = ''
  activation.value = null
  targetTerminal.value = null
  dialogError.value = ''
  syncPolling()
}
const runOperation = async (key, action) => {
  const result = await operationRunner.run(key, action)
  return result.started
}

const createActivation = async () => {
  dialogError.value = ''
  const generation = loadGeneration
  const requestedRestaurantId = restaurantId()
  try {
    await runOperation('create', async () => {
      const result = await createWorkTimeQrTerminalActivation({
        restaurantId: requestedRestaurantId,
        name: terminalName.value,
        terminalId: targetTerminal.value?.id || null
      })
      if (!accessStillCurrent(generation, requestedRestaurantId)) return
      activation.value = result
      activationStatus.value = 'created'
      await load({ silent: true })
    })
  } catch (error) {
    dialogError.value = error?.message || 'Nie udało się utworzyć kodu.'
  }
}
const approveById = async activationId => {
  const generation = loadGeneration
  const requestedRestaurantId = restaurantId()
  await runOperation(`approve:${activationId}`, async () => {
    await approveWorkTimeQrTerminalActivation({ restaurantId: requestedRestaurantId, activationId })
    if (!accessStillCurrent(generation, requestedRestaurantId)) return
    if (activation.value?.activationId === activationId) {
      dialog.value = ''
      activation.value = null
      targetTerminal.value = null
    }
    await load()
  })
}
const approveActivation = async () => {
  dialogError.value = ''
  try { await approveById(activation.value.activationId) } catch (error) {
    dialogError.value = error?.message || 'Nie udało się zatwierdzić terminala.'
  }
}
const approvePendingActivation = async pending => {
  errorMessage.value = ''
  try { await approveById(pending.id) } catch (error) {
    errorMessage.value = error?.message || 'Nie udało się zatwierdzić terminala.'
  }
}
const renameTerminal = async () => {
  dialogError.value = ''
  const generation = loadGeneration
  const requestedRestaurantId = restaurantId()
  try {
    await runOperation(`rename:${targetTerminal.value.id}`, async () => {
      await renameWorkTimeQrTerminal({ restaurantId: requestedRestaurantId, terminalId: targetTerminal.value.id, name: terminalName.value })
      if (!accessStillCurrent(generation, requestedRestaurantId)) return
      dialog.value = ''
      await load()
    })
  } catch (error) {
    dialogError.value = error?.message || 'Nie udało się zmienić nazwy.'
  }
}
const revokeTerminal = async () => {
  dialogError.value = ''
  const generation = loadGeneration
  const requestedRestaurantId = restaurantId()
  try {
    await runOperation(`revoke:${targetTerminal.value.id}`, async () => {
      await revokeWorkTimeQrTerminal({ restaurantId: requestedRestaurantId, terminalId: targetTerminal.value.id })
      if (!accessStillCurrent(generation, requestedRestaurantId)) return
      dialog.value = ''
      await load()
    })
  } catch (error) {
    dialogError.value = error?.message || 'Nie udało się zablokować terminala.'
  }
}
const deleteTerminal = async () => {
  dialogError.value = ''
  const terminalId = targetTerminal.value?.id
  const generation = loadGeneration
  const requestedRestaurantId = restaurantId()
  try {
    await runOperation(`delete:${terminalId}`, async () => {
      await deleteWorkTimeQrTerminal({ restaurantId: requestedRestaurantId, terminalId })
      if (!accessStillCurrent(generation, requestedRestaurantId)) return
      dialog.value = ''
      targetTerminal.value = null
      await load()
    })
  } catch (error) {
    dialogError.value = error?.message || 'Nie udało się usunąć terminala. Spróbuj ponownie.'
  }
}

const clearTerminalManagementState = () => {
  loadGeneration += 1
  stopPolling()
  terminals.value = []
  pendingActivations.value = []
  activation.value = null
  activationStatus.value = ''
  targetTerminal.value = null
  terminalName.value = ''
  dialog.value = ''
  dialogError.value = ''
  errorMessage.value = ''
}

watch(canManageTerminals, allowed => {
  if (!mounted || allowed) return
  clearTerminalManagementState()
  router.replace('/czas-pracy')
})

watch(() => authorizationStore.restaurantId, (next, previous) => {
  if (!mounted || next === previous) return
  clearTerminalManagementState()
  if (canManageTerminals.value && next) load()
  else router.replace('/czas-pracy')
})

onMounted(() => {
  mounted = true
  if (canManageTerminals.value) load()
  else router.replace('/czas-pracy')
})
onBeforeUnmount(() => {
  mounted = false
  loadGeneration += 1
  stopPolling()
  clearCopySuccess()
})
</script>

<style scoped>
.terminals-screen{background:#f5f5f7}.terminals-topbar{position:sticky;z-index:20;top:0;flex:0 0 auto;padding-top:max(0px,env(safe-area-inset-top));background:#fff}.terminals-content{flex:1;min-height:0;overflow-y:auto;padding:18px 16px 40px}.lead{max-width:620px;margin:0 auto 14px;color:#475569;line-height:1.5}.primary,.actions button,.confirm-actions button{min-height:44px;padding:0 15px;border:1px solid #bfdbfe;border-radius:12px;color:#1d4ed8;background:#eff6ff;font-weight:800}.add{display:block;margin:0 auto 18px}.terminal-list,.pending-list{display:grid;max-width:620px;gap:12px;margin:0 auto}.pending-list{margin-bottom:16px}.terminal-card,.pending-card{padding:16px;border:1px solid #e2e8f0;border-radius:18px;background:#fff;box-shadow:0 7px 20px rgba(15,23,42,.06)}.pending-card{border-color:#fde68a;background:#fffbeb}.pending-card.ready{border:2px solid #22c55e;background:#f0fdf4;box-shadow:0 10px 28px rgba(22,163,74,.14)}.pending-card-heading,.card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.pending-card-heading h2,.terminal-card h2{margin:0;color:#0f172a;font-size:18px}.pending-eyebrow{display:block;margin-bottom:3px;color:#92400e;font-size:11px;font-weight:900;text-transform:uppercase}.pending-card.ready .pending-eyebrow{color:#166534}.pending-expiry{flex:0 0 auto;color:#64748b;font-size:12px;font-weight:750;text-align:right}.pending-message{margin:12px 0 0;color:#78350f}.approval-title{display:block;margin-top:15px;color:#14532d;font-size:18px;line-height:1.3;text-align:center}.approval-button{display:flex;width:100%;min-height:56px;align-items:center;justify-content:center;gap:9px;margin-top:12px;border-color:#16a34a;color:#fff;background:#16a34a;font-size:17px}.status{flex:0 0 auto;padding:4px 9px;border-radius:999px;font-size:12px;font-weight:850}.status.active{color:#166534;background:#dcfce7}.status.revoked{color:#991b1b;background:#fee2e2}.terminal-card dl{display:grid;gap:5px;margin:13px 0}.terminal-card dl div{display:flex;justify-content:space-between;gap:12px}.terminal-card dt{color:#64748b}.terminal-card dd{margin:0;color:#334155;text-align:right}.actions{display:flex;flex-wrap:wrap;gap:8px}.danger{color:#b91c1c!important;border-color:#fecaca!important;background:#fff1f2!important}.danger.solid{color:#fff!important;background:#dc2626!important}.empty{text-align:center;color:#64748b}.error{color:#b91c1c;font-weight:700}.modal-overlay{position:fixed;z-index:2400;inset:0;display:grid;place-items:center;padding:16px;background:rgba(15,23,42,.48);backdrop-filter:blur(3px)}.modal-card{position:relative;width:min(100%,480px);max-height:min(680px,calc(100dvh - 32px));box-sizing:border-box;overflow-y:auto;padding:24px;border-radius:22px;background:#fff;box-shadow:0 24px 70px rgba(15,23,42,.3)}.modal-card h2{margin:0 36px 18px 0}.close{position:absolute;top:10px;right:10px;width:40px;height:40px;border:0;border-radius:50%;color:#fff;background:#ef4444;font-size:25px}.modal-card label{display:grid;gap:7px;color:#334155;font-weight:750}.modal-card input{width:100%;min-width:0;box-sizing:border-box;min-height:48px;padding:0 12px;border:1px solid #94a3b8;border-radius:12px;font-size:16px}.wide{display:flex;width:100%;align-items:center;justify-content:center;gap:8px;margin-top:14px}.activation-code{display:block;padding:14px 8px;border-radius:12px;color:#4c1d95;background:#f3e8ff;font-family:ui-monospace,monospace;font-size:clamp(13px,3.8vw,18px);font-weight:850;text-align:center;word-break:break-all}.hint{color:#64748b;font-size:13px}.approval{padding:16px;border:2px solid #22c55e;border-radius:16px;background:#f0fdf4}.confirm-actions{display:flex;justify-content:flex-end;gap:10px}.confirm-actions button{display:inline-flex;align-items:center;justify-content:center;gap:8px}.button-spinner{width:17px;height:17px;flex:0 0 auto;box-sizing:border-box;border:2px solid rgba(255,255,255,.48);border-top-color:currentColor;border-radius:50%;animation:terminal-spin .75s linear infinite}.wide:not(.approval-button) .button-spinner{border-color:rgba(29,78,216,.22);border-top-color:#1d4ed8}.button-spinner.light{border-color:rgba(255,255,255,.45);border-top-color:#fff}.terminal-page-link{display:grid;max-width:620px;gap:7px;box-sizing:border-box;margin:0 auto 14px;padding:13px;border:1px solid #dbeafe;border-radius:15px;background:#fff}.terminal-page-link>span,.setup-value>span,.setup-label{color:#475569;font-size:13px;font-weight:800}.terminal-page-link>a,.setup-value>a{min-width:0;overflow-wrap:anywhere;color:#1d4ed8}.terminal-page-actions,.setup-actions{display:flex;flex-wrap:wrap;gap:8px}.terminal-page-actions button,.setup-actions button,.copy-code{min-height:44px;padding:0 15px;border:1px solid #bfdbfe;border-radius:12px;color:#1d4ed8;background:#eff6ff;font-weight:800}.open-terminal-link,.setup-actions a{display:inline-flex;min-height:44px;align-items:center;box-sizing:border-box;padding:0 15px;border:1px solid #c4b5fd;border-radius:12px;color:#6d28d9;background:#f5f3ff;font-weight:800;text-decoration:none}.setup-value{display:grid;gap:7px;margin:12px 0;padding:12px;border:1px solid #e2e8f0;border-radius:13px;background:#f8fafc}.setup-label{display:block;margin:14px 0 6px}.copy-code{display:block;margin:9px auto 0}.copy-success-overlay{z-index:10050}.copy-success-card{max-width:280px;padding-bottom:24px}.copy-success-icon{color:#16a34a;background:#dcfce7;font-weight:900}@keyframes terminal-spin{to{transform:rotate(360deg)}}
.trash-button{display:inline-grid!important;width:44px;min-width:44px!important;height:44px;min-height:44px!important;place-items:center;padding:0!important;border:1px solid #fecaca!important;border-radius:12px;color:#b91c1c!important;background:#fff1f2!important;line-height:1}.trash-button svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.pending-card>.trash-button{margin-top:10px}
@media(max-width:380px){.modal-card{padding:20px 14px}.terminal-card dl div{display:block}.terminal-card dd{text-align:left}.pending-card-heading{display:grid}.pending-expiry{text-align:left}.terminal-page-actions>*,.setup-actions>*{width:100%;justify-content:center}.confirm-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>

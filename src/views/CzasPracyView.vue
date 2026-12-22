<template>
  <main class="screen-with-topbar work-time-screen">
    <div class="zamawiarka-menu-topbar">
      <button class="zamawiarka-menu-back" type="button" aria-label="Wróć do menu głównego" @click="router.push('/')">←</button>
      <h1 class="zamawiarka-menu-title">CZAS PRACY</h1>
    </div>
    <div class="zamawiarka-menu-grid-ios work-time-grid scroll-area">
      <button class="ios-menu-tile efekt-kliku" type="button" @click="router.push('/czas-pracy/rejestracja')">
        <div class="ios-menu-icon work-time-icon-entry" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        </div>
        <div class="ios-menu-title">Start/Stop</div>
        <div class="ios-menu-subtitle">Rozpocznij lub zakończ pracę</div>
      </button>
      <button v-if="store.canViewOpenTeamWorkTime" class="ios-menu-tile efekt-kliku" type="button" :disabled="store.isLoadingOpenTeam && !store.openTeamLoadedContextKey" @click="router.push('/czas-pracy/aktualnie-w-pracy')">
        <div class="ios-menu-icon work-time-icon-current" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="10" r="2"/><path d="M15.5 19a4 4 0 0 1 5-3.9"/></svg>
        </div>
        <div class="ios-menu-title">Aktualnie w pracy ({{ currentCount }})</div>
        <div class="ios-menu-subtitle">Sprawdź trwające obecności</div>
      </button>
      <button class="ios-menu-tile efekt-kliku" type="button" @click="router.push('/czas-pracy/historia')">
        <div class="ios-menu-icon work-time-icon-history" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>
        </div>
        <div class="ios-menu-title">{{ historyTileTitle }}</div>
        <div class="ios-menu-subtitle">{{ historyTileSubtitle }}</div>
      </button>
      <button v-if="canDisplayQr" class="ios-menu-tile efekt-kliku" type="button" @click="router.push('/czas-pracy/kod-qr')">
        <div class="ios-menu-icon work-time-icon-qr" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM19 14h2v2M19 19h2v2M14 19h2v2"/></svg>
        </div>
        <div class="ios-menu-title">Kod QR</div>
        <div class="ios-menu-subtitle">Pokaż kod rejestracji obecności</div>
      </button>
      <button v-if="canManageQrTerminals" class="ios-menu-tile efekt-kliku" type="button" @click="router.push('/czas-pracy/ustawienia')">
        <div class="ios-menu-icon work-time-icon-settings" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z"/></svg>
        </div>
        <div class="ios-menu-title">Ustawienia</div>
        <div class="ios-menu-subtitle">Ustawienia Czasu pracy</div>
      </button>
    </div>
  </main>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { useWorkTimeStore } from '../stores/workTimeStore.js'
const router = useRouter()
const authorizationStore = useAuthorizationStore()
const store = useWorkTimeStore()
let openTeamRefreshTimer = null
const canManageTeam = computed(() => (
  authorizationStore.isOwner ||
  authorizationStore.hasPermission('can_manage_team_work_time')
))
const canDisplayQr = computed(() => (
  authorizationStore.isOwner ||
  authorizationStore.hasPermission('can_display_work_time_qr')
))
const canManageQrTerminals = computed(() => (
  authorizationStore.isOwner ||
  authorizationStore.hasPermission('can_manage_work_time_qr_terminals')
))
const historyTileTitle = computed(() => (
  canManageTeam.value ? 'Historia obecności' : 'Moja historia'
))
const historyTileSubtitle = computed(() => (
  canManageTeam.value ? 'Historia wybranego pracownika' : 'Twoje zapisane obecności'
))
const currentCount = computed(() => store.isLoadingOpenTeam && !store.openTeamLoadedContextKey
  ? '…'
  : store.openTeamEntries.length)
const refreshOpenTeam = () => {
  if (store.canViewOpenTeamWorkTime) {
    store.loadOpenTeam({ silent: Boolean(store.openTeamLoadedContextKey) }).catch(() => {})
  }
}
const handleVisibility = () => {
  if (document.visibilityState === 'visible') refreshOpenTeam()
}
onMounted(() => {
  refreshOpenTeam()
  openTeamRefreshTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshOpenTeam()
  }, 60_000)
  document.addEventListener('visibilitychange', handleVisibility)
})
onBeforeUnmount(() => {
  if (openTeamRefreshTimer) window.clearInterval(openTeamRefreshTimer)
  document.removeEventListener('visibilitychange', handleVisibility)
})
</script>
<style scoped>
.work-time-screen{background:#f5f5f7}.work-time-grid{width:100%;max-width:380px;margin:40px auto 30px;padding:0 20px;box-sizing:border-box;align-self:center}.work-time-grid .ios-menu-tile{min-height:140px;margin:0;box-sizing:border-box}.work-time-icon-entry{background:linear-gradient(145deg,#0f766e,#2dd4bf)}.work-time-icon-current{background:linear-gradient(145deg,#b45309,#f59e0b)}.work-time-icon-history{background:linear-gradient(145deg,#2563eb,#60a5fa)}.work-time-icon-qr{background:linear-gradient(145deg,#7c3aed,#c084fc)}.work-time-icon-settings{background:linear-gradient(145deg,#475569,#94a3b8)}
</style>

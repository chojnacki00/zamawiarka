<template>
  <div class="screen-with-topbar">
    <div class="zamawiarka-menu-topbar">
      <button
        type="button"
        class="zamawiarka-menu-back"
        :aria-label="section === 'list' ? 'Wróć do ustawień aplikacji' : 'Wróć do ustawień własnych'"
        @click="goBack"
      >←</button>
      <h2 class="zamawiarka-menu-title">
        {{ section === 'list' ? 'USTAWIENIA WŁASNE' : 'USTAWIENIA POWIADOMIEŃ' }}
      </h2>
    </div>

    <main class="owner-settings scroll-area">
      <section v-if="section === 'list'" aria-labelledby="owner-settings-title">
        <h1 id="owner-settings-title">Ustawienia własne</h1>
        <p>Ustawienia dotyczą wyłącznie Twojego konta i tej instalacji aplikacji.</p>
        <button
          type="button"
          class="owner-settings-item"
          @click="section = 'notifications'"
        >
          <span class="owner-settings-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
            </svg>
          </span>
          <span>
            <strong>Ustawienia powiadomień</strong>
            <small>Push i rodzaje powiadomień na tym urządzeniu</small>
          </span>
          <span class="owner-settings-chevron" aria-hidden="true">›</span>
        </button>
      </section>

      <section v-else aria-labelledby="owner-push-title">
        <h1 id="owner-push-title">Ustawienia powiadomień</h1>
        <p>Ustawienia dotyczą wyłącznie tej instalacji aplikacji administratora.</p>
        <DeviceNotificationSetting />
      </section>
    </main>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import DeviceNotificationSetting from '../components/DeviceNotificationSetting.vue'

const router = useRouter()
const section = ref('list')

const goBack = () => {
  if (section.value === 'notifications') {
    section.value = 'list'
    return
  }
  router.push('/ustawienia')
}
</script>

<style scoped>
.owner-settings { width: min(620px, 100%); box-sizing: border-box; margin: 0 auto; padding: 20px; }
.owner-settings section { padding: 18px; border: 1px solid #dbe3ef; border-radius: 18px; background: #fff; box-shadow: 0 8px 24px rgba(15,23,42,.08); }
.owner-settings h1 { margin: 0; color: #0f172a; font-size: 21px; }
.owner-settings p { margin: 8px 0 0; color: #64748b; font-size: 14px; line-height: 1.5; }
.owner-settings-item { display: grid; width: 100%; min-height: 68px; grid-template-columns: 46px 1fr auto; gap: 12px; align-items: center; margin-top: 18px; padding: 10px 12px; border: 1px solid #dbe3ef; border-radius: 15px; color: #0f172a; background: #f8fafc; text-align: left; cursor: pointer; }
.owner-settings-item > span:nth-child(2) { display: grid; min-width: 0; gap: 3px; }
.owner-settings-item strong { font-size: 15px; }
.owner-settings-item small { color: #64748b; font-size: 12px; line-height: 1.35; }
.owner-settings-icon { display: grid; width: 42px; height: 42px; place-items: center; border-radius: 13px; color: #fff; background: #2563eb; }
.owner-settings-icon svg { width: 22px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.owner-settings-chevron { color: #64748b; font-size: 28px; line-height: 1; }
.owner-settings-item:focus-visible { outline: 3px solid rgba(37,99,235,.28); outline-offset: 2px; }
</style>

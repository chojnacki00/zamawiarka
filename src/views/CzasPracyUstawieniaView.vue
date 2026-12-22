<template>
  <main class="screen-with-topbar work-time-settings-screen">
    <div class="zamawiarka-menu-topbar work-time-settings-topbar">
      <button class="zamawiarka-menu-back" type="button" aria-label="Wróć" @click="router.push('/czas-pracy')">←</button>
      <h1 class="zamawiarka-menu-title">USTAWIENIA CZASU PRACY</h1>
    </div>
    <div class="work-time-settings-content">
      <button class="settings-tile efekt-kliku" type="button" @click="router.push('/czas-pracy/ustawienia/terminale-qr')">
        <span class="settings-tile-icon" aria-hidden="true">▦</span>
        <span><strong>Terminale QR</strong><small>Dodawaj, zatwierdzaj, blokuj i usuwaj terminale</small></span>
      </button>
    </div>
  </main>
</template>
<script setup>
import { useRouter } from 'vue-router'
const router = useRouter()
</script>
<style scoped>
.work-time-settings-screen{background:#f5f5f7}.work-time-settings-topbar{position:sticky;z-index:20;top:0;flex:0 0 auto;box-sizing:border-box;margin-bottom:0;padding-top:max(0px,env(safe-area-inset-top));background:#fff}.work-time-settings-content{flex:1;min-height:0;overflow-y:auto;padding:20px 0 40px}.settings-tile{display:flex;width:min(calc(100% - 32px),560px);min-height:110px;box-sizing:border-box;align-items:center;gap:16px;margin:0 auto;padding:18px;border:1px solid #ddd6fe;border-radius:22px;background:#fff;text-align:left;box-shadow:0 12px 30px rgba(15,23,42,.07)}.settings-tile-icon{display:grid;width:58px;height:58px;flex:0 0 58px;place-items:center;border-radius:17px;color:#fff;background:linear-gradient(145deg,#6d28d9,#a78bfa);font-size:34px}.settings-tile strong,.settings-tile small{display:block}.settings-tile strong{color:#111827;font-size:19px}.settings-tile small{margin-top:5px;color:#64748b;font-size:13px;line-height:1.4}
</style>

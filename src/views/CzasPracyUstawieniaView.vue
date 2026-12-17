<template>
  <main class="screen-with-topbar work-time-settings-screen">
    <div class="zamawiarka-menu-topbar work-time-settings-topbar">
      <button class="zamawiarka-menu-back" type="button" aria-label="Wróć" @click="router.push('/czas-pracy')">←</button>
      <h1 class="zamawiarka-menu-title">USTAWIENIA CZASU PRACY</h1>
    </div>
    <div class="work-time-settings-content">
      <section>
        <div aria-hidden="true">⚙</div>
        <h2>Ustawienia Czasu pracy są w przygotowaniu</h2>
        <p>W tym miejscu pojawią się rzeczywiste ustawienia modułu. Obecnie niczego tutaj nie zapisujesz.</p>
      </section>
    </div>
  </main>
</template>
<script setup>
import { useRouter } from 'vue-router'
const router = useRouter()
</script>
<style scoped>
.work-time-settings-screen{background:#f5f5f7}.work-time-settings-topbar{position:sticky;z-index:20;top:0;flex:0 0 auto;box-sizing:border-box;margin-bottom:0;padding-top:max(0px,env(safe-area-inset-top));background:#fff}.work-time-settings-content{flex:1;min-height:0;overflow-y:auto;padding:20px 0 40px}.work-time-settings-content section{width:min(100%,560px);box-sizing:border-box;margin:0 auto;padding:30px 22px;border:1px solid #dbeafe;border-radius:22px;background:#fff;text-align:center;box-shadow:0 12px 30px rgba(15,23,42,.07)}.work-time-settings-content section>div{font-size:48px}.work-time-settings-content h2{margin:12px 0 8px;color:#111827;font-size:22px}.work-time-settings-content p{margin:0;color:#64748b;line-height:1.55}
</style>

<template>
  <main class="screen-with-topbar work-time-qr-screen">
    <div class="zamawiarka-menu-topbar work-time-qr-topbar">
      <button class="zamawiarka-menu-back" type="button" aria-label="Wróć do Czasu pracy" @click="router.push('/czas-pracy')">←</button>
      <h1 class="zamawiarka-menu-title">KOD QR</h1>
    </div>
    <div class="work-time-qr-content">
      <WorkTimeQrDisplay />
    </div>
  </main>
</template>

<script setup>
import { useRouter } from 'vue-router'
import WorkTimeQrDisplay from '../components/workTime/WorkTimeQrDisplay.vue'
const router = useRouter()
</script>

<style scoped>
.work-time-qr-screen{background:#f5f5f7}.work-time-qr-topbar{position:sticky;z-index:20;top:0;flex:0 0 auto;box-sizing:border-box;margin-bottom:0;padding-top:max(0px,env(safe-area-inset-top));background:#fff}.work-time-qr-content{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;box-sizing:border-box;padding:18px 0 40px;-webkit-overflow-scrolling:touch}
</style>

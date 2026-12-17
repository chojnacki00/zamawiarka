<template>
  <main class="screen-with-topbar check-list-screen">
    <div class="zamawiarka-menu-topbar">
      <button
        class="zamawiarka-menu-back"
        type="button"
        aria-label="Wróć do menu głównego"
        @click="router.push('/')"
      >
        ←
      </button>
      <h1 class="zamawiarka-menu-title">CHECK LISTA</h1>
    </div>

    <div class="check-list-content scroll-area">
      <section class="check-list-placeholder">
        <div class="check-list-icon" aria-hidden="true">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M9 6h11"/>
            <path d="M9 12h11"/>
            <path d="M9 18h11"/>
            <path d="m3 6 1.5 1.5L7 5"/>
            <path d="m3 12 1.5 1.5L7 11"/>
            <path d="m3 18 1.5 1.5L7 17"/>
          </svg>
        </div>
        <h2>Check lista</h2>
        <p>Widok jest gotowy do dalszej rozbudowy.</p>
      </section>
    </div>
  </main>
</template>

<script setup>
import { useRouter } from 'vue-router'

const router = useRouter()
</script>

<style scoped>
.check-list-screen {
  background: #f5f5f7;
}

.check-list-content {
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
  padding: 20px 0 40px;
}

.check-list-placeholder {
  width: min(100%, 420px);
  box-sizing: border-box;
  padding: 32px 24px;
  border-radius: 24px;
  background: #ffffff;
  box-shadow: 0 16px 36px rgba(15, 23, 42, 0.1);
  text-align: center;
}

.check-list-icon {
  width: 72px;
  height: 72px;
  margin: 0 auto 16px;
  border-radius: 18px;
  display: grid;
  place-items: center;
  color: #ffffff;
  background: linear-gradient(135deg, #7c3aed, #a78bfa);
}

.check-list-icon svg {
  width: 40px;
  height: 40px;
}

.check-list-placeholder h2 {
  margin: 0;
  color: #111827;
  font-size: 22px;
}

.check-list-placeholder p {
  margin: 10px 0 0;
  color: #6b7280;
  font-size: 15px;
  line-height: 1.45;
}

@media (max-width: 420px) {
  .check-list-content {
    align-items: start;
    padding-top: 12px;
  }

  .check-list-placeholder {
    padding: 28px 18px;
  }
}
</style>

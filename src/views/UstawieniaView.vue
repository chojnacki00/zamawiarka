<template>
  <div class="screen-with-topbar">
    <div class="zamawiarka-menu-topbar">
      <button @click="router.push('/')" class="zamawiarka-menu-back">←</button>
      <h2 class="zamawiarka-menu-title">USTAWIENIA APLIKACJI</h2>
    </div>

    <div class="scroll-area" style="padding: 20px;">
      
      <!-- Przycisk do zarządzania profilami uprawnień (Właściciel LUB Manager z uprawnieniem) -->
      <button 
        v-if="authorizationStore.hasPermission('can_manage_roles')"
        @click="router.push('/profile-uprawnien')" 
        class="item-card" 
        style="width: 100%; text-align: center; margin-bottom: 8px; cursor: pointer; padding: 15px; font-size: 16px; font-weight: 600; color: #111827; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"
      >
        👥 Profile uprawnień
      </button>

      <!-- Przycisk do zarządzania stanowiskami na grafiku (Właściciel LUB Manager z uprawnieniem can_manage_roles) -->
      <button 
        v-if="authorizationStore.hasPermission('can_manage_roles')"
        @click="router.push('/stanowiska-grafik')" 
        class="item-card" 
        style="width: 100%; text-align: center; margin-bottom: 8px; cursor: pointer; padding: 15px; font-size: 16px; font-weight: 600; color: #111827; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"
      >
        📅 Stanowiska
      </button>

      <!-- Przycisk Zespół (Właściciel LUB Manager z uprawnieniem) -->
      <button 
        v-if="authorizationStore.hasPermission('can_manage_employees')"
        @click="router.push('/zespol')" 
        class="item-card" 
        style="width: 100%; text-align: center; margin-bottom: 8px; cursor: pointer; padding: 15px; font-size: 16px; font-weight: 600; color: #111827; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"
      >
        👨‍🍳 Zespół i Pracownicy
      </button>

      <!-- Profile warunków pracy przypisywane później pracownikom -->
      <button
        v-if="authorizationStore.hasAnyPermission([
          'can_manage_employees',
          'can_manage_schedule'
        ])"
        @click="router.push('/ustawienia/profile-zatrudnienia')"
        class="item-card"
        style="width: 100%; text-align: center; margin-bottom: 8px; cursor: pointer; padding: 15px; font-size: 16px; font-weight: 600; color: #111827; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"
      >
        🧾 Profile zatrudnienia
      </button>

      <button
        v-if="authorizationStore.hasPermission('can_manage_employees')"
        @click="router.push('/ustawienia/grupy-pracownicze')"
        class="item-card"
        style="width: 100%; text-align: center; margin-bottom: 8px; cursor: pointer; padding: 15px; font-size: 16px; font-weight: 600; color: #111827; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"
      >
        👥 Grupy pracownicze
      </button>

      <!-- Funkcje właściciela (brak dostępu dla jakiegokolwiek pracownika) -->
      <div v-if="authorizationStore.isOwner">
        <button
          @click="router.push('/ustawienia/wlasne')"
          class="item-card"
          style="width: 100%; text-align: center; margin-bottom: 8px; cursor: pointer; padding: 15px; font-size: 16px; font-weight: 600; color: #111827; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"
        >
          ⚙️ Ustawienia własne
        </button>

        <BackupManager />
      </div>

    </div>
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import BackupManager from '../components/BackupManager.vue'

const router = useRouter()
const authorizationStore = useAuthorizationStore()
</script>

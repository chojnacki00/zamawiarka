import { createRouter, createWebHistory } from 'vue-router'
import {
  getAuth,
  onAuthStateChanged
} from 'firebase/auth'
import { useAccountSessionStore } from './stores/accountSessionStore.js'
import { useAuthorizationStore } from './stores/authorizationStore.js'
import { usePlatformAdminStore } from './stores/platformAdminStore.js'
import {
  accessContextCanOpenRoute,
  getRoutePermissionRequirement
} from './utils/accessControl.js'
import { rememberNotificationRoute } from './utils/notificationNavigation.js'
import { getHelpTopic } from './help/helpCatalog.js'
import { resolveHelpArticleAccess } from './utils/helpSystem.js'
import {
  ensureAccountSessionForRoute,
  EMAIL_ACTION_PATH,
  EMAIL_VERIFICATION_ALIAS_PATH,
  isPublicAuthFlowRoute,
  LOCAL_PIN_LOCK_PATH,
  resolveAccountActionPath,
  resolveLocalPinGuardRedirect,
  resolveRouteAuthenticationRedirect
} from './utils/routeAccess.js'

import LoginView from './views/LoginView.vue'
import HomeView from './views/HomeView.vue'
import ZamawiarkaView from './views/ZamawiarkaView.vue'
import RentownoscView from './views/RentownoscView.vue'

const routes = [
  { path: '/login', name: 'Login', component: LoginView },
  { path: '/rejestracja', name: 'Rejestracja', component: () => import('./views/RegisterView.vue') },
  { path: '/aktywacja', name: 'Aktywacja', component: () => import('./views/ActivationView.vue') },
  { path: '/aktywacja-wlasciciela', name: 'AktywacjaWlasciciela', component: () => import('./views/RestaurantOwnerActivationView.vue') },
  {
    path: EMAIL_ACTION_PATH,
    alias: EMAIL_VERIFICATION_ALIAS_PATH,
    name: 'AkcjaKonta',
    component: () => import('./views/EmailActionView.vue')
  },
  { path: '/konto', name: 'KontoDostep', component: () => import('./views/AccountAccessView.vue') },
  { path: LOCAL_PIN_LOCK_PATH, name: 'BlokadaPIN', component: () => import('./views/LocalPinLockView.vue') },
  { path: '/', name: 'Home', component: HomeView },
  { path: '/administracja', name: 'AdministracjaPlatformy', component: () => import('./views/PlatformAdminView.vue') },
  { path: '/check-lista', name: 'CheckLista', component: () => import('./views/CheckListaView.vue') },
  { path: '/czas-pracy', name: 'CzasPracy', component: () => import('./views/CzasPracyView.vue') },
  { path: '/czas-pracy/rejestracja', name: 'CzasPracyRejestracja', component: () => import('./views/CzasPracyRejestracjaView.vue') },
  { path: '/czas-pracy/historia', name: 'CzasPracyHistoria', component: () => import('./views/CzasPracyHistoriaView.vue') },
  { path: '/czas-pracy/aktualnie-w-pracy', name: 'CzasPracyAktualnie', component: () => import('./views/CzasPracyAktualnieView.vue') },
  { path: '/czas-pracy/kod-qr', name: 'CzasPracyKodQr', component: () => import('./views/CzasPracyKodQrView.vue') },
  { path: '/czas-pracy/ustawienia', name: 'CzasPracyUstawienia', component: () => import('./views/CzasPracyUstawieniaView.vue') },
  { path: '/czas-pracy/ustawienia/terminale-qr', name: 'CzasPracyTerminaleQr', component: () => import('./views/CzasPracyTerminaleQrView.vue') },
  { path: '/terminal-qr', name: 'TerminalQr', component: () => import('./views/WorkTimeQrTerminalView.vue') },
  { path: '/pomoc', name: 'Pomoc', component: () => import('./views/HelpView.vue') },
  { path: '/pomoc/:id', name: 'PomocArtykul', component: () => import('./views/HelpArticleView.vue') },
  { path: '/zamawiarka', name: 'Zamawiarka', component: ZamawiarkaView },
  { path: '/rentownosc', name: 'Rentownosc', component: RentownoscView },
  { path: '/ustawienia', name: 'Ustawienia', component: () => import('./views/UstawieniaView.vue') },
  { path: '/ustawienia/wlasne', name: 'UstawieniaWlasne', component: () => import('./views/UstawieniaWlasneView.vue') },
  { path: '/ustawienia/profile-zatrudnienia', name: 'ProfileZatrudnienia', component: () => import('./views/grafik/GrafikProfileZatrudnieniaView.vue') },
  { path: '/ustawienia/grupy-pracownicze', name: 'GrupyPracownicze', component: () => import('./views/UstawieniaGrupPracowniczychView.vue') },
  { path: '/profile-uprawnien', name: 'ProfileUprawnien', component: () => import('./views/UstawieniaProfiliView.vue') },
  { path: '/stanowiska-grafik', name: 'StanowiskaGrafikowe', component: () => import('./views/StanowiskaGrafikoweView.vue') },
  { path: '/zespol', name: 'Zespol', component: () => import('./views/UstawieniaZespoluView.vue') },
  { path: '/logowanie', redirect: '/login' },
  { path: '/terminal', redirect: '/login' },
  { path: '/grafik', name: 'GrafikHome', component: () => import('./views/grafik/GrafikHomeView.vue') },
  { path: '/grafik/kalendarz', name: 'GrafikKalendarzZmian', component: () => import('./views/grafik/GrafikKalendarzZmianView.vue') },
  { path: '/grafik/tworzenie', name: 'GrafikTworzenie', component: () => import('./views/grafik/GrafikTworzenieView.vue') },
  { path: '/grafik/grafiki', name: 'GrafikiLista', component: () => import('./views/grafik/GrafikiListaView.vue') },
  { path: '/grafik/grafiki/:id', name: 'GrafikRoboczy', component: () => import('./views/grafik/GrafikRoboczyView.vue') },
  { path: '/grafik/ustawienia', name: 'GrafikUstawienia', component: () => import('./views/grafik/GrafikUstawieniaView.vue') },
  { path: '/grafik/ustawienia/reguly', name: 'GrafikRegulyGeneratora', component: () => import('./views/grafik/GrafikRegulyGeneratoraView.vue') },
  { path: '/grafik/dyspozycyjnosc', name: 'GrafikDyspozycyjnosc', component: () => import('./views/grafik/GrafikDyspozycyjnoscView.vue') },
  {
  path: '/grafik/dyspozycyjnosc/kalendarz',
  name: 'GrafikKalendarzDyspozycji',
  component: () => import('./views/grafik/GrafikKalendarzDyspozycjiView.vue')
 },
 {
  path: '/grafik/dyspozycyjnosc/okresy',
  name: 'GrafikOkresyDyspozycji',
  component: () => import('./views/grafik/GrafikOkresyDyspozycjiView.vue')
  },
  { path: '/grafik/szablony', name: 'GrafikSzablony', component: () => import('./views/grafik/GrafikSzablonyView.vue') },
  { path: '/grafik/szablony/nowy', name: 'GrafikSzablonNowy', component: () => import('./views/grafik/GrafikSzablonEdytorView.vue') },
  { path: '/grafik/szablony/:id', name: 'GrafikSzablonEdycja', component: () => import('./views/grafik/GrafikSzablonEdytorView.vue') }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

// === STRAŻNIK TRAS ===

const getResolvedFirebaseUser = () => {
  return new Promise((resolve) => {
    const auth = getAuth()

    let unsubscribe = () => {}

    unsubscribe = onAuthStateChanged(
      auth,
      (user) => {
        unsubscribe()
        resolve(user)
      }
    )
  })
}

router.beforeEach(async (to, from, next) => {
  // Publiczna aktywacja sama bezpiecznie sprawdza token. Nie uruchamiamy przed
  // nią bootstrapu konta ani strażników wymagających istniejącej sesji.
  if (isPublicAuthFlowRoute(to)) return next()

    const accountSessionStore = useAccountSessionStore()
    const authorizationStore = useAuthorizationStore()
    const platformAdminStore = usePlatformAdminStore()
    const firebaseUser = await getResolvedFirebaseUser()

  if (firebaseUser) await platformAdminStore.initializeForUser(firebaseUser)
  else platformAdminStore.clear()

  if (platformAdminStore.isPlatformAdmin) {
    return to.path === '/administracja' ? next() : next('/administracja')
  }

  await ensureAccountSessionForRoute({
    firebaseUser,
    accountSessionStore
  })

  if (
    firebaseUser &&
    ['/login', '/rejestracja'].includes(to.path) &&
    !accountSessionStore.requiresAccountAction
  ) {
    return next('/konto')
  }

  if (to.path === '/administracja') return next('/')

  const localPinRedirect = firebaseUser
    ? resolveLocalPinGuardRedirect({
        path: to.path,
        isPinLocked: accountSessionStore.isPinLocked,
        requiresAccountAction: accountSessionStore.requiresAccountAction
      })
    : null

  if (localPinRedirect) {
    if (localPinRedirect === LOCAL_PIN_LOCK_PATH) {
      rememberNotificationRoute({
        route: to,
        authUid: firebaseUser.uid,
        restaurantId: accountSessionStore.currentRestaurantId
      })
    }
    return next(localPinRedirect)
  }

  if (
    firebaseUser &&
    accountSessionStore.requiresAccountAction &&
    !['/konto', '/aktywacja', LOCAL_PIN_LOCK_PATH].includes(to.path)
  ) {
    return next(resolveAccountActionPath({
      isPinLocked: accountSessionStore.isPinLocked
    }))
  }

  const authenticationRedirect = resolveRouteAuthenticationRedirect({
    route: to,
    hasFirebaseSession: Boolean(firebaseUser)
  })

  if (authenticationRedirect) {
    return next(authenticationRedirect)
  }

  if (to.name === 'PomocArtykul') {
    const helpAccess = resolveHelpArticleAccess({
      topic: getHelpTopic(to.params.id),
      context: authorizationStore.context
    })
    if (helpAccess === 'denied') return next('/pomoc')
  }

  const requiredPermissions = getRoutePermissionRequirement(to.path)
  if (!accessContextCanOpenRoute(authorizationStore.context, to.path)) {
    console.warn('Strażnik: Brak uprawnienia do wybranego widoku.')
    return next('/')
  }

  // Jeśli wszystko jest OK, wpuszczamy dalej
  next()
})
// === KONIEC STRAŻNIKA ===

export default router

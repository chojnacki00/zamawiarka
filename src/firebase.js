// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence
} from "firebase/auth";
// Zmieniony import pod nowy standard offline
import {
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache
} from "firebase/firestore";
import {
  connectFunctionsEmulator,
  getFunctions
} from "firebase/functions";
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' };
import { resolveFirebaseRuntimeConfig } from './utils/firebaseRuntimeConfig.js';

// Your web app's Firebase configuration
const productionFirebaseConfig = {
  apiKey: "AIzaSyCnhw0cwcQMuKbrpPH-YpCp-CsAL2w70lo",
  authDomain: "gastromanager-ddcc9.firebaseapp.com",
  projectId: "gastromanager-ddcc9",
  storageBucket: "gastromanager-ddcc9.firebasestorage.app",
  messagingSenderId: "323768771532",
  appId: "1:323768771532:web:f28fde53a58c65c95cf369",
  measurementId: "G-W8G2DZPXKQ"
};

const viteEnvironment = import.meta.env || {};
const emulatorRequested =
  viteEnvironment.VITE_USE_FIREBASE_EMULATORS === 'true';

if (emulatorRequested && viteEnvironment.DEV !== true) {
  console.warn(
    'Tryb Emulatorów Firebase jest dostępny wyłącznie podczas lokalnego uruchomienia Vite.'
  );
}

const {
  firebaseConfig,
  useFirebaseEmulators,
  useFirebaseTestProject,
  useFirebaseMainProject
} = resolveFirebaseRuntimeConfig({
  environment: viteEnvironment,
  productionConfig: productionFirebaseConfig,
  emulatorConfig
});

if (useFirebaseTestProject) {
  console.info(`Lokalny tryb Firebase Development: ${firebaseConfig.projectId}`);
}

if (useFirebaseMainProject) {
  console.info(`Jawny build aplikacji głównej: ${firebaseConfig.projectId}`);
}

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const functions = getFunctions(app, 'europe-west1');

if (useFirebaseEmulators) {
  connectAuthEmulator(
    auth,
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}`,
    { disableWarnings: true }
  );
}

auth.languageCode = 'pl';
const authPersistenceReady = setPersistence(
  auth,
  browserLocalPersistence
).catch((error) => {
  console.error('Nie udało się ustawić trwałej sesji logowania:', error)
})

// NOWY SPOSÓB: Inicjalizacja bazy od razu z nowym trybem offline
const db = initializeFirestore(app, {
  localCache: memoryLocalCache()
});

// Dane biznesowe i kadrowe nie są utrwalane w IndexedDB. Dotychczasowy cache
// jest usuwany przed pierwszym odczytem, a nowy klient używa tylko pamięci.
const firestoreCacheReady = clearIndexedDbPersistence(db).catch(error => {
  // Starsza, nadal otwarta karta może chwilowo blokować usunięcie bazy.
  // Nowa karta nie korzysta jednak z tego trwałego cache.
  console.warn('Nie udało się usunąć wcześniejszego cache Firestore:', error)
})
await firestoreCacheReady

if (useFirebaseEmulators) {
  connectFirestoreEmulator(
    db,
    emulatorConfig.host,
    emulatorConfig.firestorePort
  );
  connectFunctionsEmulator(
    functions,
    emulatorConfig.host,
    emulatorConfig.functionsPort
  );
}

export {
  auth,
  authPersistenceReady,
  db,
  firebaseConfig,
  functions,
  emulatorConfig,
  useFirebaseEmulators,
  useFirebaseTestProject,
  useFirebaseMainProject
};

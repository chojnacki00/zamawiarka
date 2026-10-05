import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { buildFirebaseTestHttpsConfig } from './scripts/firebaseTestHttpsConfig.mjs'

export const buildPwaOptions = ({ enableDev = false } = {}) => ({
  strategies: 'injectManifest',
  srcDir: 'src',
  filename: 'sw.js',
  registerType: 'prompt',
  devOptions: {
    enabled: enableDev,
    type: 'module'
  },
  injectManifest: {
    globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}']
  },
  manifest: {
    id: '/',
    name: 'GastroManager',
    short_name: 'GastroManager',
    lang: 'pl',
    description: 'Aplikacja do zarządzania restauracją i zamówieniami',
    theme_color: '#ffffff',
    background_color: '#f5f5f7',
    display: 'standalone',
    start_url: '/',
    scope: '/',
    icons: [
      {
        src: '/icon.png',
        sizes: '512x512',
        type: 'image/png'
      }
    ]
  }
})

const createPlugins = ({ enablePwaDev = false } = {}) => [
    vue(),
    VitePWA(buildPwaOptions({ enableDev: enablePwaDev }))
  ]

export default defineConfig(({ mode }) => {
  const httpsRequested = process.env.GASTROMANAGER_TEST_HTTPS_RUN === 'true'
  if (!httpsRequested) return { plugins: createPlugins() }
  if (mode !== 'test') {
    throw new Error('Lokalny HTTPS jest dostępny wyłącznie w trybie dev:test.')
  }

  const httpsConfig = buildFirebaseTestHttpsConfig({
    environment: loadEnv(mode, process.cwd(), ''),
    cwd: process.cwd()
  })

  return {
    plugins: createPlugins({ enablePwaDev: true }),
    define: {
      __GASTROMANAGER_TEST_PUBLIC_APP_URL__: JSON.stringify(
        httpsConfig.publicAppUrl
      )
    },
    server: {
      host: '0.0.0.0',
      port: httpsConfig.port,
      strictPort: true,
      https: {
        cert: readFileSync(httpsConfig.certPath),
        key: readFileSync(httpsConfig.keyPath)
      }
    }
  }
})

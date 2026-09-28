import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { buildFirebaseTestHttpsConfig } from './scripts/firebaseTestHttpsConfig.mjs'

const createPlugins = () => [
    vue(),
    VitePWA({
      registerType: 'prompt',
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: false
      },
      manifest: {
        name: 'GastroManager',
        short_name: 'GastroManager',
        description: 'Aplikacja do zarządzania restauracją i zamówieniami',
        theme_color: '#ffffff',
        background_color: '#f5f5f7',
        display: 'standalone',
        icons: [
          {
            src: '/icon.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      }
    })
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
    plugins: createPlugins(),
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

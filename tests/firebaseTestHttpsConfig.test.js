import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import {
  buildFirebaseTestHttpsConfig,
  selectFirebaseTestHttpsHost
} from '../scripts/firebaseTestHttpsConfig.mjs'

const repoPath = resolve(tmpdir(), 'gastro-repo')
const certPath = resolve(tmpdir(), 'gastro-certs', 'lan-cert.pem')
const keyPath = resolve(tmpdir(), 'gastro-certs', 'lan-key.pem')

const validEnvironment = {
  GASTROMANAGER_TEST_HTTPS_HOST: '192.168.1.123',
  GASTROMANAGER_TEST_HTTPS_PORT: '5173',
  GASTROMANAGER_TEST_HTTPS_CERT: certPath,
  GASTROMANAGER_TEST_HTTPS_KEY: keyPath
}

test('tryb HTTPS buduje osiągalny adres aplikacji testowej', () => {
  const config = buildFirebaseTestHttpsConfig({
    environment: validEnvironment,
    cwd: repoPath,
    fileExists: () => true
  })

  assert.equal(config.host, '192.168.1.123')
  assert.equal(config.port, 5173)
  assert.equal(config.publicAppUrl, 'https://192.168.1.123:5173')
  assert.equal(config.certPath, certPath)
  assert.equal(config.keyPath, keyPath)
})

test('tryb HTTPS odrzuca adres niedostępny z telefonu', () => {
  for (const host of ['localhost', '127.0.0.1', '0.0.0.0', 'app.localhost']) {
    assert.throws(() => buildFirebaseTestHttpsConfig({
      environment: {
        ...validEnvironment,
        GASTROMANAGER_TEST_HTTPS_HOST: host
      },
      cwd: repoPath,
      fileExists: () => true
    }), /osiągalny z telefonu/)
  }
})

test('certyfikat i klucz muszą istnieć poza repozytorium', () => {
  assert.throws(() => buildFirebaseTestHttpsConfig({
    environment: {
      ...validEnvironment,
      GASTROMANAGER_TEST_HTTPS_CERT: resolve(repoPath, 'cert.pem')
    },
    cwd: repoPath,
    fileExists: () => true
  }), /poza katalogiem repozytorium/)

  assert.throws(() => buildFirebaseTestHttpsConfig({
    environment: validEnvironment,
    cwd: repoPath,
    fileExists: filePath => filePath !== keyPath
  }), /Nie znaleziono pliku: klucza prywatnego HTTPS/)
})

test('brak kompletnej konfiguracji zatrzymuje tryb HTTPS', () => {
  assert.throws(() => buildFirebaseTestHttpsConfig({
    environment: {},
    cwd: repoPath,
    fileExists: () => true
  }), /GASTROMANAGER_TEST_HTTPS_HOST/)
})

test('automatycznie wybiera jedyny aktywny adres z dozwolonej listy', () => {
  const selection = selectFirebaseTestHttpsHost({
    allowedHosts: '192.0.2.10, 198.51.100.20',
    networkInterfaces: {
      'Wi-Fi': [
        { address: '198.51.100.20', family: 'IPv4', internal: false }
      ],
      Loopback: [
        { address: '127.0.0.1', family: 'IPv4', internal: true }
      ]
    }
  })

  assert.deepEqual(selection, {
    host: '198.51.100.20',
    interfaceName: 'Wi-Fi',
    source: 'automatic'
  })
})

test('jawny host ma pierwszeństwo przed automatycznym wyborem', () => {
  const selection = selectFirebaseTestHttpsHost({
    explicitHost: '192.0.2.10',
    allowedHosts: '198.51.100.20',
    networkInterfaces: {
      'Wi-Fi': [
        { address: '198.51.100.20', family: 'IPv4', internal: false }
      ]
    }
  })

  assert.equal(selection.host, '192.0.2.10')
  assert.equal(selection.source, 'explicit')
})

test('wiele pasujących interfejsów wymaga jawnego wyboru', () => {
  assert.throws(() => selectFirebaseTestHttpsHost({
    allowedHosts: '192.0.2.10,198.51.100.20',
    networkInterfaces: {
      Ethernet: [
        { address: '192.0.2.10', family: 'IPv4', internal: false }
      ],
      'Wi-Fi': [
        { address: '198.51.100.20', family: 'IPv4', internal: false }
      ]
    }
  }), /kilka pasujących interfejsów/)
})

test('nie wybiera adresu z interfejsu VPN ani spoza listy', () => {
  assert.throws(() => selectFirebaseTestHttpsHost({
    allowedHosts: '192.0.2.10',
    networkInterfaces: {
      'Firmowy VPN': [
        { address: '192.0.2.10', family: 'IPv4', internal: false }
      ],
      Ethernet: [
        { address: '203.0.113.30', family: 'IPv4', internal: false }
      ]
    }
  }), /Nie znaleziono aktywnego adresu/)
})

import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { buildFirebaseTestHttpsConfig } from '../scripts/firebaseTestHttpsConfig.mjs'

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

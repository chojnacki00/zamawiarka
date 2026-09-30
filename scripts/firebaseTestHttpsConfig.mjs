import { existsSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'

const normalize = value => String(value || '').trim()
const EXCLUDED_INTERFACE_PATTERN = /(?:loopback|vpn|virtual|vethernet|hyper-v|vmware|virtualbox|wsl|docker|tailscale|zerotier|hamachi)/i

const isInsideDirectory = ({ directory, filePath }) => {
  const relativePath = relative(resolve(directory), resolve(filePath))
  return relativePath === '' || (
    !relativePath.startsWith('..') &&
    !isAbsolute(relativePath)
  )
}

const parsePort = value => {
  const port = Number(normalize(value) || 5173)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Port lokalnego HTTPS musi być liczbą od 1 do 65535.')
  }
  return port
}

const parseReachableHost = value => {
  const host = normalize(value)
  if (!host) {
    throw new Error(
      'Brak GASTROMANAGER_TEST_HTTPS_HOST z adresem komputera w sieci Wi-Fi.'
    )
  }
  if (/[/\\\s]/.test(host) || host.includes(':')) {
    throw new Error(
      'GASTROMANAGER_TEST_HTTPS_HOST ma zawierać wyłącznie nazwę hosta albo adres IPv4, bez protokołu i portu.'
    )
  }

  const normalizedHost = host.toLowerCase()
  if (
    normalizedHost === 'localhost' ||
    normalizedHost === '0.0.0.0' ||
    normalizedHost === '127.0.0.1' ||
    normalizedHost.endsWith('.localhost')
  ) {
    throw new Error(
      'Adres lokalnego HTTPS musi być osiągalny z telefonu; localhost i adresy zwrotne są niedozwolone.'
    )
  }

  let parsed
  try {
    parsed = new URL(`https://${host}`)
  } catch {
    throw new Error('Nieprawidłowy host lokalnego HTTPS.')
  }
  if (parsed.hostname.toLowerCase() !== normalizedHost || parsed.pathname !== '/') {
    throw new Error('Nieprawidłowy host lokalnego HTTPS.')
  }
  return host
}

const parseAllowedHosts = value => Array.from(new Set(
  normalize(value)
    .split(/[;,\s]+/)
    .map(host => host.trim())
    .filter(Boolean)
    .map(parseReachableHost)
))

const isIpv4Family = family => family === 'IPv4' || family === 4

export const selectFirebaseTestHttpsHost = ({
  explicitHost,
  allowedHosts,
  networkInterfaces = {}
} = {}) => {
  if (normalize(explicitHost)) {
    return Object.freeze({
      host: parseReachableHost(explicitHost),
      source: 'explicit',
      interfaceName: null
    })
  }

  const expectedHosts = parseAllowedHosts(allowedHosts)
  if (!expectedHosts.length) {
    throw new Error(
      'Brak hosta lokalnego HTTPS. Ustaw jawnie GASTROMANAGER_TEST_HTTPS_HOST albo listę GASTROMANAGER_TEST_HTTPS_HOSTS.'
    )
  }

  const expectedHostSet = new Set(expectedHosts)
  const matches = []

  Object.entries(networkInterfaces || {}).forEach(([interfaceName, entries]) => {
    if (EXCLUDED_INTERFACE_PATTERN.test(interfaceName)) return

    ;(entries || []).forEach(entry => {
      const address = normalize(entry?.address)
      if (
        !entry?.internal &&
        isIpv4Family(entry?.family) &&
        expectedHostSet.has(address)
      ) {
        matches.push({ host: address, interfaceName })
      }
    })
  })

  if (!matches.length) {
    throw new Error(
      `Nie znaleziono aktywnego adresu lokalnego HTTPS. Oczekiwane adresy: ${expectedHosts.join(', ')}. Sprawdź sieć albo wybierz host jawnie.`
    )
  }

  if (matches.length > 1) {
    const descriptions = matches
      .map(match => `${match.interfaceName}: ${match.host}`)
      .join(', ')
    throw new Error(
      `Znaleziono kilka pasujących interfejsów (${descriptions}). Wybierz host jawnie, aby nie uruchomić aplikacji pod niewłaściwym adresem.`
    )
  }

  return Object.freeze({
    ...matches[0],
    source: 'automatic'
  })
}

const resolveSecretFile = ({
  environment,
  variable,
  label,
  cwd,
  fileExists
}) => {
  const filePath = normalize(environment[variable])
  if (!filePath) throw new Error(`Brak ${variable} (${label}).`)
  if (!isAbsolute(filePath)) {
    throw new Error(`${variable} musi wskazywać bezwzględną ścieżkę poza repozytorium.`)
  }
  if (isInsideDirectory({ directory: cwd, filePath })) {
    throw new Error(`${label} musi znajdować się poza katalogiem repozytorium.`)
  }
  if (!fileExists(filePath)) {
    throw new Error(`Nie znaleziono pliku: ${label}.`)
  }
  return filePath
}

export const buildFirebaseTestHttpsConfig = ({
  environment = {},
  cwd = process.cwd(),
  fileExists = existsSync,
  networkInterfaces = {}
} = {}) => {
  const hostSelection = selectFirebaseTestHttpsHost({
    explicitHost: environment.GASTROMANAGER_TEST_HTTPS_HOST,
    allowedHosts: environment.GASTROMANAGER_TEST_HTTPS_HOSTS,
    networkInterfaces
  })
  const host = hostSelection.host
  const port = parsePort(environment.GASTROMANAGER_TEST_HTTPS_PORT)
  const certPath = resolveSecretFile({
    environment,
    variable: 'GASTROMANAGER_TEST_HTTPS_CERT',
    label: 'certyfikatu HTTPS',
    cwd,
    fileExists
  })
  const keyPath = resolveSecretFile({
    environment,
    variable: 'GASTROMANAGER_TEST_HTTPS_KEY',
    label: 'klucza prywatnego HTTPS',
    cwd,
    fileExists
  })
  if (resolve(certPath) === resolve(keyPath)) {
    throw new Error('Certyfikat HTTPS i klucz prywatny muszą być oddzielnymi plikami.')
  }

  return Object.freeze({
    host,
    hostSelection,
    port,
    certPath,
    keyPath,
    publicAppUrl: new URL(`https://${host}:${port}`).origin
  })
}

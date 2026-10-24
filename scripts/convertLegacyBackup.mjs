import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  ZAMAWIARKA_STATE_FIELDS,
  createBackupFile,
  createModule,
  encodeFirestoreValue,
  validateBackupFile
} = require('../functions/backupDomain.js')

const sourcePath = process.argv[2] ? resolve(process.argv[2]) : null
if (!sourcePath) {
  console.error(
    'Użycie: node scripts/convertLegacyBackup.mjs <stara-kopia.json> [nowa-kopia.json]'
  )
  process.exit(1)
}

const outputPath = process.argv[3]
  ? resolve(process.argv[3])
  : join(
      dirname(sourcePath),
      `${basename(sourcePath, extname(sourcePath))}.v2.json`
    )

if (sourcePath === outputPath) {
  console.error('Plik wynikowy nie może być tym samym plikiem co oryginał.')
  process.exit(1)
}

const legacy = JSON.parse(await readFile(sourcePath, 'utf8'))
const legacyProducts = legacy?.collections?.towary
if (!Array.isArray(legacyProducts)) {
  throw new Error('Stara kopia nie zawiera collections.towary.')
}
if (!legacy?.state || typeof legacy.state !== 'object' || Array.isArray(legacy.state)) {
  throw new Error('Stara kopia nie zawiera prawidłowego obiektu state.')
}

const settings = Object.fromEntries(
  ZAMAWIARKA_STATE_FIELDS
    .filter(field => Object.hasOwn(legacy.state, field))
    .map(field => [field, encodeFirestoreValue(legacy.state[field])])
)
const productIds = new Set()
const products = legacyProducts.map((item, index) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`Towar ${index + 1} ma nieprawidłowy format.`)
  }
  if (item.id === null || item.id === undefined || String(item.id).trim() === '') {
    throw new Error(`Towar ${index + 1} nie ma identyfikatora.`)
  }
  const id = String(item.id)
  if (productIds.has(id)) throw new Error(`Powtórzony identyfikator towaru „${id}”.`)
  productIds.add(id)
  const { id: ignoredId, ...data } = item
  return { id, data: encodeFirestoreValue(data) }
})

const converted = createBackupFile({
  restaurantId: String(legacy?.restaurantId || 'legacy-not-used-as-target'),
  projectId: null,
  exportedAt: new Date().toISOString(),
  createdBy: 'legacy-products-settings-converter',
  modules: {
    zamawiarkaSettings: createModule({
      key: 'zamawiarkaSettings',
      sourceCollection: 'legacy:state:selected-fields',
      records: [{ id: 'state', data: settings }]
    }),
    products: createModule({
      key: 'products',
      sourceCollection: 'legacy:collections.towary',
      records: products
    })
  }
})

validateBackupFile(converted)
await writeFile(outputPath, `${JSON.stringify(converted, null, 2)}\n`, {
  encoding: 'utf8',
  flag: 'wx'
})
console.log(`Utworzono nową kopię: ${outputPath}`)
console.log(`Towary: ${products.length}; ustawienia: ${Object.keys(settings).length}.`)
console.log('Koszyk i Rentowność menu zostały celowo pominięte.')

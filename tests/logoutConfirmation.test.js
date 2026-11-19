import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('wylogowanie używa dostępnego modala aplikacji zamiast systemowego confirm', async () => {
  const component = await readSource('src/components/common/AppConfirmationDialog.vue')
  assert.match(component, /role="alertdialog"/)
  assert.match(component, /aria-modal="true"/)
  assert.match(component, /@keydown\.esc\.prevent="cancel"/)

  for (const path of [
    'src/views/AccountAccessView.vue',
    'src/views/HomeView.vue',
    'src/views/PlatformAdminView.vue'
  ]) {
    const source = await readSource(path)
    assert.match(source, /AppConfirmationDialog/)
    assert.doesNotMatch(source, /window\.confirm\(/)
  }
})

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'

const execFileAsync = promisify(execFile)
const chromeCandidates = process.platform === 'win32'
  ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    ]
  : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']

const findBrowser = async () => {
  for (const candidate of chromeCandidates) {
    try { await access(candidate); return candidate } catch {}
  }
  return ''
}

const extractComponentStyle = source => {
  const match = source.match(/<style scoped>([\s\S]*?)<\/style>/u)
  if (!match) throw new Error('Nie znaleziono stylu badanego widoku.')
  return match[1]
}

const fixture = ({ componentStyle, historyStyle, width }) => `<!doctype html>
<html lang="pl"><head><meta charset="utf-8"><style>
* { box-sizing: border-box; }
html, body { margin: 0; font-family: Arial, sans-serif; }
.viewport { width: ${width}px; padding: 20px; overflow-x: auto; background: #f5f5f7; }
.history-content { width: min(100%, 760px); margin: 0 auto; }
.history-panel { width: 100%; }
${componentStyle}
${historyStyle}
</style></head><body>
<div class="viewport"><main class="history-content"><section class="history-panel history-filter">
  <div class="history-filter-grid">
    <div class="work-time-date-time-row">
      <label><span>Data od</span><input type="date" value="2026-12-12"></label>
      <label><span>Godzina od</span><input type="text" inputmode="numeric" value="08:30"></label>
    </div>
    <div class="work-time-date-time-row">
      <label><span>Data do</span><input type="date" value="2026-12-31"></label>
      <label><span>Godzina do</span><input type="text" inputmode="numeric" value="23:59"></label>
    </div>
  </div>
  <button class="history-apply" type="button">Zastosuj</button>
</section></main></div><pre id="result"></pre>
<script>
const labels = [...document.querySelectorAll('label')].map(element => element.getBoundingClientRect());
const inputs = [...document.querySelectorAll('input')].map(element => element.getBoundingClientRect());
const rows = [...document.querySelectorAll('.work-time-date-time-row')];
const rowRects = rows.map(element => element.getBoundingClientRect());
const apply = document.querySelector('.history-apply').getBoundingClientRect();
const viewport = document.querySelector('.viewport');
document.querySelector('#result').textContent = JSON.stringify({
  viewportWidth: viewport.clientWidth,
  viewportScrollWidth: viewport.scrollWidth,
  rowWidths: rows.map(row => ({ client: row.clientWidth, scroll: row.scrollWidth })),
  labelTopDelta: Math.abs(labels[0].top - labels[1].top),
  labelBottomDelta: Math.abs(labels[0].bottom - labels[1].bottom),
  inputTopDelta: Math.abs(inputs[0].top - inputs[1].top),
  inputBottomDelta: Math.abs(inputs[0].bottom - inputs[1].bottom),
  horizontalGaps: [inputs[1].left - inputs[0].right, inputs[3].left - inputs[2].right],
  rowGap: rowRects[1].top - rowRects[0].bottom,
  applyGap: apply.top - rowRects[1].bottom,
  dateWidth: inputs[0].width,
  timeWidth: inputs[1].width,
  inputHeights: inputs.map(input => input.height)
});
</script></body></html>`

const readLayout = async ({ browser, directory, htmlPath, width }) => {
  const { stdout } = await execFileAsync(browser, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--user-data-dir=${join(directory, `profile-${width}`)}`,
    '--window-size=1100,800', '--dump-dom', pathToFileURL(htmlPath).href
  ], { maxBuffer: 4 * 1024 * 1024 })
  const match = stdout.match(/<pre id="result">([^<]+)<\/pre>/u)
  if (!match) throw new Error(`Przeglądarka nie zwróciła pomiaru dla ${width} px.`)
  return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
}

test('formularze edycji, korekty i dodawania obecności używają wspólnego układu', async () => {
  const [registrationSource, historySource, currentSource, editorSource] = await Promise.all([
    readFile(new URL('../src/views/CzasPracyRejestracjaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyHistoriaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyAktualnieView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/workTime/WorkTimeEntryEditor.vue', import.meta.url), 'utf8')
  ])
  assert.match(registrationSource, /<WorkTimeEntryEditor\b/u)
  assert.match(historySource, /<WorkTimeEntryEditor\b/u)
  assert.match(currentSource, /<WorkTimeEntryEditor\b/u)
  assert.equal((editorSource.match(/<WorkTimeDateTimeRow\b/gu) || []).length, 2)
  assert.equal((historySource.match(/<WorkTimeDateTimeRow\b/gu) || []).length, 4)
  assert.match(editorSource, /date-label="Data od"\s+time-label="Godzina od"/u)
  assert.match(editorSource, /date-label="Data do"\s+time-label="Godzina do"/u)
})

test('pola daty i godziny mają rzeczywisty odstęp i równe wysokości przy 320, 360, 375 i 1024 px', async context => {
  const browser = await findBrowser()
  if (!browser) return context.skip('Brak lokalnej przeglądarki Chromium do pomiaru układu.')
  const directory = await mkdtemp(join(tmpdir(), 'gm-work-time-layout-'))
  try {
    const [componentSource, historySource] = await Promise.all([
      readFile(new URL('../src/components/workTime/WorkTimeDateTimeRow.vue', import.meta.url), 'utf8'),
      readFile(new URL('../src/views/CzasPracyHistoriaView.vue', import.meta.url), 'utf8')
    ])
    const componentStyle = extractComponentStyle(componentSource)
    const historyStyle = extractComponentStyle(historySource)
    for (const width of [320, 360, 375, 1024]) {
      const htmlPath = join(directory, `layout-${width}.html`)
      await writeFile(htmlPath, fixture({ componentStyle, historyStyle, width }), 'utf8')
      let layout
      try {
        layout = await readLayout({ browser, directory, htmlPath, width })
      } catch (error) {
        if (error?.code === 'EACCES' || error?.code === 'EPERM') return context.skip('Środowisko testowe nie zezwala na uruchomienie lokalnej przeglądarki.')
        throw error
      }
      assert.equal(layout.viewportWidth, width)
      assert.ok(layout.viewportScrollWidth <= width, `Poziome przepełnienie przy ${width} px.`)
      for (const row of layout.rowWidths) assert.ok(row.scroll <= row.client, `Wiersz przepełnia się przy ${width} px.`)
      assert.ok(layout.labelTopDelta < 0.5)
      assert.ok(layout.labelBottomDelta < 0.5)
      assert.ok(layout.inputTopDelta < 0.5)
      assert.ok(layout.inputBottomDelta < 0.5)
      for (const gap of layout.horizontalGaps) assert.ok(gap >= (width <= 340 ? 8 : 10), `Za mały odstęp między datą i godziną przy ${width} px.`)
      assert.ok(layout.rowGap >= 10, `Za mały odstęp między wierszami przy ${width} px.`)
      assert.ok(layout.applyGap >= 12, `Za mały odstęp przed przyciskiem przy ${width} px.`)
      for (const height of layout.inputHeights) assert.equal(height, 46)
      assert.ok(layout.dateWidth > layout.timeWidth)
      assert.ok(layout.timeWidth >= (width <= 340 ? 92 : 96))
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

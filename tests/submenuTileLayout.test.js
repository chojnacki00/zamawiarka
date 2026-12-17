import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'

const execFileAsync = promisify(execFile)
const browserCandidates = process.platform === 'win32'
  ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    ]
  : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']

const findBrowser = async () => {
  for (const candidate of browserCandidates) {
    try { await access(candidate); return candidate } catch {}
  }
  return ''
}

const fixture = ({ globalStyle, width, height, count }) => `<!doctype html>
<html lang="pl"><head><meta charset="utf-8"><style>
* { box-sizing: border-box; }
html, body { margin: 0; font-family: Arial, sans-serif; }
${globalStyle}
.fixture { width:${width}px; height:${height}px; padding:20px; background:#f5f5f7; }
.fixture .screen-with-topbar { height:100%; }
.fixture .scroll-area { padding-bottom:24px; }
#result { position:fixed; top:0; left:0; margin:0; }
</style></head><body><section class="fixture"><main class="screen-with-topbar">
<header class="zamawiarka-menu-topbar"><button class="zamawiarka-menu-back">←</button><h1 class="zamawiarka-menu-title">Menu</h1></header>
<div id="grid" class="zamawiarka-menu-grid-ios scroll-area">
${Array.from({ length: count }, (_, index) => `<button class="ios-menu-tile"><span class="ios-menu-icon">${index + 1}</span><strong>Pozycja ${index + 1}</strong><small>Opis pozycji w menu</small></button>`).join('')}
</div></main></section><pre id="result"></pre><script>
const grid = document.querySelector('#grid');
const tiles = [...document.querySelectorAll('.ios-menu-tile')];
const before = tiles.map(tile => tile.getBoundingClientRect());
grid.scrollTop = grid.scrollHeight;
document.querySelector('#result').textContent = JSON.stringify({
  tileHeights: before.map(rect => rect.height),
  tileWidths: before.map(rect => rect.width),
  gridClientHeight: grid.clientHeight,
  gridScrollHeight: grid.scrollHeight,
  gridClientWidth: grid.clientWidth,
  gridScrollWidth: grid.scrollWidth,
  scrollTop: grid.scrollTop,
  freeSpaceBelowTiles: grid.getBoundingClientRect().bottom - before.at(-1).bottom
});
</script></body></html>`

const measure = async ({ browser, directory, globalStyle, width, height, count }) => {
  const htmlPath = join(directory, `menu-${width}-${height}-${count}.html`)
  await writeFile(htmlPath, fixture({ globalStyle, width, height, count }), 'utf8')
  const { stdout } = await execFileAsync(browser, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--user-data-dir=${join(directory, `profile-${width}-${height}-${count}`)}`,
    '--window-size=1200,1000', '--dump-dom', pathToFileURL(htmlPath).href
  ], { maxBuffer: 8 * 1024 * 1024 })
  const match = stdout.match(/<pre id="result">([^<]+)<\/pre>/u)
  assert.ok(match, `Brak pomiaru dla ${width}×${height}, ${count} kafelków.`)
  return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
}

test('kafelki podmenu nie rozciągają się zależnie od liczby ani wysokości ekranu', async context => {
  const browser = await findBrowser()
  if (!browser) return context.skip('Brak lokalnej przeglądarki Chromium do pomiaru kafelków.')
  const globalStyle = await readFile(new URL('../src/global.css', import.meta.url), 'utf8')
  const directory = await mkdtemp(join(tmpdir(), 'gm-submenu-layout-'))
  try {
    for (const width of [320, 375, 1024]) {
      const measurements = []
      for (const height of [568, 900]) {
        for (const count of [2, 8]) {
          let result
          try {
            result = await measure({ browser, directory, globalStyle, width, height, count })
          } catch (error) {
            if (error?.code === 'EACCES' || error?.code === 'EPERM') return context.skip('Środowisko nie zezwala na uruchomienie Chromium.')
            throw error
          }
          measurements.push({ height, count, result })
          assert.ok(result.gridScrollWidth <= result.gridClientWidth, `Poziome przepełnienie menu przy ${width}px.`)
          for (const tileHeight of result.tileHeights) {
            assert.ok(tileHeight >= 150 && tileHeight <= 180, `Wysokość kafelka ${tileHeight}px przy ${width}×${height}, liczba: ${count}.`)
          }
          for (const tileWidth of result.tileWidths) assert.ok(tileWidth > 0)
          if (count === 2) assert.ok(result.freeSpaceBelowTiles > 0, `Brak wolnej przestrzeni pod małym menu przy ${width}×${height}.`)
          if (count === 8 && result.gridScrollHeight > result.gridClientHeight) assert.ok(result.scrollTop > 0)
        }
      }
      const referenceHeight = measurements[0].result.tileHeights[0]
      for (const measurement of measurements) {
        assert.ok(
          Math.abs(measurement.result.tileHeights[0] - referenceHeight) < 0.5,
          `Kafelki zmieniły wysokość z ${referenceHeight}px na ${measurement.result.tileHeights[0]}px przy ${width}px, wysokość ekranu ${measurement.height}, liczba ${measurement.count}.`
        )
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

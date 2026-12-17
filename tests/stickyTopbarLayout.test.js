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

const appStyle = source => source.match(/<style>([\s\S]*?)<\/style>/u)?.[1] || ''

const fixture = ({ globalStyle, homeStyle }) => `<!doctype html>
<html lang="pl"><head><meta charset="utf-8"><style>
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; }
${globalStyle}
${homeStyle}
.fixture-app { width: 100%; height: 100dvh; padding: 20px; background: #f5f5f7; }
.fixture-long { height: 1300px; background: linear-gradient(#fff, #dbeafe); }
.fixture-table { width: 900px; height: 80px; background: #e2e8f0; }
.fixture-table-wrap { width: 100%; overflow-x: auto; }
.fixture-home-long { width: 100%; height: 1300px; flex: 0 0 1300px; }
#result { position: fixed; inset: 0 auto auto 0; margin: 0; }
</style></head><body>
<section id="standard" class="fixture-app">
  <main class="screen-with-topbar">
    <header class="zamawiarka-menu-topbar"><button class="zamawiarka-menu-back">←</button><h1 class="zamawiarka-menu-title">Widok</h1></header>
    <div class="scroll-area" id="standard-scroll"><div class="fixture-table-wrap" id="table-wrap"><div class="fixture-table"></div></div><div class="fixture-long"></div></div>
  </main>
</section>
<section id="home" class="fixture-app" hidden>
  <div class="home-screen-ios"><header class="home-header-ios"><h1>GastroManager</h1><p>Konto</p></header><div class="home-content-ios" id="home-scroll"><div class="fixture-home-long"></div></div></div>
</section>
<pre id="result"></pre>
<script>
const header = document.querySelector('#standard .zamawiarka-menu-topbar');
const scroll = document.querySelector('#standard-scroll');
const tableWrap = document.querySelector('#table-wrap');
const initialTop = header.getBoundingClientRect().top;
scroll.scrollTop = 500;
tableWrap.scrollLeft = 300;
const standard = {
  initialTop,
  finalTop: header.getBoundingClientRect().top,
  contentScrollTop: scroll.scrollTop,
  horizontalScrollLeft: tableWrap.scrollLeft,
  horizontalClientWidth: tableWrap.clientWidth,
  horizontalScrollWidth: tableWrap.scrollWidth,
  documentScrollWidth: document.documentElement.scrollWidth,
  viewportWidth: document.documentElement.clientWidth,
  headerBackground: getComputedStyle(header).backgroundColor,
  headerZIndex: Number(getComputedStyle(header).zIndex)
};
document.querySelector('#standard').hidden = true;
document.querySelector('#home').hidden = false;
const homeHeader = document.querySelector('.home-header-ios');
const homeScroll = document.querySelector('#home-scroll');
const homeInitialTop = homeHeader.getBoundingClientRect().top;
homeScroll.scrollTop = 500;
const home = {
  initialTop: homeInitialTop,
  finalTop: homeHeader.getBoundingClientRect().top,
  contentScrollTop: homeScroll.scrollTop,
  screenClientHeight: document.querySelector('.home-screen-ios').clientHeight,
  screenScrollHeight: document.querySelector('.home-screen-ios').scrollHeight,
  bodyScrollHeight: document.body.scrollHeight,
  viewportHeight: document.documentElement.clientHeight,
  headerBackground: getComputedStyle(homeHeader).backgroundColor
};
document.querySelector('#result').textContent = JSON.stringify({ standard, home });
</script></body></html>`

test('topbar i nagłówek menu pozostają nieruchome, a treść zachowuje własne przewijanie', async context => {
  const browser = await findBrowser()
  if (!browser) return context.skip('Brak lokalnej przeglądarki Chromium do pomiaru układu.')
  const [globalStyle, appSource] = await Promise.all([
    readFile(new URL('../src/global.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/App.vue', import.meta.url), 'utf8')
  ])
  const directory = await mkdtemp(join(tmpdir(), 'gm-sticky-topbar-'))
  try {
    for (const width of [320, 375, 1024]) {
      const htmlPath = join(directory, `topbar-${width}.html`)
      await writeFile(htmlPath, fixture({ globalStyle, homeStyle: appStyle(appSource) }), 'utf8')
      let stdout
      try {
        ({ stdout } = await execFileAsync(browser, [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
          `--user-data-dir=${join(directory, `profile-${width}`)}`,
          `--window-size=${width},720`, '--dump-dom', pathToFileURL(htmlPath).href
        ], { maxBuffer: 8 * 1024 * 1024 }))
      } catch (error) {
        if (error?.code === 'EACCES' || error?.code === 'EPERM') return context.skip('Środowisko nie zezwala na uruchomienie Chromium.')
        throw error
      }
      const match = stdout.match(/<pre id="result">([^<]+)<\/pre>/u)
      assert.ok(match, `Brak pomiaru dla ${width} px.`)
      const result = JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
      assert.ok(Math.abs(result.standard.initialTop - result.standard.finalTop) < 0.5)
      assert.ok(result.standard.contentScrollTop > 0)
      if (result.standard.horizontalScrollWidth > result.standard.horizontalClientWidth) {
        assert.ok(result.standard.horizontalScrollLeft > 0)
      }
      assert.ok(result.standard.documentScrollWidth <= result.standard.viewportWidth)
      assert.notEqual(result.standard.headerBackground, 'rgba(0, 0, 0, 0)')
      assert.ok(result.standard.headerZIndex >= 20)
      assert.ok(Math.abs(result.home.initialTop - result.home.finalTop) < 0.5)
      assert.ok(result.home.contentScrollTop > 0)
      assert.equal(result.home.screenScrollHeight, result.home.screenClientHeight)
      assert.ok(result.home.bodyScrollHeight <= result.home.viewportHeight)
      assert.notEqual(result.home.headerBackground, 'rgba(0, 0, 0, 0)')
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

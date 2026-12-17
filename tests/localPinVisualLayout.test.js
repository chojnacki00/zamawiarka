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

const extractStyle = source => {
  const match = source.match(/<style scoped>([\s\S]*?)<\/style>/u)
  if (!match) throw new Error('Nie znaleziono stylu ekranu PIN.')
  return match[1]
}

const modeClasses = mode => mode === 'work-time'
  ? { screen: 'work-time-pin-screen', card: 'work-time-pin-mode', mark: 'work-time-clock-mark' }
  : mode === 'qr'
    ? { screen: 'qr-pin-screen', card: 'qr-pin-mode', mark: 'qr-code-mark' }
    : { screen: '', card: '', mark: '' }

const modeTitle = mode => mode === 'work-time'
  ? 'Wpisz PIN, aby zarejestrować wejście lub wyjście'
  : mode === 'qr'
    ? 'Wpisz PIN, aby wyświetlić kod QR'
    : 'Wpisz 4-cyfrowy PIN'

const fixture = ({ style, width, mode }) => {
  const classes = modeClasses(mode)
  const icon = mode === 'work-time'
    ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"></circle><path d="M12 7v5l3 2"></path></svg>'
    : mode === 'qr'
      ? '<svg viewBox="0 0 24 24"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"></path><path d="M14 14h2v2h-2zM18 14h2v4h-2zM14 18h4v2h-4zM18 18h2v2h-2z"></path></svg>'
      : '<span>GM</span>'
  const titleClass = mode === 'default' ? '' : 'pin-mode-title'
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}html,body{margin:0}.viewport{width:${width}px;height:620px;overflow:auto;font-family:Arial,sans-serif}${style}
</style></head><body><div class="viewport"><main class="pin-lock-screen ${classes.screen}"><section class="pin-lock-card ${classes.card}">
<div class="brand-mark ${classes.mark}">${icon}</div><p class="app-name">GastroManager</p><h1 class="${titleClass}">${modeTitle(mode)}</h1>
<div class="pin-dots"><span class="filled"></span><span></span><span></span><span></span></div><p class="pin-message">PIN działa tylko na tym urządzeniu.</p>
<div class="pin-keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(number => `<button class="pin-key">${number}</button>`).join('')}<button class="pin-key pin-key-secondary">⌫</button><button class="pin-key">0</button><button class="pin-key pin-key-submit">➜</button></div>
</section></main></div><pre id="result"></pre><script>
const viewport=document.querySelector('.viewport');const screen=document.querySelector('.pin-lock-screen');const mark=document.querySelector('.brand-mark');const title=document.querySelector('h1');const keypad=document.querySelector('.pin-keypad');const key=document.querySelector('.pin-key');const screenRect=screen.getBoundingClientRect();const keypadRect=keypad.getBoundingClientRect();const markRect=mark.getBoundingClientRect();document.querySelector('#result').textContent=JSON.stringify({viewportWidth:viewport.clientWidth,viewportScrollWidth:viewport.scrollWidth,screenScrollWidth:screen.scrollWidth,screenClientWidth:screen.clientWidth,keypadWidth:keypadRect.width,keypadLeft:keypadRect.left,keypadRight:keypadRect.right,screenLeft:screenRect.left,screenRight:screenRect.right,keyWidth:key.getBoundingClientRect().width,keyHeight:key.getBoundingClientRect().height,markWidth:markRect.width,markHeight:markRect.height,titleFontSize:parseFloat(getComputedStyle(title).fontSize),screenBackground:getComputedStyle(screen).backgroundImage,keyBackground:getComputedStyle(key).backgroundColor});
</script></body></html>`
}

const readLayout = async ({ browser, directory, htmlPath, width, mode }) => {
  const { stdout } = await execFileAsync(browser, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--user-data-dir=${join(directory, `profile-${width}-${mode}`)}`,
    '--window-size=1200,620', '--dump-dom', pathToFileURL(htmlPath).href
  ], { maxBuffer: 4 * 1024 * 1024 })
  const match = stdout.match(/<pre id="result">([^<]+)<\/pre>/u)
  if (!match) throw new Error(`Brak pomiaru układu ${mode} dla ${width} px.`)
  return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
}

test('tryby rejestracji i QR zachowują klawiaturę oraz mieszczą większe ikony przy 320 i 375 px', async context => {
  const browser = await findBrowser()
  if (!browser) return context.skip('Brak lokalnej przeglądarki Chromium do pomiaru ekranów PIN.')
  const directory = await mkdtemp(join(tmpdir(), 'gm-local-pin-visual-'))
  try {
    const source = await readFile(new URL('../src/views/LocalPinLockView.vue', import.meta.url), 'utf8')
    const style = extractStyle(source)
    for (const width of [320, 375]) {
      const layouts = {}
      for (const mode of ['default', 'work-time', 'qr']) {
        const htmlPath = join(directory, `${mode}-${width}.html`)
        await writeFile(htmlPath, fixture({ style, width, mode }), 'utf8')
        layouts[mode] = await readLayout({ browser, directory, htmlPath, width, mode })
      }
      for (const layout of Object.values(layouts)) {
        assert.equal(layout.viewportWidth, width)
        assert.ok(layout.viewportScrollWidth <= width, `Poziome przepełnienie ekranu PIN przy ${width} px.`)
        assert.ok(layout.screenScrollWidth <= layout.screenClientWidth)
        assert.ok(layout.keypadLeft >= layout.screenLeft)
        assert.ok(layout.keypadRight <= layout.screenRight)
      }
      assert.equal(layouts['work-time'].keypadWidth, layouts.default.keypadWidth)
      assert.equal(layouts.qr.keypadWidth, layouts.default.keypadWidth)
      assert.equal(layouts['work-time'].keyHeight, layouts.default.keyHeight)
      assert.equal(layouts.qr.keyHeight, layouts.default.keyHeight)
      assert.ok(layouts['work-time'].markWidth >= layouts.default.markWidth * 1.7)
      assert.equal(layouts['work-time'].markWidth, layouts.qr.markWidth)
      assert.equal(layouts['work-time'].markHeight, layouts.qr.markHeight)
      assert.ok(layouts['work-time'].titleFontSize < layouts.default.titleFontSize)
      assert.equal(layouts['work-time'].titleFontSize, layouts.qr.titleFontSize)
      assert.notEqual(layouts['work-time'].screenBackground, layouts.qr.screenBackground)
      assert.notEqual(layouts['work-time'].keyBackground, layouts.qr.keyBackground)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

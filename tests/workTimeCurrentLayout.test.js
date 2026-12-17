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
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    ]
  : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']

const findBrowser = async () => {
  for (const candidate of chromeCandidates) {
    try { await access(candidate); return candidate } catch {}
  }
  return ''
}

const extractStyle = source => {
  const match = source.match(/<style scoped>([\s\S]*?)<\/style>/u)
  if (!match) throw new Error('Nie znaleziono stylu widoku Start/Stop.')
  return match[1]
}

const fixture = (style, dialogStyle, badgeStyle, width) => `<!doctype html>
<html lang="pl"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}html,body{margin:0;font-family:Arial,sans-serif}.viewport{width:${width}px;height:620px;overflow-x:auto}.screen-with-topbar{height:620px;display:flex;flex-direction:column;overflow:hidden}.zamawiarka-menu-topbar{min-height:64px;display:flex;align-items:center;padding:10px 14px;border-bottom:1px solid #ddd}.zamawiarka-menu-title{margin:auto;font-size:20px}.spacer{height:900px}
${style}
${dialogStyle}
${badgeStyle}
.confirmation-overlay{right:auto!important;width:${width}px!important}
</style></head><body><div class="viewport"><main class="screen-with-topbar work-time-screen">
<div class="zamawiarka-menu-topbar registration-topbar"><button>←</button><h1 class="zamawiarka-menu-title">START/STOP</h1></div>
<div class="work-time-content"><section class="work-time-card"><button class="work-time-action-circle start" type="button">START</button></section><button class="work-time-current-button">Aktualnie w pracy (4)</button><div class="spacer"></div></div>
</main><div class="confirmation-overlay"><section class="confirmation-card"><div class="work-time-confirm-action is-start">START</div><p>Potwierdzenie</p></section></div></div><pre id="result"></pre><script>
const viewport=document.querySelector('.viewport');const topbar=document.querySelector('.registration-topbar');const content=document.querySelector('.work-time-content');const circle=document.querySelector('.work-time-action-circle');const badge=document.querySelector('.work-time-confirm-action');const overlay=document.querySelector('.confirmation-overlay');const before=topbar.getBoundingClientRect();content.scrollTop=500;const after=topbar.getBoundingClientRect();const circleStyle=getComputedStyle(circle);const badgeRect=badge.getBoundingClientRect();document.querySelector('#result').textContent=JSON.stringify({viewportWidth:viewport.clientWidth,viewportScrollWidth:viewport.scrollWidth,contentClientHeight:content.clientHeight,contentScrollHeight:content.scrollHeight,contentOverflowY:getComputedStyle(content).overflowY,topBefore:before.top,topAfter:after.top,topbarPosition:getComputedStyle(topbar).position,topbarBackground:getComputedStyle(topbar).backgroundColor,circleWidth:circle.getBoundingClientRect().width,circleHeight:circle.getBoundingClientRect().height,circleBorderWidth:circleStyle.borderTopWidth,circleBackground:circleStyle.backgroundColor,badgeWidth:badgeRect.width,badgeHeight:badgeRect.height,badgeRight:badgeRect.right,overlayPosition:getComputedStyle(overlay).position,overlayZIndex:Number(getComputedStyle(overlay).zIndex)});
</script></body></html>`

const readLayout = async ({ browser, directory, htmlPath, width }) => {
  const { stdout } = await execFileAsync(browser, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--user-data-dir=${join(directory, `profile-${width}`)}`,
    '--window-size=1200,800', '--dump-dom', pathToFileURL(htmlPath).href
  ], { maxBuffer: 4 * 1024 * 1024 })
  const match = stdout.match(/<pre id="result">([^<]+)<\/pre>/u)
  if (!match) throw new Error(`Brak pomiaru układu dla ${width} px.`)
  return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
}

test('Start/Stop ma lokalnie przewijaną treść i nieruchomy topbar przy 320, 375 px oraz na komputerze', async context => {
  const browser = await findBrowser()
  if (!browser) return context.skip('Brak lokalnej przeglądarki Chromium do pomiaru układu.')
  const directory = await mkdtemp(join(tmpdir(), 'gm-work-time-current-layout-'))
  try {
    const [source, dialogSource, badgeSource] = await Promise.all([
      readFile(new URL('../src/views/CzasPracyRejestracjaView.vue', import.meta.url), 'utf8'),
      readFile(new URL('../src/components/common/AppConfirmationDialog.vue', import.meta.url), 'utf8'),
      readFile(new URL('../src/components/workTime/WorkTimeActionBadge.vue', import.meta.url), 'utf8')
    ])
    const style = extractStyle(source)
    const dialogStyle = extractStyle(dialogSource)
    const badgeStyle = extractStyle(badgeSource)
    for (const width of [320, 375, 1024]) {
      const htmlPath = join(directory, `layout-${width}.html`)
      await writeFile(htmlPath, fixture(style, dialogStyle, badgeStyle, width), 'utf8')
      let layout
      try { layout = await readLayout({ browser, directory, htmlPath, width }) } catch (error) {
        if (error?.code === 'EACCES' || error?.code === 'EPERM') return context.skip('Środowisko nie zezwala na uruchomienie lokalnej przeglądarki.')
        throw error
      }
      assert.equal(layout.viewportWidth, width)
      assert.ok(layout.viewportScrollWidth <= width, `Poziome przepełnienie przy ${width} px.`)
      assert.ok(layout.contentScrollHeight > layout.contentClientHeight)
      assert.equal(layout.contentOverflowY, 'auto')
      assert.equal(layout.topbarPosition, 'sticky')
      assert.ok(Math.abs(layout.topBefore - layout.topAfter) < 0.5)
      assert.notEqual(layout.topbarBackground, 'rgba(0, 0, 0, 0)')
      assert.ok(Math.abs(layout.circleWidth - layout.circleHeight) < 0.5)
      assert.equal(layout.circleBorderWidth, '8px')
      assert.equal(layout.circleBackground, 'rgb(255, 255, 255)')
      assert.ok(Math.abs(layout.badgeWidth - layout.badgeHeight) < 0.5)
      assert.ok(layout.badgeWidth <= width - 32)
      assert.ok(layout.badgeRight <= width)
      assert.equal(layout.overlayPosition, 'fixed')
      assert.ok(layout.overlayZIndex >= 6000)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

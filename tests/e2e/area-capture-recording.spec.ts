import {readFile} from 'node:fs/promises'
import {expect, test} from './fixture'

test.use({initialTool:'home'})
test.skip(process.platform !== 'win32', 'Checks Windows native window composition on the interactive runner')

test('a Windows area recording retains the desktop pixels inside its visible outline', async ({desktop}) => {
  const {app, page, profile} = desktop
  await app.evaluate(({dialog}, folder) => {
    dialog.showOpenDialog = async () => ({canceled:false, filePaths:[folder]})
  }, profile)
  await page.evaluate(async () => {
    const capture = window.workrailAreaCapture!
    await capture.chooseFolder()
    await capture.update({format:'gif', cursor:true}, true)
    // Cover Home with a known color, keeping the capture session and IPC real.
    const target = document.createElement('div')
    target.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgb(32,160,224);pointer-events:none'
    document.body.append(target)
  })
  await page.evaluate(() => window.workrailAreaCapture!.dispatch('record'))
  const selector = () => app.windows().find(win => win.url().endsWith('/area-capture.html'))
  await expect.poll(() => Boolean(selector())).toBe(true)
  const overlay = selector()!
  await expect(overlay.locator('body.select #cancel')).toBeVisible()
  await expect.poll(() => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().some(
    w => w.isVisible() && w.webContents.getURL().endsWith('/area-capture.html'),
  ))).toBe(true)
  const origin = await app.evaluate(({BrowserWindow}) => {
    const all = BrowserWindow.getAllWindows()
    const home = all.find(w => w.webContents.getURL().endsWith('/index.html'))!.getContentBounds()
    const selector = all.find(w => w.isVisible() && w.webContents.getURL().endsWith('/area-capture.html'))!.getContentBounds()
    return {x:Math.round(home.x + home.width / 2 - selector.x), y:Math.round(home.y + home.height / 2 - selector.y)}
  })
  await overlay.mouse.move(origin.x, origin.y)
  await overlay.mouse.down()
  await overlay.mouse.move(origin.x + 120, origin.y + 80)
  await overlay.mouse.up()
  await overlay.locator('#start').click()

  const state = () => page.evaluate(() => window.workrailAreaCapture!.read())
  await expect.poll(async () => (await state()).phase, {timeout:15000}).toBe('recording')
  const centerCovered = await app.evaluate(({BaseWindow, BrowserWindow}) => {
    const main = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/index.html'))!
    const home = main.getContentBounds()
    const x = Math.round(home.x + home.width / 2) + 60
    const y = Math.round(home.y + home.height / 2) + 40
    return BaseWindow.getAllWindows().some(w => {
      if (w === main || !w.isVisible()) return false
      const rect = w.getBounds()
      return rect.x <= x && x < rect.x + rect.width && rect.y <= y && y < rect.y + rect.height
    })
  })
  expect(centerCovered).toBe(false)
  await page.evaluate(() => window.workrailAreaCapture!.dispatch('record'))
  await expect.poll(async () => (await state()).result?.status).toBe('saved')
  const file = (await state()).result!.file!
  const rgb = await page.evaluate(async bytes => {
    const frame = await createImageBitmap(new Blob([Uint8Array.from(bytes)], {type:'image/gif'}))
    const canvas = document.createElement('canvas')
    canvas.width = frame.width
    canvas.height = frame.height
    const context = canvas.getContext('2d')!
    context.drawImage(frame, 0, 0)
    frame.close()
    return [...context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data].slice(0,3)
  }, [...await readFile(file)])
  // GIF palette quantization and display color conversion can shift individual channels.
  expect(rgb.every((channel, i) => Math.abs(channel - [32,160,224][i]) < 20), String(rgb)).toBe(true)
})

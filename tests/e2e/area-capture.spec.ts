import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { expect, test } from './fixture'

test.use({ initialTool: 'home' })

function captureWidget(page: Page) {
  return page.locator('.home-tile[data-widget="capture"]')
}

async function widgetBounds(page: Page, id: string) {
  return page.locator(`.home-tile[data-widget="${id}"]`).evaluate(element => {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    return { left, right, top, bottom }
  })
}

test('aligns capture and FileRail with the summary cards at each Home breakpoint', async ({ desktop: { page } }) => {
  const capture = captureWidget(page)
  await expect(capture.getByRole('button', { name: '영역 녹화', exact: true })).toBeVisible()
  await expect(capture.getByRole('button', { name: '스크린샷', exact: true })).toBeVisible()

  await page.setViewportSize({ width: 1850, height: 1000 })
  await expect(capture.getByRole('button', { name: '캡처 설정', exact: true })).toBeEnabled()
  await mkdir('artifacts/help-assets', { recursive: true })
  await capture.getByRole('region', { name: '영역 캡처' }).screenshot({ path: 'artifacts/help-assets/home-area-capture.png' })

  await page.setViewportSize({ width: 1160, height: 900 })
  const [record, file, status, node, post] = await Promise.all(
    ['capture', 'file', 'sharing', 'node', 'post'].map(id => widgetBounds(page, id)),
  )
  expect(record.left).toBeCloseTo(status.left, 0)
  expect(record.right).toBeCloseTo(status.right, 0)
  expect(file.left).toBeCloseTo(node.left, 0)
  expect(file.right).toBeCloseTo(post.right, 0)
  expect(record.top).toBeCloseTo(file.top, 0)
  expect(record.top).toBeGreaterThanOrEqual(status.bottom)

  for (const width of [1159, 620]) {
    await page.setViewportSize({ width, height: 900 })
    const [left, right] = await Promise.all(['capture', 'file'].map(id => widgetBounds(page, id)))
    expect(left.top).toBeCloseTo(right.top, 0)
    expect(left.right).toBeLessThan(right.left)
    expect(left.right - left.left).toBeCloseTo(right.right - right.left, 0)
  }

  await page.setViewportSize({ width: 619, height: 900 })
  const [top, bottom] = await Promise.all(['capture', 'file'].map(id => widgetBounds(page, id)))
  expect(top.left).toBeCloseTo(bottom.left, 0)
  expect(top.right).toBeCloseTo(bottom.right, 0)
  expect(bottom.top).toBeGreaterThanOrEqual(top.bottom)
})

test('discards unconfirmed capture settings and restores the saved folder, format and quality on restart', async ({ desktop }) => {
  async function openSettings() {
    await captureWidget(desktop.page).getByRole('button', { name: '캡처 설정', exact: true }).click()
    return desktop.page.getByRole('dialog', { name: '캡처 설정', exact: true })
  }

  const folder = join(desktop.profile, 'Screenshots')
  await mkdir(folder)
  const pictures = await desktop.app.evaluate(({ app, dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    return app.getPath('pictures')
  }, folder)

  const draft = await openSettings()
  await expect(draft.getByText(join(pictures, 'Screenshots'), { exact: true })).toBeVisible()
  await draft.getByRole('button', { name: '폴더 선택', exact: true }).click()
  await expect(draft.getByText(folder, { exact: true })).toBeVisible()
  await draft.getByRole('radio', { name: 'GIF', exact: true }).click()
  await draft.getByRole('button', { name: '취소', exact: true }).click()

  const settings = await openSettings()
  await expect(settings.getByText(join(pictures, 'Screenshots'), { exact: true })).toBeVisible()
  await expect(settings.getByRole('radio', { name: 'MP4', exact: true })).toBeChecked()
  await settings.getByRole('button', { name: '폴더 선택', exact: true }).click()
  await expect(settings.getByText(folder, { exact: true })).toBeVisible()
  await settings.getByRole('radio', { name: 'GIF', exact: true }).click()
  await expect(settings.getByRole('radio', { name: 'GIF', exact: true })).toBeChecked()
  await expect(settings.getByRole('radio', { name: '표준', exact: true })).toBeChecked()
  await settings.getByRole('radio', { name: '작게', exact: true }).click()
  await expect(settings.getByRole('radio', { name: '작게', exact: true })).toBeChecked()
  await settings.getByRole('button', { name: '저장', exact: true }).click()
  await expect(settings).toBeHidden()

  await desktop.restart()
  const persisted = await openSettings()
  await expect(persisted.getByText(folder, { exact: true })).toBeVisible()
  await expect(persisted.getByRole('radio', { name: 'GIF', exact: true })).toBeChecked()
  await expect(persisted.getByRole('radio', { name: '작게', exact: true })).toBeChecked()
})

test('aligns shortcuts and fits screenshot choices in all four languages', async ({ desktop: { page } }) => {
  const cdp = await page.context().newCDPSession(page)
  const languages = [
    ['ko', '캡처 설정'], ['en', 'Capture settings'], ['ja', 'キャプチャ設定'], ['zh-CN', '捕获设置'],
  ] as const
  for (const [locale, title] of languages) {
    await page.evaluate(locale => window.workrailLocale!.save(locale), locale)
    await captureWidget(page).getByRole('button', { name: title }).click()
    const dialog = page.getByRole('dialog', { name: title })
    const output = dialog.getByRole('combobox')
    for (const [width, deviceScaleFactor] of [[800, 1], [360, 1.5]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 640, deviceScaleFactor, mobile: false })
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(deviceScaleFactor)
      const [record, screenshot] = await dialog.getByRole('textbox').evaluateAll(inputs =>
        inputs.map(input => {
          const { left, right } = input.getBoundingClientRect()
          return { left, right }
        }),
      )
      expect(record).toEqual(screenshot)
      expect(record.left).toBeGreaterThanOrEqual(0)
      expect(record.right).toBeLessThanOrEqual(width)
      expect((await output.boundingBox())!.width).toBeCloseTo(record.right - record.left, 0)
      await output.click()
      const options = dialog.getByRole('option')
      await expect(options).toHaveCount(3)
      for (const option of await options.all()) {
        await expect(option).toBeInViewport({ ratio: 1 })
        const fits = await option.evaluate(el => {
          const label = el.querySelector('[data-slot="select-item-indicator"] + span')!
          const range = document.createRange()
          range.selectNodeContents(label)
          const text = range.getBoundingClientRect()
          const bounds = el.getBoundingClientRect()
          return text.left >= bounds.left && text.right <= bounds.right && bounds.height >= 30
        })
        expect(fits).toBe(true)
      }
      await options.last().click()
      expect(await output.locator('[data-slot="select-value"]').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await cdp.send('Emulation.clearDeviceMetricsOverride')
  }
  await cdp.detach()
})

test('cancels a Home screenshot from the selector and releases the shared capture session', async ({ desktop }) => {
  const { app, page } = desktop
  const selector = () => app.windows().find(window => window.url().endsWith('/area-capture.html'))
  await expect.poll(() => Boolean(selector())).toBe(true)
  const overlay = selector()!
  const selectorId = await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()
    .find(win => win.webContents.getURL().endsWith('/area-capture.html'))!.id)
  const selectorVisible = () => app.evaluate(({BrowserWindow}, id) => BrowserWindow.fromId(id)?.isVisible(), selectorId)
  await expect(overlay.locator('body.select #start')).toHaveText('녹화 시작')
  expect(await selectorVisible()).toBe(false)
  await captureWidget(page).getByRole('button', { name: '스크린샷', exact: true }).click()
  await expect.poll(selectorVisible).toBe(true)
  await expect(overlay.locator('#start')).toBeHidden()
  await expect(overlay.locator('body.select #cancel')).toBeVisible()
  await overlay.keyboard.press('Escape')
  await expect.poll(selectorVisible).toBe(false)
  await expect.poll(() => page.evaluate(async () => {
    const state = await window.workrailAreaCapture!.read()
    return { phase: state.phase, result: state.result }
  })).toEqual({ phase: 'idle', result: null })
  await captureWidget(page).getByRole('button', {name:'영역 녹화', exact:true}).click()
  await expect.poll(selectorVisible).toBe(true)
  await expect(overlay.locator('#start')).toBeDisabled()
  await overlay.mouse.move(120, 145)
  await overlay.mouse.down()
  await overlay.mouse.move(310, 280)
  await overlay.mouse.up()
  await expect(overlay.locator('#start')).toBeEnabled()
  await expect(overlay.locator('#selection')).toHaveCSS('width', '190px')
  await overlay.keyboard.press('Escape')
  await expect.poll(selectorVisible).toBe(false)
})

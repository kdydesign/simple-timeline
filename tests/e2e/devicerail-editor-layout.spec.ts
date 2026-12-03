import { expect, test } from './fixture'

test.use({initialTool: 'home'})

test('keeps service controls aligned and the editor actions reachable as the service list grows', async ({desktop: {page}}) => {
  await page.setViewportSize({width: 1100, height: 760})
  await page.getByRole('navigation', {name: 'WorkRail 도구'}).getByRole('button', {name: 'DeviceRail', exact: true}).click()
  await page.getByRole('button', {name: '장비 등록', exact: true}).click()
  const dialog = page.getByRole('dialog', {name: '장비 등록'})
  const add = dialog.getByRole('button', {name: '서비스 추가'})
  await add.click()
  const first = dialog.getByRole('group', {name: '서비스 1', exact: true})
  const name = first.getByRole('textbox', {name: '서비스 이름'})
  await expect(name).toBeFocused()
  const controls = [name, first.getByRole('combobox'), first.getByRole('textbox', {name: '제품 포트'}),
    first.getByRole('switch'), first.getByRole('button', {name: '서비스 1 제거'})]
  const rects = await Promise.all(controls.map(control => control.boundingBox()))
  for (const [index, rect] of rects.entries()) {
    expect(rect).toBeTruthy()
    expect(Math.abs(rect!.y + rect!.height / 2 - (rects[0]!.y + rects[0]!.height / 2))).toBeLessThan(2)
    if (index < 3) {
      expect(rect!.y).toBe(rects[0]!.y)
      expect(rect!.height).toBe(rects[0]!.height)
    }
    if (index > 0) expect(rect!.x).toBeGreaterThanOrEqual(rects[index - 1]!.x + rects[index - 1]!.width)
  }
  await expect(controls[4].locator('svg')).toBeVisible()
  const list = dialog.locator('.device-service-grid')
  expect(await list.evaluate(el => el.scrollHeight)).toBe(await list.evaluate(el => el.clientHeight))
  for (let i = 1; i < 9; i++) await add.click()
  const last = dialog.getByRole('group', {name: '서비스 9', exact: true})
  await expect(last.getByRole('textbox', {name: '서비스 이름'})).toBeFocused()
  await expect(dialog.getByText('제품 포트 / 상태 URL', {exact: true})).toBeInViewport()
  await expect(last).toBeInViewport({ratio: 1})
  await expect(first).not.toBeInViewport()
  await page.setViewportSize({width: 440, height: 420})
  await last.getByRole('button', {name: '서비스 9 제거'}).scrollIntoViewIfNeeded()
  for (const heading of ['서비스 이름', '검사 방식', '제품 포트 / 상태 URL', '이상 알림', '제거']) {
    await expect(dialog.getByText(heading, {exact: true})).toBeInViewport({ratio: 1})
  }
  expect(await dialog.evaluate(element => [element, ...element.querySelectorAll('.device-dialog-body, .device-service-grid')]
    .every(part => part.scrollWidth <= part.clientWidth))).toBe(true)
  await expect(dialog.getByRole('heading', {name: '장비 등록'})).toBeInViewport({ratio: 1})
  await expect(dialog.getByRole('button', {name: '저장', exact: true})).toBeInViewport({ratio: 1})
  await last.getByRole('button', {name: '서비스 9 제거'}).click()
  await expect(last).toHaveCount(0)
})

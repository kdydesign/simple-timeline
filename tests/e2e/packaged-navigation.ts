import { expect, type Page } from '@playwright/test'

/** New WorkRail opens Home; legacy migration fixtures still open Planrail. */
export async function openPackagedPlanrail(page: Page) {
  // The installed package follows Windows on a fresh VM. Select Korean for the
  // Korean accessibility assertions, through the production preference capability.
  // Legacy executables predate this preference and already use Korean.
  await page.waitForLoadState('domcontentloaded')
  await page.evaluate(async () => {
    const api = window.workrailLocale
    if (api && (await api.read()).locale !== 'ko') await api.save('ko')
  })
  await page.getByRole('button', { name: '프로젝트 추가', exact: true, includeHidden: true }).waitFor({ state: 'attached' })
  const dock = page.getByRole('navigation', { name: 'WorkRail 도구' })
  if (await dock.count()) await dock.getByRole('button', { name: 'PlanRail', exact: true }).click()
  await expect(page.getByRole('button', { name: '프로젝트 추가', exact: true })).toBeVisible()
}

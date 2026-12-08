import { _electron } from 'playwright';
import type { TestInfo } from '@playwright/test';
import { openPlanrail, type Desktop } from './fixture';
import { mkdtemp, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { createTestAppCleanup } from './electron-cleanup';
const require = createRequire(resolve('package.json'));

export async function launchMember(info: TestInfo, fault='sharing'): Promise<Desktop & { restart(mode?: 'terminate'): Promise<void>; dispose(): Promise<void> }> {
  const profile = await mkdtemp(join(tmpdir(), 'simple-timeline-member-'));
  const launch = async () => {
    const began = Date.now(), env = {...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const app = await _electron.launch({chromiumSandbox: true, executablePath: require('electron'), args: [resolve('artifacts/test-app/main/index.cjs')], env: {...env, SIMPLE_TIMELINE_TEST_PROFILE: profile, SIMPLE_TIMELINE_TEST_FAULT: fault, SIMPLE_TIMELINE_TEST_SEED: 'single'}});
    app.process().stderr?.on('data', chunk => void appendFile(info.outputPath('member-electron.log'), chunk));
    const page = await app.firstWindow();
    await openPlanrail(page);
    return {app,page,stopApp:createTestAppCleanup(app),launchMs:Date.now()-began,launchedAt:began};
  };
  const desktop = {...await launch(), profile, async restart(mode?: 'terminate') {
    if (mode === 'terminate') await desktop.stopApp();
    else await desktop.app.close();
    Object.assign(desktop, await launch());
  }, async dispose() {
    await desktop.stopApp();
    await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }};
  return desktop;
}
export async function settings(d: Desktop) {
  // Inspector evaluation can interrupt a synchronous SQLite query. Queue the
  // tray action on the normal event loop instead of re-entering that query.
  await d.app.evaluate(() => new Promise<void>((resolve, reject) => {
    setImmediate(() => {
      try { (globalThis as any).desktopController.openSharingSettings(); resolve(); }
      catch (error) { reject(error); }
    });
  }));
  return d.page.getByRole('dialog',{name:'PlanRail 공유 설정',exact:true});
}
export async function commonSettings(d:Desktop) {
  await d.page.getByRole('button',{name:'설정',exact:true}).click()
  return d.page.getByRole('dialog',{name:'공통 설정',exact:true})
}
export const sharingState = (d: Desktop) => d.page.evaluate(async () => {
  const r = await window.timelineSharing!.getState();
  if (!r.ok) throw Error(r.error.message);
  return r.data;
});
export const snapshot = (d: Desktop) => d.page.evaluate(async () => {
  const r = await window.simpleTimeline.getSnapshot();
  if (!r.ok) throw Error(r.error.message);
  return r.data;
});

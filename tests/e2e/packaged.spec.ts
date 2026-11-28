import {openPackagedPlanrail} from './packaged-navigation'
import { runNsis, userProgramsDirectory } from './packaged-installer'
import { probeNetwork } from "./network-probe";
import { migrations } from "../../src/main/db/migrations";
import { test, expect } from "@playwright/test";
import { _electron, type ElectronApplication, type Page } from "playwright";
import { execFileSync } from "node:child_process";
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  stat,
  rm,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { release, arch } from "node:os";
const ps = (args: string[]) =>
  execFileSync("pwsh.exe", ["-NoProfile", "-NonInteractive", ...args], {
    encoding: "utf8",
    timeout: 30000,
  }).trim();
const releaseInfo = (installer: string) => JSON.parse(ps([
  "-File", resolve("scripts/testing/windows-release-info.ps1"), "-Installer", installer,
]));
function expectRegistration(system: {
  userInstalls: {PSChildName: string; DisplayVersion: string}[];
  installLocation: string | null;
  machineInstallCount: number;
}, version: string, directory: string) {
  expect(system.userInstalls).toHaveLength(1);
  expect(system.userInstalls[0].PSChildName).toBe("6545ffc5-62cd-55bc-a62b-49835abcaf5b");
  expect(system.userInstalls[0].DisplayVersion).toBe(version);
  expect(system.installLocation?.toLowerCase()).toBe(directory.toLowerCase());
  expect(basename(system.installLocation ?? "")).toBe(basename(directory));
  expect(system.machineInstallCount).toBe(0);
}
async function waitUntil(condition: () => Promise<boolean>) {
  await expect.poll(condition, { timeout: 30000 }).toBe(true);
}
test("real production package installs, works offline, updates and retains DB after uninstall", async ({}, info) => {
  if (
    process.platform !== "win32" ||
    arch() !== "x64" ||
    process.env.GITHUB_ACTIONS !== "true" ||
    process.env.RUNNER_ENVIRONMENT !== "github-hosted"
  )
    throw Error(
      "Use a fresh disposable GitHub-hosted Windows VM, never an ordinary user profile",
    );
  const appData = ps([
      "-Command",
      "[Environment]::GetFolderPath('ApplicationData')",
    ]),
    profile = join(appData, "SimpleTimeline");
  if (existsSync(profile))
    throw Error("Refusing to touch an existing production profile");
  const programs = userProgramsDirectory(),
    installDir = join(programs, "Planrail"),
    freshDir = join(programs, "Workrail"),
    legacyDir = join(process.env.RUNNER_TEMP!, "SimpleTimeline-legacy-" + Date.now()),
    legacyInstalled = join(legacyDir, "Simple Timeline.exe"),
    db = join(profile, "data/timeline.sqlite3");
  if (existsSync(installDir) || existsSync(freshDir))
    throw Error("Refusing to touch an existing Windows installation directory");
  const base = JSON.parse(
      await readFile("release/release-manifest.json", "utf8"),
    ),
    update = JSON.parse(
      await readFile("artifacts/windows-update/release-manifest.json", "utf8"),
    );
  const legacy = JSON.parse(await readFile("artifacts/windows-legacy/release-manifest.json", "utf8"));
  const initial = releaseInfo(resolve("release", base.installer));
  if (initial.installLocation || initial.userInstalls.length || initial.machineInstallCount)
    throw Error("Refusing to touch an existing Windows installation registration");
  expect(legacy.version).toBe("0.2.1");
  expect(legacy.sourceSha).toBe("5c41982ee23e1f0f76f1aa0875c5361bd94a865b");
  const installed = join(installDir, "Planrail.exe"),
    rules: { name: string; exe: string }[] = [],
    evidence: Record<string, unknown> = {
      legacySourceSha: legacy.sourceSha,
      legacyInstallerSha256: legacy.sha256,
      legacyVersion: legacy.version,
      sourceSha: base.sourceSha,
      version: base.version,
      updateVersion: update.version,
      arch: arch(),
      osRelease: release(),
      platform: process.platform,
      profile,
      installerSha256: base.sha256,
      updateInstallerSha256: update.sha256,
      installed: false,
      offline: false,
      updated: false,
      uninstallPreserved: false,
      reinstalled: false,
    };
  await mkdir(info.outputDir, { recursive: true });
  let app: ElectronApplication | null = null;
  const launch = async (exe: string, version: string, scale?: number) => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (p): p is [string, string] => typeof p[1] === "string",
      ),
    );
    delete env.ELECTRON_RUN_AS_NODE;
    // The real entry must ignore these test/development variables; no product override is introduced.
    env.SIMPLE_TIMELINE_TEST_PROFILE = join(
      process.env.RUNNER_TEMP!,
      "must-not-be-used",
    );
    env.ELECTRON_RENDERER_URL = "http://127.0.0.1:1";
    env.NODE_ENV = "development";
    const instance = await _electron.launch({
      chromiumSandbox: true,
      executablePath: exe,
      args: scale ? [`--force-device-scale-factor=${scale}`] : [],
      env,
      timeout: 30000,
    });
    app = instance;
    const page = await instance.firstWindow();
    if (scale) {
      await expect(page.getByRole('navigation', {name:'WorkRail 도구'}).getByRole('button', {name:'Home', exact:true})).toHaveAttribute('aria-current', 'page');
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(scale);
    }
    await openPackagedPlanrail(page);
    await expect(
      page.getByRole("button", { name: "프로젝트 추가", exact: true }),
    ).toBeEnabled();
    const actual = await instance.evaluate(({ app }) => ({
      packaged: app.isPackaged,
      version: app.getVersion(),
      profile: app.getPath("userData"),
      appPath: app.getAppPath(),
      modules: process.versions.modules,
    }));
    expect(actual.packaged).toBe(true);
    expect(actual.version).toBe(version);
    expect(actual.profile.toLowerCase()).toBe(profile.toLowerCase());
    expect(actual.modules).toBe("150");
    expect(page.url()).toMatch(/^file:/);
    expect(page.url()).toContain("app.asar");
    evidence.runtime = actual;
    return page;
  };
  const close = async () => {
    if (app) {
      await app.close();
      app = null;
    }
  };
  const canConnect = async () =>
    app!.evaluate(probeNetwork, "https://example.com");
  const offline = async (exe: string) => {
    expect(await canConnect()).toBe(true);
    const name = "SimpleTimeline-offline-" + Date.now();
    ps([
      "-File",
      resolve("scripts/testing/windows-offline.ps1"),
      "-Program",
      exe,
      "-Action",
      "Add",
      "-RuleName",
      name,
    ]);
    rules.push({ name, exe });
    await app!.evaluate(({ session }) =>
      session.defaultSession.closeAllConnections(),
    );
    expect(await canConnect()).toBe(false);
  };
  const snapshot = async (page: Page) => {
    const result = await page.evaluate(() =>
      window.simpleTimeline.getSnapshot(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw Error("Packaged DB unavailable");
    return result.data;
  };
  try {
    runNsis(resolve("artifacts/windows-legacy", legacy.installer), ["/S", "/D=" + legacyDir]);
    await waitUntil(async () => existsSync(legacyInstalled));
    let page = await launch(legacyInstalled, legacy.version);
    await page
      .getByRole("button", { name: "프로젝트 추가", exact: true })
      .click();
    await page
      .getByLabel("프로젝트 이름", { exact: true })
      .fill("1.1.1 핫픽스");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    for (const [name, start, end] of [
      ["개발", "2026-11-11", "2026-12-11"],
      ["QA", "2026-12-12", "2026-12-17"],
      ["운영 배포", "2026-12-18", "2026-12-18"],
    ]) {
      await page.locator('[data-focus="schedule-add"]').click();
      await page.getByLabel("일정 이름", { exact: true }).fill(name);
      await page.getByLabel("시작일", { exact: true }).fill(start);
      await page.getByLabel("종료일", { exact: true }).fill(end);
      await page.getByRole("button", { name: "저장", exact: true }).click();
      await expect(
        page.getByRole("button", { name: name + " 편집", exact: true }),
      ).toBeVisible();
    }
    // Preserve legacy light/collapse preferences; the new version migrates theme to dark.

    await page.getByRole('button', { name: '1.1.1 핫픽스 접기', exact: true }).click();
    const preferences = await page.evaluate(() => localStorage.getItem('simple-timeline.preferences.v1'));
    expect(preferences).not.toBeNull();
    const before = await snapshot(page);
    expect(before.schedules).toHaveLength(3);
    await close();
    page = await launch(
      legacyInstalled,
      legacy.version,
    );
    expect(await snapshot(page)).toEqual(before);
    await close();
    runNsis(resolve("release", base.installer), ["/S", "/D=" + installDir]);
    await waitUntil(async () => existsSync(installed));
    await waitUntil(async () => !existsSync(legacyInstalled));
    evidence.legacyUpgradeWithChangedDirectory = true;
    evidence.installed = true;
    const system = releaseInfo(resolve("release", base.installer));
    const verifyStartIcon = async (directory: string, manifest: typeof base, shortcuts: {startMenu: boolean; appId: string; iconLocation: string; target: string}[]) => {
      // Load the ESM inspector with Node's native loader from this CommonJS Playwright suite.
      const { inspectPackage } = await import("../../scripts/testing/packaged-smoke.mjs");
      const inspection = await inspectPackage(directory, {sourceSha: manifest.sourceSha, version: manifest.version});
      const starts = shortcuts.filter(link => link.startMenu);
      expect(starts).toHaveLength(1);
      expect(starts[0].appId).toBe("com.kdydesign.simpletimeline");
      expect(starts[0].target.toLowerCase()).toBe(join(directory, "Planrail.exe").toLowerCase());
      expect(starts[0].iconLocation.replace(/,\s*0$/, "").replace(/^"|"$/g, "").toLowerCase())
        .toBe(join(directory, "resources", inspection.shellIcon.file).toLowerCase());
      expect(starts[0].iconLocation).toMatch(/,\s*0$/);
      return inspection.shellIcon;
    };
    evidence.installedIcon = await verifyStartIcon(installDir, base, system.shortcuts);
    expect(system.installerSignature).toBe("NotSigned");
    expectRegistration(system, base.version, installDir);
    expect(system.shortcuts.length).toBeGreaterThanOrEqual(2);
    for (const shortcut of system.shortcuts) {
      expect(shortcut.name).toBe('WorkRail');
      expect(shortcut.target.toLowerCase()).toBe(installed.toLowerCase());
      // An empty icon location means the shortcut uses its target executable.
      if(!shortcut.startMenu && shortcut.iconLocation)expect(shortcut.iconLocation.replace(/,\s*0$/, '').replace(/^"|"$/g,'').toLowerCase()).toBe(installed.toLowerCase());
    }
    evidence.system = system;
    console.log("Packaged Windows environment: "+JSON.stringify(system));

    page = await launch(installed, base.version, 1.5);
    expect(JSON.parse((await page.evaluate(() => localStorage.getItem('simple-timeline.preferences.v1')))!) ).toEqual({...JSON.parse(preferences!),theme:"dark",dayWidth:28});
    expect(await snapshot(page)).toEqual({...before,schedules:before.schedules.map(s=>({...s,reminder:{daysBefore:2,time:'09:00',start:false,end:false}}))});
    const schemaVersion = (await readFile(db)).readUInt32BE(60);
    expect(schemaVersion).toBe(migrations.at(-1)!.version);
    evidence.schemaVersion = schemaVersion;
    evidence.legacyReminderDefaultsOff = true;
    await offline(installed);
    evidence.offline = true;
    await page.getByLabel("선택 날짜", { exact: true }).fill("2026-12-01");
    await page.getByLabel("선택 날짜", { exact: true }).press("Enter");
    await expect(page.locator("[data-range]")).toHaveText(
      "2026-11-01 — 2026-12-31",
    );
    await page.getByRole("button", { name: "달력", exact: true }).click();
    await expect(page.locator('[data-segment="1"]')).toHaveCount(2);
    await page.locator('[data-segment="2"]').first().click();
    await expect(page.getByLabel("일정 이름", {exact:true})).toHaveValue("QA");
    evidence.homeToPlanrailEditorScale = await page.evaluate(() => window.devicePixelRatio);
    await page
      .getByLabel("일정 이름", { exact: true })
      .fill("QA 오프라인 수정");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button",{name:"변경",exact:true}).click();
    await expect(page.locator('[data-segment="2"]').first()).toContainText(
      "QA 오프라인 수정",
    );
    await page.locator('[data-segment="3"]').click();
    await page.getByRole("button", { name: "삭제", exact: true }).click();
    await page.getByRole("button", { name: "일정 삭제", exact: true }).click();
    await expect(page.locator('[data-segment="3"]')).toHaveCount(0);
    const persisted = await snapshot(page);
    expect(persisted.schedules).toHaveLength(2);
    await page.screenshot({
      path: info.outputPath("installed-offline-calendar.png"),
    });
    await close();
    page = await launch(installed, base.version);
    expect(await snapshot(page)).toEqual(persisted);
    expect(await canConnect()).toBe(false);
    await close();
    // Seed the retained Start link with the previous icon reference and a user description.
    ps(["-Command", [
      "$path=Join-Path ([Environment]::GetFolderPath('Programs')) 'WorkRail.lnk'",
      "$shell=New-Object -ComObject WScript.Shell",
      "$link=$shell.CreateShortcut($path)",
      "$link.IconLocation=$link.TargetPath+',0'",
      "$link.Description='WorkRail upgrade fixture'",
      "$link.Save()",
    ].join(";")]);
    const updatePath = resolve("artifacts/windows-update", update.installer);
    try {
      runNsis(updatePath, ["/S"]);
    } catch (error) {
      // Take this before cleanup. WER may have no event for a silent NSIS exit.
      try {
        const observed = releaseInfo(updatePath);
        const state = {installedExecutable:existsSync(installed), registrations:observed.userInstalls, shortcuts:observed.shortcuts};
        evidence.failedUpgradeState = state;
        console.error("State after failed installer:", JSON.stringify(state));
      } catch (diagnosticError) { console.error("Could not inspect failed installer:", diagnosticError); }
      throw error;
    }
    const upgraded = releaseInfo(resolve("artifacts/windows-update", update.installer));
    expectRegistration(upgraded, update.version, installDir);
    expect(existsSync(freshDir)).toBe(false);
    evidence.legacyDefaultAfterUpdate = upgraded.installLocation;
    evidence.upgradedIcon = await verifyStartIcon(installDir, update, upgraded.shortcuts);
    expect(upgraded.shortcuts.find((link: {startMenu: boolean}) => link.startMenu).description).toBe("WorkRail upgrade fixture");
    page = await launch(installed, update.version);
    expect(await page.evaluate(async () => (await window.timelineWindow!.command("state")).runtimeVersion)).toBe(update.version);
    expect(await snapshot(page)).toEqual(persisted);
    expect(await canConnect()).toBe(false);
    evidence.updated = true;
    await close();
    const hashBefore = createHash("sha256")
        .update(await readFile(db))
        .digest("hex"),
      uninstaller = (await readdir(installDir)).find(
        (s) => s.startsWith("Uninstall") && s.endsWith(".exe"),
      );
    if (!uninstaller) throw Error("Actual NSIS uninstaller missing");
    runNsis(join(installDir, uninstaller), ["/S"]);
    await waitUntil(async () => !existsSync(installed));
    expect(
      createHash("sha256")
        .update(await readFile(db))
        .digest("hex"),
    ).toBe(hashBefore);
    const removedSystem = releaseInfo(updatePath);
    expect(removedSystem.shortcuts).toHaveLength(0);
    expect(removedSystem.userInstalls).toHaveLength(0);
    expect(removedSystem.installLocation).toBeNull();
    evidence.uninstallShortcutsRemoved = true;
    evidence.uninstallPreserved = true;
    const productionInstaller = resolve("release", base.installer);
    runNsis(productionInstaller, ["/S"]);
    const fresh = releaseInfo(productionInstaller);
    expectRegistration(fresh, base.version, freshDir);
    expect(existsSync(installed)).toBe(false);
    evidence.freshDefault = {directory: fresh.installLocation, registrations: fresh.userInstalls, shortcuts: fresh.shortcuts};
    evidence.freshDefaultIcon = await verifyStartIcon(freshDir, base, fresh.shortcuts);
    page = await launch(join(freshDir, "Planrail.exe"), base.version);
    expect(await snapshot(page)).toEqual(persisted);
    evidence.reinstalled = true;
    await close();
    evidence.dbBytes = (await stat(db)).size;
    runNsis(join(freshDir, uninstaller), ["/S"]);
    await waitUntil(async () => !existsSync(join(freshDir, "Planrail.exe")));
    evidence.pass = true;
  } finally {
    await close().catch(() => {});
    for (const r of rules)
      ps([
        "-File",
        resolve("scripts/testing/windows-offline.ps1"),
        "-Program",
        r.exe,
        "-Action",
        "Remove",
        "-RuleName",
        r.name,
      ]);
    await writeFile(
      info.outputPath("windows-validation.json"),
      JSON.stringify(evidence, null, 2) + "\n",
    );
    // This suite created the fresh profile itself on a disposable VM and already verified preservation before cleanup.
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
    await rm(legacyDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    await rm(installDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  }
});

import {tr} from '../../shared/locale'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import type {DeviceCheck, DeviceProbeAxis, NamedDeviceService, DeviceMacro, RailDevice} from '../../shared/device-rail'
import {deviceServiceUrlError} from '../../shared/device-validation'
import {hostError} from '../../shared/termrail-endpoint'
import type {ProbeResult} from './monitor'
import {axisAlertsEnabled, probeAxes, sameProbeTarget} from './probe-target'

type Axis = DeviceProbeAxis

export class DeviceInputError extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DeviceInputError(tr("장비 설정을 확인하세요."))
  return value as Record<string, unknown>
}

function text(value: unknown, label: string, limit: number, required = false): string {
  if (typeof value !== 'string' || value.includes('\0') || value.length > limit || (required && !value.trim())) {
    throw new DeviceInputError(tr("{0} 항목을 확인하세요. 최대 {1}자까지 입력할 수 있습니다.", tr(label), limit))
  }
  return value
}

function port(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65535) {
    throw new DeviceInputError(tr("포트는 1부터 65535 사이의 정수로 입력하세요."))
  }
  return value
}

function check(input: unknown): DeviceCheck {
  const config = object(input)
  if (config.kind === 'none') return {kind:'none'}
  if (config.kind === 'tcp') return {kind:'tcp', port:port(config.port)}
  if (config.kind === 'http') {
    const url = text(config.url, "주소", 8192, true).trim()
    const error = deviceServiceUrlError(url)
    if (error) throw new DeviceInputError(error)
    return {kind:'http', url}
  }
  throw new DeviceInputError(tr("제품 서비스 검사 방식을 확인하세요."))
}

function namedServices(value: Record<string, unknown>, creatingIds: boolean): NamedDeviceService[] {
  if (value.services === undefined) {
    const previous = check(value.service)
    return previous.kind === 'none' ? [] : [{id:'legacy', name:'제품 서비스', check:previous, alertsEnabled:value.alertsEnabled === true}]
  }
  if (!Array.isArray(value.services)) throw new DeviceInputError(tr("제품 서비스 목록을 확인하세요."))
  const ids = new Set<string>()
  const names = new Set<string>()
  return value.services.map(input => {
    const item = object(input)
    const id = text(item.id === undefined ? '' : item.id, "서비스 ID", 128, !creatingIds) || randomUUID()
    if (!id.trim()) throw new DeviceInputError(tr("서비스 ID를 확인하세요."))
    const name = text(item.name, "서비스 이름", 256, true).trim()
    if (ids.has(id) || names.has(name)) throw new DeviceInputError(tr("동일한 제품 서비스가 중복되어 있습니다."))
    ids.add(id)
    names.add(name)
    const target = check(item.check)
    if (target.kind === 'none') throw new DeviceInputError(tr("제품 서비스 검사 방식을 확인하세요."))
    if (item.alertsEnabled !== undefined && typeof item.alertsEnabled !== 'boolean') throw new DeviceInputError(tr("서비스 알림 설정을 확인하세요."))
    return {id, name, check:target, alertsEnabled:item.alertsEnabled === true}
  })
}

export function definition(input: unknown, creatingIds: boolean): RailDevice {
  const value = object(input)
  const host = text(value.host, "호스트", 253, true).trim()
  const invalid = hostError(host)
  if (invalid) throw new DeviceInputError(invalid)
  if (typeof value.favorite !== 'boolean' || !Array.isArray(value.macros)) throw new DeviceInputError(tr("장비 설정을 확인하세요."))
  if (value.alertsEnabled !== undefined && typeof value.alertsEnabled !== 'boolean') throw new DeviceInputError(tr("장비 알림 설정을 확인하세요."))
  const ids = new Set<string>()
  const macros: DeviceMacro[] = value.macros.map(input => {
    const macro = object(input)
    let id = text(macro.id, "매크로 ID", 128, !creatingIds)
    if (!id) id = randomUUID()
    if (ids.has(id)) throw new DeviceInputError(tr("동일한 매크로가 중복되어 있습니다."))
    ids.add(id)
    if (macro.requiresStartup !== undefined && typeof macro.requiresStartup !== 'boolean')
      throw new DeviceInputError(tr("시작 파일 설정을 확인하세요."))
    let startup: DeviceMacro['startup']
    if (macro.startup !== undefined) {
      const ref = object(macro.startup)
      const refId = text(ref.id, "시작 파일 ID", 36, true)
      const name = text(ref.name, "시작 파일명", 255, true)
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(refId) ||
          /[\/\\\r\n]/u.test(name) || macro.requiresStartup) throw new DeviceInputError(tr("시작 파일 설정을 확인하세요."))
      startup = {id:refId, name}
    }
    return {id, name:text(macro.name, "매크로 이름", 256, true).trim(),
      commands:text(macro.commands, "명령", 65536, !startup && !macro.requiresStartup),
      ...(startup ? {startup} : macro.requiresStartup ? {requiresStartup:true} : {})}
  })
  const services = namedServices(value, creatingIds)
  return {
    id:text(value.id, "장비 ID", 128), name:text(value.name, "장비 이름", 256, true).trim(),
    host, port:port(value.port), services, service:services[0]?.check ?? {kind:'none'}, favorite:value.favorite, alertsEnabled:value.alertsEnabled ?? false,
    location:text(value.location, "위치", 512).trim(), description:text(value.description, "설명", 16384), macros,
  }
}

export class DeviceStore {
  private readonly db: DatabaseSync

  constructor(profile: string) {
    mkdirSync(profile, {recursive:true, mode:0o700})
    this.db = new DatabaseSync(join(profile, 'devicerail.sqlite'))
    try {
      this.db.exec('PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 3000; BEGIN IMMEDIATE')
      const version = this.db.prepare('PRAGMA user_version').get()?.user_version
      if (typeof version !== 'number' || version < 0 || version > 4) throw Error(tr("지원하지 않는 DeviceRail 저장 형식입니다."))
      if (version === 0) {
        this.db.exec('CREATE TABLE devices (id TEXT PRIMARY KEY, definition TEXT NOT NULL) STRICT')
      }
      if (version < 4) {
        this.db.exec(`ALTER TABLE devices ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
          UPDATE devices SET position = rowid;
          CREATE INDEX devices_position ON devices(position);
          PRAGMA user_version = 4`)
      }
      if (version < 3) {
        if (version === 2) this.db.exec('ALTER TABLE device_alerts RENAME TO old_device_alerts')
        this.db.exec(`CREATE TABLE device_alerts (
          device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          axis TEXT NOT NULL CHECK (axis = 'ssh' OR axis GLOB 'service:?*'),
          failures INTEGER NOT NULL CHECK (failures IN (1,2)), claim_id TEXT,
          PRIMARY KEY (device_id, axis)
        ) STRICT`)
        const update = this.db.prepare('UPDATE devices SET definition = ? WHERE id = ?')
        for (const device of this.read()) update.run(JSON.stringify(device), device.id)
        if (version === 2) {
          this.db.exec(`INSERT INTO device_alerts (device_id, axis, failures, claim_id)
            SELECT device_id, CASE axis WHEN 'service' THEN 'service:legacy' ELSE axis END, failures, claim_id
            FROM old_device_alerts;
            DROP TABLE old_device_alerts`)
        }
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  read(): RailDevice[] {
    return this.db.prepare('SELECT id, definition FROM devices ORDER BY position').all().map(row => {
      if (typeof row.definition !== 'string') throw Error(tr("저장한 장비를 읽을 수 없습니다."))
      const device = definition(JSON.parse(row.definition), false)
      if (!device.id || device.id !== row.id) throw Error(tr("저장한 장비 ID를 확인할 수 없습니다."))
      return device
    })
  }

  save(input: unknown): RailDevice {
    return this.saveBatch([input])[0]
  }

  saveBatch(inputs: unknown[]): RailDevice[] {
    return this.transaction(() => inputs.map(input => this.write(definition(input, true))))
  }

  private write(device: RailDevice): RailDevice {
    if (device.id) {
      const old = this.db.prepare('SELECT definition FROM devices WHERE id = ?').get(device.id)
      if (typeof old?.definition !== 'string') throw new DeviceInputError(tr("수정할 장비를 찾을 수 없습니다."))
      const previous = definition(JSON.parse(old.definition), false)
      this.db.prepare('UPDATE devices SET definition = ? WHERE id = ?').run(JSON.stringify(device), device.id)
      for (const axis of probeAxes(previous)) {
        if (!axisAlertsEnabled(device, axis) || !sameProbeTarget(previous, device, axis)) this.clearIncident(device.id, axis)
      }
    } else {
      device.id = randomUUID()
      this.db.prepare('INSERT INTO devices (id, definition, position) SELECT ?, ?, COALESCE(MAX(position), 0) + 1 FROM devices')
        .run(device.id, JSON.stringify(device))
    }
    return device
  }

  setFavorite(id: string, favorite: boolean) {
    const result = this.db.prepare("UPDATE devices SET definition = json_set(definition, '$.favorite', json(?)) WHERE id = ?")
      .run(JSON.stringify(favorite), id)
    if (!result.changes) throw new DeviceInputError(tr("수정할 장비를 찾을 수 없습니다."))
  }

  moveDevice(id: string, targetId: string): string[] {
    return this.transaction(() => {
      const rows = this.db.prepare('SELECT id, position FROM devices ORDER BY position').all()
      const ids = rows.map(row => String(row.id))
      const from = ids.indexOf(id)
      const to = ids.indexOf(targetId)
      if (from < 0 || to < 0) throw new DeviceInputError(tr("등록된 장비를 찾을 수 없습니다."))
      if (from === to) return ids

      ids.splice(from, 1)
      ids.splice(to, 0, id)
      const update = this.db.prepare('UPDATE devices SET position = ? WHERE id = ?')
      for (let i = Math.min(from, to); i <= Math.max(from, to); i++) update.run(rows[i].position, ids[i])
      return ids
    })
  }

  recordObservations(deviceId: string, results: Partial<Record<Axis, ProbeResult>>, canNotify: boolean, claimId: string = randomUUID()): Axis[] {
    return this.transaction(() => {
      const row = this.db.prepare('SELECT definition FROM devices WHERE id = ?').get(deviceId)
      const claimed: Axis[] = []
      if (typeof row?.definition !== 'string') return claimed
      const device = definition(JSON.parse(row.definition), false)
      for (const axis of probeAxes(device)) {
        const result = results[axis]
        if (!result || !axisAlertsEnabled(device, axis)) continue
        if (result.ok) {
          this.clearIncident(deviceId, axis)
          continue
        }
        this.db.prepare(`INSERT INTO device_alerts (device_id, axis, failures) VALUES (?, ?, 1)
          ON CONFLICT (device_id, axis) DO UPDATE SET failures = 2 WHERE failures = 1`).run(deviceId, axis)
        if (canNotify) {
          const change = this.db.prepare(`UPDATE device_alerts SET claim_id = ? WHERE device_id = ? AND axis = ?
            AND failures = 2 AND claim_id IS NULL`).run(claimId, deviceId, axis)
          if (change.changes) claimed.push(axis)
        }
      }
      return claimed
    })
  }

  releaseAlertClaim(deviceId: string, claimId: string) {
    this.db.prepare('UPDATE device_alerts SET claim_id = NULL WHERE device_id = ? AND claim_id = ?').run(deviceId, claimId)
  }

  private clearIncident(deviceId: string, axis: Axis) {
    this.db.prepare('DELETE FROM device_alerts WHERE device_id = ? AND axis = ?').run(deviceId, axis)
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  remove(id: string) {
    if (!this.db.prepare('DELETE FROM devices WHERE id = ?').run(id).changes) throw new DeviceInputError(tr("삭제할 장비를 찾을 수 없습니다."))
  }

  close() {
    if (this.db.isOpen) this.db.close()
  }
}

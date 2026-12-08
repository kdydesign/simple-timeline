import {tr} from '../../shared/locale'
import {deviceServices} from '../../shared/device-rail'
import type {DeviceHealth, DeviceObservation, DeviceProbeAxis as Axis, RailDevice} from '../../shared/device-rail'
import {axisAlertsEnabled, probeAxes, sameProbeTarget, serviceForAxis} from './probe-target'
import {get as getHttp} from 'node:http'
import {get as getHttps} from 'node:https'
import {createConnection} from 'node:net'

export interface ProbeResult {
  ok: boolean
  detail: string
}

function failed(error: Error, signal: AbortSignal): ProbeResult {
  const code = (error as NodeJS.ErrnoException).code ?? ''
  let detail = tr("연결에 실패했습니다.")
  if (signal.aborted || code === 'ETIMEDOUT') detail = tr("응답 대기 시간이 초과되었습니다.")
  else if (code === 'ECONNREFUSED') detail = tr("연결이 거부되었습니다.")
  else if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') detail = tr("호스트 이름을 확인할 수 없습니다.")
  else if (/CERT|TLS|SSL|SELF_SIGNED|VERIFY_LEAF|ISSUER/.test(code)) detail = tr("TLS 연결 또는 인증서 검증에 실패했습니다.")
  else if (code === 'ECONNRESET') detail = tr("원격 장비에서 연결을 닫았습니다.")
  return {ok:false, detail}
}

function socketProbe(host: string, port: number, signal: AbortSignal, ssh: boolean): Promise<ProbeResult> {
  return new Promise(resolve => {
    const socket = createConnection({host, port, signal})
    const finish = (result: ProbeResult) => {
      socket.destroy()
      resolve(result)
    }
    socket.on('error', error => finish(failed(error, signal)))
    if (!ssh) {
      socket.once('connect', () => finish({ok:true, detail:tr("TCP 연결 성공")}))
      return
    }

    // An SSH server can emit informational lines before its identification.
    // Stop reading as soon as that identification arrives, before authentication.
    const invalid = {ok:false, detail:tr("SSH 프로토콜 응답을 확인하지 못했습니다.")}
    let pending = ''
    let consumed = 0
    socket.on('data', chunk => {
      pending += chunk.toString('latin1')
      let newline: number
      while ((newline = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, newline).replace(/\r$/, '')
        consumed += newline + 1
        if (consumed > 8192 || line.startsWith('HTTP/')) return finish(invalid)
        if (line.startsWith('SSH-')) {
          const valid = newline + 1 <= 255 && /^SSH-(?:2\.0|1\.99)-[!-~]+(?: [ -~]*)?$/.test(line)
          return finish(valid ? {ok:true, detail:tr("SSH 프로토콜 응답 확인")} : invalid)
        }
        pending = pending.slice(newline + 1)
      }
      if (consumed + pending.length >= 8192) finish(invalid)
    })
    socket.once('end', () => finish(invalid))
  })
}

export function probeSsh(host: string, port: number, signal: AbortSignal) {
  return socketProbe(host, port, signal, true)
}

export function probeTcp(host: string, port: number, signal: AbortSignal) {
  return socketProbe(host, port, signal, false)
}

export function probeHttp(url: string, signal: AbortSignal): Promise<ProbeResult> {
  const get = new URL(url).protocol === 'https:' ? getHttps : getHttp
  return new Promise(resolve => {
    const request = get(url, {signal, agent:false, rejectUnauthorized:true}, response => {
      const code = response.statusCode ?? 0
      const auth = code === 401 ? tr(" · 인증 필요") : code === 403 ? tr(" · 권한 없음") : ''
      resolve({ok:code >= 200 && code < 300, detail:`HTTP ${code}${auth}`})
      response.destroy()
    })
    request.on('error', error => resolve(failed(error, signal)))
    request.on('upgrade', (response, socket) => {
      socket.destroy()
      resolve({ok:false, detail:`HTTP ${response.statusCode}`})
    })
  })
}

function probeAxis(device: RailDevice, axis: Axis, signal: AbortSignal): Promise<ProbeResult> {
  if (axis === 'ssh') return probeSsh(device.host, device.port, signal)
  const check = serviceForAxis(device, axis)?.check
  if (check?.kind === 'tcp') return probeTcp(device.host, check.port, signal)
  if (check?.kind === 'http') return probeHttp(check.url, signal)
  throw Error(tr("제품 서비스 검사가 설정되지 않았습니다."))
}

function initial(unconfigured = false): DeviceObservation {
  return {state:unconfigured ? 'unconfigured' : 'unknown', checking:false, checkedAt:null, lastSuccessAt:null, message:''}
}

type ProbeResults = Partial<Record<Axis, ProbeResult>>
interface AxisCheck {done: Promise<void>; result?: ProbeResult}
type RoundChecks = Partial<Record<Axis, AxisCheck>>
interface MonitorEntry {
  device: RailDevice
  observations: Map<Axis, DeviceObservation>
  round?: {checks: RoundChecks; done: Promise<void>}
}

export class DeviceMonitor {
  private readonly entries = new Map<string, MonitorEntry>()
  private readonly jobs = new Map<DeviceObservation, {controller:AbortController; finish:()=>void}>()
  private readonly waiting = new Map<string, Map<DeviceObservation, ()=>void>>()
  private pumpScheduled = false
  private active = 0
  private suspended = false

  constructor(private readonly changed: ()=>void, private readonly probe = probeAxis,
    private readonly completed?: (device:RailDevice, results:ProbeResults)=>void) {}

  set(device: RailDevice) {
    const axes = probeAxes(device)
    let entry = this.entries.get(device.id)
    if (!entry) {
      entry = {device, observations:new Map(axes.map(axis => [axis, initial()]))}
      this.entries.set(device.id, entry)
      void this.check(entry, axes)
      return
    }

    const previous = entry.device
    entry.device = device
    const checks = {...entry.round?.checks}
    const requested: Axis[] = []
    for (const [axis, observation] of entry.observations) {
      if (!sameProbeTarget(previous, device, axis)) {
        this.cancel(device.id, observation)
        entry.observations.delete(axis)
        delete checks[axis]
      } else if (checks[axis] && axisAlertsEnabled(previous, axis) !== axisAlertsEnabled(device, axis)) {
        checks[axis] = {done:checks[axis].done}
      }
    }
    for (const axis of axes) {
      if (entry.observations.has(axis)) continue
      entry.observations.set(axis, initial())
      requested.push(axis)
    }
    void this.check(entry, requested, checks)
  }

  health(id: string): DeviceHealth {
    const entry = this.entries.get(id)
    if (!entry) throw Error(tr("장비를 찾을 수 없습니다."))
    const configured = deviceServices(entry.device)
    const services = Object.fromEntries(configured.map(({id}) => [id, {...entry.observations.get(`service:${id}`)!}]))
    return {ssh:{...entry.observations.get('ssh')!}, services, service:configured.length ? services[configured[0].id] : initial(true)}
  }

  async refresh(id?: string) {
    const selected = id === undefined ? this.entries.values() : [this.entries.get(id)]
    const pending: Promise<void>[] = []
    for (const entry of selected) {
      if (entry) pending.push(this.check(entry, probeAxes(entry.device)))
    }
    await Promise.all(pending)
  }

  private check(entry: MonitorEntry, requested: readonly Axis[], checks: RoundChecks = {...entry.round?.checks}) {
    if (this.suspended) return Promise.resolve()
    for (const axis of requested) {
      if (!checks[axis]) {
        checks[axis] = this.enqueue(entry.device, axis, entry.observations.get(axis)!)
      }
    }
    const previous = entry.round
    const axes = Object.keys(checks) as Axis[]
    if (previous && Object.keys(previous.checks).length === axes.length &&
        axes.every(axis => previous.checks[axis] === checks[axis])) return previous.done
    if (!axes.length) {
      entry.round = undefined
      return Promise.resolve()
    }

    // Keep even a finished check in this round until its peer settles. Refreshes
    // can join the round and endpoint edits can replace just the affected check.
    const done = Promise.all(axes.map(axis => checks[axis]!.done)).then(() => this.complete(entry, checks))
    entry.round = {checks, done}
    return done
  }

  private complete(entry: MonitorEntry, checks: RoundChecks) {
    if (entry.round?.checks !== checks) return
    entry.round = undefined
    const results: ProbeResults = {}
    for (const axis of probeAxes(entry.device)) {
      const result = checks[axis]?.result
      if (result) results[axis] = result
    }
    if (Object.keys(results).length) this.completed?.(entry.device, results)
  }

  private enqueue(device: RailDevice, axis: Axis, observation: DeviceObservation) {
    const controller = new AbortController()
    let finish!: ()=>void
    const check: AxisCheck = {done:new Promise<void>(resolve => {finish = resolve})}
    this.jobs.set(observation, {controller, finish})
    observation.checking = true
    let queue = this.waiting.get(device.id)
    if (!queue) {
      queue = new Map()
      this.waiting.set(device.id, queue)
    }
    queue.set(observation, async () => {
      this.active++
      try {
        await this.observe(device, axis, observation, controller, check)
      } finally {
        this.active--
        if (this.jobs.get(observation)?.controller === controller) this.jobs.delete(observation)
        finish()
        this.pump()
      }
    })
    this.changed()
    if (!this.pumpScheduled) {
      this.pumpScheduled = true
      // Batch synchronous registrations and refreshes before taking the first eight slots.
      queueMicrotask(() => {
        this.pumpScheduled = false
        this.pump()
      })
    }
    return check
  }

  private pump() {
    while (this.active < 8 && this.waiting.size) {
      const [id, queue] = this.waiting.entries().next().value!
      this.waiting.delete(id)
      const [observation, start] = queue.entries().next().value!
      queue.delete(observation)
      if (queue.size) this.waiting.set(id, queue)
      start()
    }
  }

  private async observe(device: RailDevice, axis: Axis, observation: DeviceObservation, controller: AbortController, check: AxisCheck) {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    let result: ProbeResult
    try {
      result = await this.probe(device, axis, signal)
    } catch {
      result = {ok:false, detail:tr("상태를 확인할 수 없습니다.")}
    }
    if (controller.signal.aborted) return
    const now = Date.now()
    observation.state = result.ok ? 'ok' : 'failed'
    observation.checkedAt = now
    if (result.ok) observation.lastSuccessAt = now
    observation.message = result.detail
    observation.checking = false
    check.result = result
    this.changed()
  }

  private cancel(id:string, observation: DeviceObservation) {
    const job = this.jobs.get(observation)
    if (!job) return
    this.jobs.delete(observation)
    const queue = this.waiting.get(id)
    queue?.delete(observation)
    if (!queue?.size) this.waiting.delete(id)
    observation.checking = false
    job.controller.abort()
    job.finish()
  }

  suspend() {
    this.suspended = true
    for (const entry of this.entries.values()) {
      if (entry.round) this.complete(entry, entry.round.checks)
    }
    if (!this.jobs.size) return
    for (const [id,entry] of this.entries) {
      for (const observation of entry.observations.values()) this.cancel(id, observation)
    }
    this.changed()
  }

  resume() {
    // Some platforms deliver resume without a preceding suspend event.
    this.suspend()
    this.suspended = false
    return this.refresh()
  }

  remove(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    this.entries.delete(id)
    entry.round = undefined
    for (const observation of entry.observations.values()) this.cancel(id, observation)
  }

  close() {
    this.suspend()
    this.entries.clear()
  }
}

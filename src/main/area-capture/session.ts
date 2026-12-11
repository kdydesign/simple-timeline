import type {CaptureAction, CaptureResult, CaptureSettings, CaptureState} from '../../shared/area-capture'
import {openCaptureOutput} from './output'

interface CaptureDevice<Region> {
  select(action: CaptureAction, signal: AbortSignal): Promise<Region | null>
  reveal(): void
  screenshot(region: Region, options: {includeCursor: boolean}, signal: AbortSignal): Promise<Uint8Array>
  record(region: Region, options: Pick<CaptureSettings, 'format' | 'preset'> & {includeCursor:boolean},
    write: (chunk:Uint8Array) => Promise<void>, onStop: () => void, onError: (error:Error) => void,
    signal: AbortSignal): Promise<{stop(): Promise<void>}>
}
const idle: CaptureState = {phase:'idle', action:null, startedAt:null, result:null}
function message(error: unknown) { return error instanceof Error ? error.message : String(error) }
function failed(error: unknown): CaptureResult {
  return {status:'failed', file:null, copied:false, error:message(error)}
}

export class CaptureSession<Region> {
  private state: CaptureState = idle
  private operation?: Promise<void>
  private active?: AbortController
  private requestStop?: () => void
  private closing = false

  constructor(private engine: CaptureDevice<Region>, private settings: () => CaptureSettings,
    private copyPng: (bytes:Uint8Array) => void | Promise<void>, private changed: () => void) {}

  read() { return this.state }
  private set(state: CaptureState) { this.state = state; this.changed() }
  dispatch(action: CaptureAction) {
    if (this.closing) return this.read()
    if (this.state.phase !== 'idle') {
      if (action === 'record' && this.state.phase === 'recording') this.requestStop?.()
      else this.engine.reveal()
      return this.read()
    }
    const controller = new AbortController()
    this.active = controller
    this.set({...idle, phase:'selecting', action})
    this.operation = this.run(action, this.settings(), controller)
    return this.read()
  }

  private async run(action: CaptureAction, settings: CaptureSettings, controller: AbortController) {
    const signal = controller.signal
    let result: CaptureResult | null = null
    try {
      const region = await this.engine.select(action, signal)
      signal.throwIfAborted()
      if (region === null) return
      if (action === 'screenshot') {
        this.set({...this.state, phase:'saving'})
        const bytes = await this.engine.screenshot(region, {includeCursor:settings.cursor}, signal)
        signal.throwIfAborted()
        result = await this.saveScreenshot(bytes, settings)
      } else result = await this.record(region, settings, controller)
    } catch (error) {
      if (!this.closing || !signal.aborted) result = failed(signal.aborted ? signal.reason : error)
    } finally {
      this.requestStop = undefined
      this.active = undefined
      this.set({...idle, result})
    }
  }

  private async saveScreenshot(bytes: Uint8Array, settings: CaptureSettings): Promise<CaptureResult> {
    let file: string | null = null
    let copied = false
    const errors: string[] = []
    if (settings.png !== 'clipboard') {
      try {
        const output = await openCaptureOutput(settings.folder, 'png')
        try { await output.write(bytes); file = await output.commit() }
        finally { await output.discard() }
      } catch (error) { errors.push(message(error)) }
    }
    if (settings.png !== 'file') {
      try { await this.copyPng(bytes); copied = true } catch (error) { errors.push(message(error)) }
    }
    return {file, copied, status:errors.length ? file || copied ? 'partial' : 'failed' : 'saved',
      error:errors.join('\n') || null}
  }

  private async record(region: Region, settings: CaptureSettings, controller: AbortController): Promise<CaptureResult> {
    const signal = controller.signal
    this.set({...this.state, phase:'preparing'})
    const output = await openCaptureOutput(settings.folder, settings.format)
    let resolveStop!: () => void
    const stopped = new Promise<void>(resolve => { resolveStop = resolve })
    const stop = () => {
      if (this.state.phase === 'recording') this.set({...this.state, phase:'saving'})
      resolveStop()
    }
    this.requestStop = stop
    signal.addEventListener('abort', resolveStop, {once:true})
    try {
      signal.throwIfAborted()
      const recording = await this.engine.record(region,
        {format:settings.format, preset:settings.preset, includeCursor:settings.cursor},
        output.write, stop, error => controller.abort(error), signal)
      signal.throwIfAborted()
      this.set({...this.state, phase:'recording', startedAt:Date.now()})
      await stopped
      signal.throwIfAborted()
      if (this.state.phase !== 'saving') this.set({...this.state, phase:'saving'})
      await recording.stop()
      signal.throwIfAborted()
      const file = await output.commit()
      return {file, copied:false, status:'saved', error:null}
    } finally {
      signal.removeEventListener('abort', resolveStop)
      await output.discard()
    }
  }

  async shutdown() {
    this.closing = true
    if (this.state.phase === 'recording') this.requestStop?.()
    // PNG publication already holding native bytes drains independently of the worker signal.
    if (this.state.phase === 'selecting' || this.state.phase === 'preparing' || this.state.action === 'screenshot') this.active?.abort()
    await this.operation
  }
}

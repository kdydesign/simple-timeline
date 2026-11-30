import type { DeviceConsoleEntry, DeviceConsolePage, DeviceMacroRun } from '../../shared/device-rail'

const maxEntries = 1000
const maxCharacters = 128 * 1024

export class DeviceConsoleBuffer {
  private entries: DeviceConsoleEntry[] = []
  private characters = 0
  version = 0

  // Callers supply only publishable output. Never serialize the run, inputs, or credentials.
  write(run: DeviceMacroRun, text = '', error = false) {
    const entry: DeviceConsoleEntry = {
      id: ++this.version, at: Date.now(), runId: run.id, deviceName: run.deviceName,
      macroName: run.macroName, phase: run.phase, text: text.slice(-maxCharacters), error,
    }
    this.entries.push(entry)
    this.characters += entry.text.length
    while (this.entries.length > maxEntries || this.characters > maxCharacters) {
      this.characters -= this.entries.shift()!.text.length
    }
  }

  clear() {
    this.entries = []
    this.characters = 0
    ++this.version
  }

  since(after: number): DeviceConsolePage {
    return {firstId:this.entries[0]?.id ?? this.version + 1, entries:this.entries.filter(entry => entry.id > after)}
  }
}

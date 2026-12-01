export const termWindowChannel = 'termrail:prepare-window'

export const termPasteChannel = 'termrail:paste'

export interface TermWindowBounds {
  x: number
  y: number
  width: number
  height: number
}
export interface TermWindowApi {
  readPaste(frameName: string): Promise<string | null>
  prepare(bounds?: TermWindowBounds): string | null
}

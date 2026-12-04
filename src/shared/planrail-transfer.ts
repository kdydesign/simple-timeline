import type {Result} from './types'

export const planTransferChannel = 'planrail:project-transfer'
export interface PlanImportRow {
  id: string
  name: string
  schedules: number
  status: 'new' | 'existing' | 'unavailable'
}
export interface PlanImportPreview { token: string; rows: PlanImportRow[] }
export interface PlanTransferApi {
  exportProjects(ids: string[]): Promise<Result<boolean>>
  pickImport(): Promise<Result<PlanImportPreview | null>>
  applyImport(token: string, ids: string[]): Promise<Result<number>>
  cancelImport(token: string): Promise<Result<null>>
}

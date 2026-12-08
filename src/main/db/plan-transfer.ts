import {tr} from '../../shared/locale'
import {randomUUID, createHash} from 'node:crypto'
import {DomainValidationError} from '../../domain/error'
import {normalizeName, normalizeColor} from '../../domain/normalize'
import {parseBusinessDate, inclusiveDays} from '../../domain/date'
import {normalizeReminder} from '../../domain/reminder'
import type {PlanImportRow} from '../../shared/planrail-transfer'
import type {ReminderSettings, TimelineSnapshot} from '../../shared/types'
import {changeTransaction} from './sharing/changes'
import type {DatabaseHandle, Repository} from './repository'

interface FileSchedule {id:string; name:string; startDate:string; endDate:string; reminder:ReminderSettings}
interface FileProject {id:string; name:string; color:string; schedules:FileSchedule[]}
const format = 'workrail-planrail'
export const planFileLimit = 8 * 1024 * 1024
function invalid(message = tr("올바른 PlanRail 프로젝트 JSON 파일을 선택하세요.")): never {
  throw new DomainValidationError('file',message)
}
export function addPlanTransferIds(db:DatabaseHandle) {
  for (const table of ['projects','schedules']) db.exec(`CREATE TABLE plan_transfer_${table} (
    local_id INTEGER PRIMARY KEY REFERENCES ${table}(id) ON DELETE CASCADE,
    file_id TEXT NOT NULL UNIQUE
  ) STRICT`)
}
function object(value:unknown):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string,unknown>
}
function uniqueId(value:unknown, seen:Set<string>) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value) || seen.has(value)) return invalid()
  seen.add(value)
  return value
}
export function parsePlanFile(json:string):FileProject[] {
  let data:unknown
  try { data = JSON.parse(json) } catch { return invalid() }
  const file = object(data)
  if (file.format !== format || file.version !== 1 || !Array.isArray(file.projects) || !file.projects.length) return invalid()
  const seen = new Set<string>()
  return file.projects.map(value => {
    const p = object(value)
    if (!Array.isArray(p.schedules)) return invalid()
    const id = uniqueId(p.id,seen)
    const schedules = p.schedules.map(value => {
      const s = object(value)
      const startDate = parseBusinessDate(s.startDate), endDate = parseBusinessDate(s.endDate)
      inclusiveDays(startDate,endDate)
      return {id:uniqueId(s.id,seen),name:normalizeName(s.name),startDate,endDate,reminder:normalizeReminder(s.reminder,startDate,endDate)}
    })
    return {id,name:normalizeName(p.name),color:normalizeColor(p.color),schedules}
  })
}
function mappings(db:DatabaseHandle, table:'projects'|'schedules') {
  const name = 'plan_transfer_' + table
  const put = db.prepare(`INSERT INTO ${name}(local_id,file_id) VALUES(?,?)`)
  const read = db.prepare(`SELECT local_id,file_id FROM ${name}`).all() as {local_id:bigint;file_id:string}[]
  const byLocal = new Map(read.map(row=>[String(row.local_id),row.file_id]))
  const byFile = new Map(read.map(row=>[row.file_id,String(row.local_id)]))
  function bind(local:string,id:string) {
    put.run(BigInt(local),id)
    byLocal.set(local,id)
    byFile.set(id,local)
    return id
  }
  return {byFile,bind,exportId:(local:string)=>byLocal.get(local) ?? bind(local,randomUUID())}
}
function schedulesByProject(snapshot:TimelineSnapshot) {
  const result = new Map<string, TimelineSnapshot['schedules']>()
  for (const s of snapshot.schedules) {
    let list = result.get(s.projectId)
    if (!list) result.set(s.projectId,list=[])
    list.push(s)
  }
  return result
}
export function validateSelection(value:unknown): string[] {
  if (!Array.isArray(value) || !value.length || !value.every(id=>typeof id==='string') || new Set(value).size!==value.length) return invalid(tr("프로젝트를 선택하세요."))
  return value
}
export function encodePlanFile(db:DatabaseHandle, repo:Repository, selected:unknown):string {
  return db.transaction(()=>{
    const ids = validateSelection(selected)
    const snapshot = repo.getSnapshot()
    const eligible = new Map(snapshot.projects.filter(p=>p.sharing!=='member').map(p=>[p.id,p]))
    const schedules = schedulesByProject(snapshot)
    const projectsMap = mappings(db,'projects'), schedulesMap = mappings(db,'schedules')
    const projects = ids.map(id=>{
      const p = eligible.get(id)
      if (!p) return invalid(tr("내보낼 수 있는 프로젝트를 다시 선택하세요."))
      return {id:projectsMap.exportId(id),name:p.name,color:p.color,schedules:(schedules.get(id)??[]).map(s=>({
        id:schedulesMap.exportId(s.id),name:s.name,startDate:s.startDate,endDate:s.endDate,reminder:s.reminder,
      }))}
    })
    const json = JSON.stringify({format,version:1,projects},null,2)
    if (Buffer.byteLength(json)>planFileLimit) return invalid(tr("파일 크기가 8 MiB를 넘습니다. 더 적은 프로젝트를 선택하세요."))
    return json
  })()
}
function currentProjects(db:DatabaseHandle,repo:Repository) {
  const snapshot = repo.getSnapshot()
  const projects = new Map(snapshot.projects.filter(p=>p.sharing!=='member').map(p=>[p.id,p]))
  const schedules = schedulesByProject(snapshot)
  const ids = mappings(db,'projects')
  function match(id:string) {
    const local = ids.byFile.get(id)
    const project = local ? projects.get(local) : undefined
    const status:PlanImportRow['status'] = !local?'new':project?'existing':'unavailable'
    const revision = project ? createHash('sha256').update(JSON.stringify([project,schedules.get(project.id)??[]])).digest('hex') : status
    return {project,status,revision}
  }
  return {ids,schedules,match}
}
export function previewPlanFile(db:DatabaseHandle,repo:Repository,projects:FileProject[]) {
  const state = currentProjects(db,repo)
  const revisions = new Map<string,string>()
  const rows = projects.map(p=>{
    const {status,revision} = state.match(p.id)
    revisions.set(p.id,revision)
    return {id:p.id,name:p.name,schedules:p.schedules.length,status}
  })
  return {projects,revisions,preview:{token:randomUUID(),rows}}
}
export function applyPlanFile(db:DatabaseHandle,repo:Repository,pending:ReturnType<typeof previewPlanFile>,selection:unknown) {
  const ids = new Set(validateSelection(selection))
  const projects = pending.projects.filter(p=>ids.has(p.id))
  if (ids.size!==projects.length) return invalid()
  return changeTransaction(db,()=>{
    const state = currentProjects(db,repo), scheduleIds = mappings(db,'schedules')
    for (const p of projects) {
      const match = state.match(p.id)
      if (match.status==='unavailable' || match.revision!==pending.revisions.get(p.id)) return invalid(tr("프로젝트가 변경되었습니다. 파일을 다시 선택하세요."))
      const values = {name:p.name,color:p.color,participants:match.project?.participants??[]}
      const project = match.project ? repo.updateProject({...values,id:match.project.id}) : repo.createProject(values)
      if (!match.project) state.ids.bind(project.id,p.id)
      const previous = new Set((state.schedules.get(project.id)??[]).map(s=>s.id))
      for (const s of p.schedules) {
        const id = scheduleIds.byFile.get(s.id)
        const input = {name:s.name,startDate:s.startDate,endDate:s.endDate,reminder:s.reminder}
        if (id) {
          if (!previous.has(id)) return invalid(tr("다른 프로젝트에 연결된 일정이 있습니다."))
          repo.updateSchedule({...input,id})
        } else {
          const added = repo.createSchedule({...input,projectId:project.id})
          scheduleIds.bind(added.id,s.id)
        }
      }
    }
    return projects.length
  })()
}

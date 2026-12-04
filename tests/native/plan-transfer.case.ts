import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {openDatabase,createRepository} from '../../src/main/db/repository'
import {migrations} from '../../src/main/db/migrations'
import {applyPlanFile,encodePlanFile,parsePlanFile,previewPlanFile} from '../../src/main/db/plan-transfer'
import {setup,type NativeCase} from './helpers'

export const cases:NativeCase[]=[{
  name:'imports project data atomically, preserves local sharing and matches portable IDs on repeat',
  run(ctx) {
    const {db,repo}=setup(ctx)
    const original=repo.createProject({name:'릴리즈',color:'#405060',participants:['담당자']})
    repo.createSchedule({projectId:original.id,name:'개발',startDate:'2026-12-01',endDate:'2026-12-04',reminder:{daysBefore:1,time:'10:30',start:true,end:false}})
    const json=encodePlanFile(db,repo,[original.id])
    assert.ok(!json.includes('담당자'))
    const [p]=parsePlanFile(json)
    const target=openDatabase(':memory:')
    ctx.defer(()=>target.close())
    migrations.forEach(m=>m.up(target))
    const receiving=createRepository(target)
    const unrelated=receiving.createProject({name:original.name,color:'#010203',participants:[]})
    assert.equal(unrelated.id,original.id)
    const first=previewPlanFile(target,receiving,[p])
    assert.equal(first.preview.rows[0].status,'new')
    applyPlanFile(target,receiving,first,[p.id])
    assert.equal(receiving.getSnapshot().projects[0].color,'#010203')
    const transferred=receiving.getSnapshot().projects[1]
    assert.deepEqual(transferred.participants,[])
    assert.equal(encodePlanFile(target,receiving,[transferred.id]),json)
    assert.equal(previewPlanFile(target,receiving,[p]).preview.rows[0].status,'existing')
    assert.deepEqual(parsePlanFile(encodePlanFile(db,repo,[original.id])),[p])
    const copy=structuredClone(p)
    copy.id=randomUUID()
    copy.schedules[0].id=randomUUID()
    const pending=previewPlanFile(db,repo,[copy])
    assert.equal(pending.preview.rows[0].status,'new')
    applyPlanFile(db,repo,pending,[copy.id])
    const added=repo.getSnapshot().projects.find(row=>row.id!==original.id)!
    assert.deepEqual(added.participants,[])
    assert.deepEqual(parsePlanFile(encodePlanFile(db,repo,[added.id])),[copy])
    assert.throws(()=>applyPlanFile(db,repo,pending,[copy.id]))
    const updated={...p,name:'변경된 릴리즈'}
    const again=previewPlanFile(db,repo,[updated])
    assert.equal(again.preview.rows[0].status,'existing')
    applyPlanFile(db,repo,again,[updated.id])
    assert.equal(repo.getSnapshot().projects[0].name,updated.name)
    assert.deepEqual(repo.getSnapshot().projects[0].participants,['담당자'])
    assert.equal(repo.getSnapshot().schedules.length,2)
    const invalid={...copy,id:randomUUID()}
    const initial=repo.getSnapshot()
    const conflict=previewPlanFile(db,repo,[{...p,name:'롤백'},invalid])
    assert.throws(()=>applyPlanFile(db,repo,conflict,[p.id,invalid.id]))
    assert.deepEqual(repo.getSnapshot(),initial)
    assert.throws(()=>parsePlanFile(JSON.stringify({format:'workrail-planrail',version:1,projects:[p,p]})))
  },
}]

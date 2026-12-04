import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {expect,test} from './fixture'

test('previews a project JSON file, imports once, then exports the same portable project',async({desktop})=>{
  const {page,app,profile}=desktop
  const input=join(profile,'projects-in.json'),output=join(profile,'projects-out.json')
  const project={id:randomUUID(),name:'릴리즈 검증',color:'#405060',schedules:[{id:randomUUID(),name:'QA',startDate:'2026-12-01',endDate:'2026-12-04',reminder:{daysBefore:1,time:'09:00',start:false,end:true}}]}
  const file={format:'workrail-planrail',version:1,projects:[project]}
  await writeFile(input,JSON.stringify(file))
  await app.evaluate(({dialog},paths)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[paths.input]})
    dialog.showSaveDialog=async()=>({canceled:false,filePath:paths.output})
  },{input,output})
  const footer=page.getByRole('contentinfo',{name:'PlanRail 상태'})
  await expect(footer.getByRole('button')).toHaveText(['JSON 가져오기','JSON 내보내기','공유 설정'])
  await expect(page.locator('.toolbar').getByRole('button',{name:/JSON/})).toHaveCount(0)
  const pick=footer.getByRole('button',{name:'JSON 가져오기',exact:true})
  const modal=page.getByRole('dialog')
  await pick.click()
  await expect(modal.getByRole('checkbox')).toBeChecked()
  await modal.getByRole('button',{name:'가져오기',exact:true}).click()
  await expect(modal).toHaveCount(0)
  await pick.click()
  await expect(modal.getByRole('checkbox')).not.toBeChecked()
  await expect(modal.getByRole('button',{name:'가져오기',exact:true})).toBeDisabled()
  await modal.getByRole('button',{name:'닫기'}).click()
  await footer.getByRole('button',{name:'JSON 내보내기',exact:true}).click()
  await modal.getByRole('checkbox',{name:project.name}).check()
  await modal.getByRole('button',{name:'내보내기',exact:true}).click()
  await expect(modal).toHaveCount(0)
  expect(JSON.parse(await readFile(output,'utf8'))).toEqual(file)
})

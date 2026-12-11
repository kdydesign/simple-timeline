import {expect,it} from 'vitest'
import {readFileSync} from 'node:fs'
import {helpSectionIds} from '../../src/shared/help'
import {releaseNotes,validateReleaseNotes,type ReleaseNote} from '../../src/shared/release-content'
import {validReleaseReading} from '../../src/shared/release-notes'

it('offers the installed release and every previous release back to 0.8.0',()=>{
 expect(releaseNotes.map(note=>note.version)).toEqual(['2.3.0','2.2.1','2.2.0','2.1.0','2.0.2','2.0.1','2.0.0','1.9.1','1.9.0','1.8.3','1.8.2','1.8.1','1.8.0','1.7.0','1.6.2','1.6.1','1.6.0','1.5.0','1.4.1','1.4.0','1.3.0','1.2.0','1.1.0','1.0.0','0.8.8','0.8.7','0.8.6','0.8.5','0.8.4','0.8.3','0.8.2','0.8.1','0.8.0'])
 const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
 const lockfile = JSON.parse(readFileSync('package-lock.json', 'utf8'))
 const captures = JSON.parse(readFileSync('src/renderer/help/images/capture.json','utf8'))
 expect([manifest.version, lockfile.version, lockfile.packages[''].version, captures.version]).toEqual(Array(4).fill(releaseNotes[0].version))
 expect(validateReleaseNotes(releaseNotes,helpSectionIds)).toEqual([])
})

it('keeps the SSL defaults of each release and the original menu for cross-tool actions',()=>{
 const menus=(version:string)=>releaseNotes.find(note=>note.version===version)?.menus
 expect(menus('1.5.0')?.postrail).toContainEqual({type:'Feat',text:expect.stringContaining('기본값은 꺼짐')})
 expect(menus('1.6.0')?.postrail).toContainEqual({type:'Usage',text:expect.stringContaining('기존 환경은 저장된 선택')})
 expect(menus('1.2.0')?.devicerail).toContainEqual({type:'Feat',text:expect.stringContaining('일치하는 TermRail 저장 서버 또는 임시 탭')})
 expect(menus('1.2.0')?.termrail).toBeUndefined()
 expect(menus('0.8.8')?.settings).toContainEqual({type:'Usage',text:expect.stringContaining('개인 데이터는 유지')})
 expect(menus('0.8.8')?.planrail).toContainEqual({type:'Usage',text:expect.stringContaining('토·일')})
 expect(menus('1.0.0')?.settings).toContainEqual({type:'Usage',text:expect.stringContaining('설치 식별자')})
 expect(menus('1.0.0')?.noderail).toContainEqual({type:'Usage',text:expect.stringContaining('이후 실행되는 Node')})
})

it('rejects duplicate versions and invalid or empty menu entries',()=>{
 expect(validateReleaseNotes([releaseNotes[0],releaseNotes[0]],helpSectionIds)).not.toEqual([])
 for(const menus of [{}, {other:[{type:'Feat',text:'변경'}]}, {settings:[]}, {settings:[{type:'Other',text:'변경'}]}, {settings:[{type:'Feat',text:' '}]}]){
  expect(validateReleaseNotes([{version:'1.0.0',summary:'요약',menus} as ReleaseNote],helpSectionIds)).not.toEqual([])
 }
})

it('accepts saved reading positions for a known version with a finite offset',()=>{
 expect(validReleaseReading({version:'0.8.4',scrollTop:120})).toBe(true)
 for(const r of [{version:'../../secret',scrollTop:0},{version:'0.8.4',scrollTop:NaN},{version:'0.8.4',scrollTop:0,url:'https://x'}])expect(validReleaseReading(r)).toBe(false)
})

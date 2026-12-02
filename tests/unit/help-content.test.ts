import {expect,it} from 'vitest'
import {existsSync} from 'node:fs'
import {helpArticles,searchHelp,validateHelpContent} from '../../src/shared/help-content'
import {helpSectionIds,helpTopicIds,initialHelpTopic} from '../../src/shared/help'
it('covers every stable topic with valid local image paths and related links',()=>{
 expect(validateHelpContent(helpArticles)).toEqual([])
 expect(helpArticles.map(x=>x.id).sort()).toEqual([...helpTopicIds].sort())
 for(const a of helpArticles){expect(a.steps.length).toBeGreaterThan(0);if(a.image)expect(existsSync(`src/renderer/help/images/${a.image.file}`)).toBe(true)}
 expect(validateHelpContent([...helpArticles,helpArticles[0]])).not.toEqual([])
 expect(validateHelpContent([{...helpArticles[0],related:['missing'] as any}])).not.toEqual([])
})
it('searches Korean titles/body/steps and trims query without searching user data',()=>{
 expect(searchHelp('   지문   ').map(x=>x.article.id)).toContain('member-connect')
 expect(searchHelp('update').some(x=>x.article.id==='member-updates')).toBe(true)
 expect(searchHelp('지문').every(x=>x.excerpt.includes('지문'))).toBe(true)
 expect(searchHelp('존재하지않는항목123')).toEqual([])
 expect(initialHelpTopic('personal')).toBe('app-overview');expect(initialHelpTopic('host')).toBe('host-start');expect(initialHelpTopic('member')).toBe('member-connect')
})
it('opens settings directly at its controls within the common guide',()=>{
 expect(initialHelpTopic('host','settings')).toBe('settings')
})
it.each(helpSectionIds.filter(section=>section!=='settings'))('starts %s at the first article in its table of contents',section=>{
 expect(initialHelpTopic('host',section)).toBe(helpArticles.find(a=>a.menu===section)?.id)
})
it.each(['Space','Ctrl','프로젝트 추가','일정 추가','트레이','100%'])('documents core Planrail capability %s',query=>{
 expect(searchHelp(query).length).toBeGreaterThan(0)
})

it('opens PostRail at the request editor guide and finds instructions for numbered sends and authentication',()=>{
 expect(initialHelpTopic('personal','postrail')).toBe('postrail-requests')
 for(const query of ['회차별 결과','401','${index}']){
  expect(searchHelp(query).some(result=>result.article.menu==='postrail')).toBe(true)
 }
})

it('finds the device status guide, TermRail connection and macro results offline',()=>{
 expect(initialHelpTopic('personal','devicerail')).toBe('device-status')
 for (const [query,topic] of [['30초','device-status'],['임시 탭','device-ssh'],['표준 오류','device-macros']]) {
  expect(searchHelp(query).map(result=>result.article.id)).toContain(topic)
 }
})

it.each([
 ['settings','전체 알림 끄기','장비 이상 알림'],
 ['home','오늘의 일정','10개'],
 ['home','버전 전환','다시 확인'],
 ['home','즐겨찾는 요청','결과 보기'],
 ['planrail','일정 추가','2026-12-04'],
 ['noderail','공식 배포 목록','비 LTS'],
 ['devicerail','장비 등록','SSH 주소'],
 ['devicerail','장비 이상 알림','두 번 연속'],
 ['devicerail','JSON','매크로 교체'],
] as const)('%s 목차에서 %s 글을 찾아 실제 조작과 결과를 읽는다',(menu,title,detail)=>{
 const articles=helpArticles.filter(article=>article.menu===menu&&article.title.includes(title))
 expect(articles.some(article=>article.steps.some(step=>step.text.includes(detail)))).toBe(true)
})

it('보낼 본문, 세 번의 결과와 오류 후 번호를 같은 POST 예시에서 확인한다',()=>{
 const article=helpArticles.find(article=>article.menu==='postrail'&&article.title==='반복 번호로 POST 보내기')
 const guide=article?.steps.map(step=>step.text).join(' ')??''
 for(const example of ['sampleName','10','13','로그인','응답','회차별 결과'])expect(guide).toContain(example)
 const code=article?.steps.find(step=>step.code)?.code
 expect(code&&JSON.parse(code)).toEqual({name:'QA_${sampleName}'})
 expect(article?.steps.find(step=>step.table)?.table?.rows).toEqual([['1회','QA_10'],['2회','QA_11'],['3회','QA_12']])
 for(const query of ['QA_${sampleName}','QA_11']) expect(searchHelp(query).map(result=>result.article.id)).toContain(article!.id)
})

it('공통 도움말에서 배포 PC 지정과 기존 팀의 1.7.0 전환을 찾을 수 있다',()=>{
 const article=helpArticles.find(a=>a.id==='host-updates')
 expect(article?.menu).toBe('settings')
 const steps=article?.steps.map(step=>step.text).join(' ')
 for(const term of ['1.6.1','공유 호스트 사용','다른 PC 지정','배포 PC 저장','배포 시작'])expect(steps).toContain(term)
 expect(helpArticles.find(a=>a.id==='getting-started')?.steps.some(s=>s.text.includes('PlanRail 하단의 공유 설정'))).toBe(true)
})

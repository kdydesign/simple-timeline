import {describe,expect,it} from 'vitest'
import type {AppLocale} from '../../src/shared/locale-preference'
import {helpArticles,searchHelp,validateHelpContent} from '../../src/shared/help-content'
import {helpSectionIds} from '../../src/shared/help'
import {releaseNotes,validateReleaseNotes} from '../../src/shared/release-content'
import {localizedHelpArticles} from '../../src/renderer/help/localized-content'
import {localizedReleaseNote} from '../../src/renderer/release-notes/localized-content'

describe.each(['ko','en','ja','zh-CN'] as AppLocale[])('offline content in %s',locale=>{
  it('keeps topic links, ordered steps, examples, notes and image descriptions in the selected language',()=>{
    for(const mac of [false,true]){
      const articles=localizedHelpArticles(locale,mac)
      expect(validateHelpContent(articles)).toEqual([])
      for(const [i,article] of articles.entries()){
        const source=helpArticles[i]
        expect(article.steps).toHaveLength(source.steps.length)
        expect(article.related).toEqual(source.related)
        expect(Boolean(article.note)).toBe(Boolean(source.note))
        const display=[article.title,article.intro,article.note,article.image?.alt,article.image?.caption,article.steps]
        if(locale!=='ko')expect(JSON.stringify(display)).not.toMatch(/[가-힣]/)
        expect(searchHelp(article.title,articles).some(result=>result.article.id===article.id)).toBe(true)
      }
      const node=articles.find(article=>article.id==='node-environments')!
      expect(JSON.stringify(node)).toContain(mac?'nvm-sh':'WSL2')
      if(mac)expect(JSON.stringify(node)).not.toMatch(/WSL|Windows/)
      const repeat=articles.find(article=>article.id==='postrail-repeat')!
      expect(JSON.parse(repeat.steps[1].code!)).toEqual({name:'QA_${sampleName}'})
      expect(repeat.steps[2].table!.rows.map(row=>row[1])).toEqual(['QA_10','QA_11','QA_12'])
    }
  })
  it('finds the area capture instructions by shortcut and connects them to Home',()=>{
    for(const mac of [false,true]){
      const articles=localizedHelpArticles(locale,mac)
      const home=articles.find(article=>article.id==='workrail-home')!
      expect(home.related).toContain('home-area-capture')
      const capture=articles.find(article=>article.id==='home-area-capture')!
      expect(capture.image?.file).toBe('home-area-capture.png')
      expect(capture.image?.alt).toBeTruthy()
      expect(capture.image?.caption).toBeTruthy()
      for(const term of ['Ctrl+Shift+G','Ctrl+Shift+S','PNG','GIF','MP4']){
        const hits=searchHelp(term,articles).map(result=>result.article.id)
        expect(hits).toContain('home-area-capture')
      }
    }
  })
  it('preserves every historical release and type without falling back to another language',()=>{
    const localized=releaseNotes.map(note=>localizedReleaseNote(note,locale))
    expect(validateReleaseNotes(localized,helpSectionIds)).toEqual([])
    for(const [i,note] of localized.entries()){
      const source=releaseNotes[i]
      expect(note.version).toBe(source.version)
      expect(Object.keys(note.menus)).toEqual(Object.keys(source.menus))
      for(const menu of helpSectionIds){
        expect(note.menus[menu]?.map(item=>item.type)).toEqual(source.menus[menu]?.map(item=>item.type))
      }
      if(locale!=='ko')expect(JSON.stringify(note)).not.toMatch(/[가-힣]/)
    }
  })
})

import type {ReleaseNote} from '../../shared/release-content'
import type {AppLocale} from '../../shared/locale-preference'
import type {HelpSection} from '../../shared/help'
import en from './content/en.json'
import ja from './content/ja.json'
import zh from './content/zh-CN.json'

interface ReleaseCopy {summary:string;menus:Partial<Record<HelpSection,string[]>>}
const catalogs:Record<Exclude<AppLocale,'ko'>,Record<string,ReleaseCopy>>={en,ja,'zh-CN':zh}

export function localizedReleaseNote(note:ReleaseNote,locale:AppLocale):ReleaseNote {
  if(locale==='ko') return note
  const copy=catalogs[locale][note.version]
  if(!copy)return note
  const menus:ReleaseNote['menus']={}
  for(const menu of Object.keys(note.menus) as HelpSection[]){
    menus[menu]=note.menus[menu]!.map((item,i)=>({...item,text:copy.menus[menu]![i]}))
  }
  return {...note,summary:copy.summary,menus}
}

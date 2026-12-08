import {helpArticles, type HelpArticle} from '../../shared/help-content'
import type {AppLocale} from '../../shared/locale-preference'
import type {HelpTopicId} from '../../shared/help'
import en from './content/en.json'
import ja from './content/ja.json'
import zh from './content/zh-CN.json'
import macKo from './content/mac/ko.json'
import macEn from './content/mac/en.json'
import macJa from './content/mac/ja.json'
import macZh from './content/mac/zh-CN.json'

interface StepCopy {
  title:string
  text:string
  code?:string
  table?:{headers:string[];rows:string[][]}
}
interface ArticleCopy {
  title:string
  intro:string
  steps:StepCopy[]
  note?:string
  image?:{alt:string;caption:string}
}
interface PlatformCopy {
  title?:string
  intro?:string
  steps?:Record<number,{title:string;text:string}>
}
const catalogs:Record<Exclude<AppLocale,'ko'>,Record<HelpTopicId,ArticleCopy>>={en,ja,'zh-CN':zh}
const macCatalogs:Record<AppLocale,Partial<Record<HelpTopicId,PlatformCopy>>>={ko:macKo,en:macEn,ja:macJa,'zh-CN':macZh}

export function localizedHelpArticles(locale:AppLocale,mac:boolean):HelpArticle[] {
  if(locale==='ko' && !mac) return helpArticles
  return helpArticles.map(article=>{
    const copy=locale==='ko'?undefined:catalogs[locale][article.id]
    const platform=mac?macCatalogs[locale][article.id]:undefined
    const image=article.image && {...article.image,...copy?.image}
    return {
      ...article,
      title:platform?.title??copy?.title??article.title,
      intro:platform?.intro??copy?.intro??article.intro,
      note:copy?.note??article.note,
      // This illustration shows the Windows nvm directory permission diagnostic.
      image:mac && article.id==='node-operation-log'?undefined:image,
      steps:article.steps.map((step,i)=>{
        const translated=copy?.steps[i]
        const table=translated?.table
        return {...step,...translated,...platform?.steps?.[i],table:table?{
          headers:[table.headers[0],table.headers[1]],rows:table.rows.map(row=>[row[0],row[1]]),
        }:step.table}
      }),
    }
  })
}

import {getLocale, tr} from '../../shared/locale'
import type {ChangeNotice} from '../../shared/change-notifications'

/** 1.x peers and the durable inbox use the original notification templates.
 * Translate their fixed fields only at delivery. Project and schedule names can contain any of the separators. */
export function presentChangeNotice(notice: ChangeNotice, scheduleName?: (id:string) => string | undefined): {title:string;body:string} {
  if (getLocale() === 'ko') return {title:notice.title, body:notice.body}
  const {body} = notice
  let title = notice.title
  let message = body
  if (notice.projectId === null) {
    if (title === '공유 변경 알림') title = tr('공유 변경 알림')
    const count = /^프로젝트 (\d+)개가 공유되었습니다\.$/.exec(body)
    if (count) message = tr('프로젝트 {0}개가 공유되었습니다.', count[1])
    else if (body === '공유가 종료되었습니다.' || body === '공유 자료가 최신 상태로 갱신되었습니다.') message = tr(body)
  } else if (notice.target.kind === 'project') {
    const shared = /^([\s\S]*) 프로젝트가 공유되었습니다\.$/.exec(body)
    if (shared) message = tr('{0} 프로젝트가 공유되었습니다.',shared[1])
    else if (body === '공유 자료가 최신 상태로 갱신되었습니다.') message = tr(body)
    else {
      const parts = body.split(' · ')
      if (parts.every(part => part === '프로젝트 이름 변경' || /^(추가|변경|삭제)\d+건$/.test(part))) {
        message = parts.map(part => {
          const count = /^(추가|변경|삭제)(\d+)건$/.exec(part)
          return count ? tr(count[1]+'{0}건',count[2]) : tr(part)
        }).join(' · ')
      }
    }
  } else {
    // Match from the end. The name on the left may itself contain “ · 일정 추가”.
    const date = / · (기간 변경|일정 변경) · (\d{4}-\d\d-\d\d ~ \d{4}-\d\d-\d\d)$/.exec(body)
    const action = / · (일정 추가|일정 삭제|이름 변경)$/.exec(body)
    if (date) {
      let prefix = body.slice(0,date.index)
      if (prefix.endsWith(' · 이름 변경') && notice.target.kind === 'schedule') {
        const name = scheduleName?.(notice.target.id)
        if (name !== undefined && prefix === name+' · 이름 변경') prefix = name+' · '+tr('이름 변경')
      }
      message = prefix+' · '+tr(date[1])+' · '+date[2]
    }
    else if (action) message = body.slice(0,action.index)+' · '+tr(action[1]==='일정 삭제'?'일정이 삭제되었습니다.':action[1]==='일정 추가'?'일정이 추가되었습니다.':action[1])
  }
  return {title,body:message}
}

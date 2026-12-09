import {tr} from '../../shared/locale'
import {randomUUID} from 'node:crypto'
import {draftProblems, type PrDraftProblem} from '../../shared/postrail-console'
import {dialog, ipcMain, safeStorage, session, type BrowserWindow, type IpcMainInvokeEvent} from 'electron'
import type {PrEnv, PrMethod, PrMutation} from '../../shared/postrail'
import {postRailChannel, postRailChanged, type PostRailChange} from '../../shared/postrail-api'
import {postRailBusy, type PrStart} from '../../shared/postrail-run'
import {isTrustedSender} from '../ipc-core'
import {PostRailRunner, PostRailRunError} from './runner'
import {PostRailStore, PostRailStoreError} from './store'
import {postRailTransferDialogs} from './transfer-dialogs'
import type {PostRailFetch} from './transport'

class CommandError extends Error {}

function validAttemptId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
}

function authSettings(env: PrEnv) {
  // A rename or a change to a variable used exclusively by the main request can keep the token.
  const templates = [env.apiOrigin, env.loginUrl, ...Object.values(env.loginHeaders)]
  try {
    JSON.parse(env.loginBody, (_key, value:unknown) => {
      if (typeof value === 'string') templates.push(value)
      return value
    })
  } catch { /* An incomplete login body has no usable credential values. */ }
  const names = new Set(templates.flatMap(template => Array.from(template.matchAll(/\$\{([^{}]+)\}/g), match => match[1])))
  const values = [...names].sort().map(name => [name, Object.hasOwn(env.variables,name) ? env.variables[name] : null])
  return JSON.stringify([
    env.apiOrigin, env.loginUrl, Object.entries(env.loginHeaders).sort(), env.loginBody,
    env.tokenHeader, env.tokenPath, env.tokenPrefix, env.skipCertificateVerification === true, values,
  ])
}

export function registerPostRailIpc(window: BrowserWindow, rendererUrl: string, profile: string, blocked: () => boolean) {
  let store: PostRailStore | undefined
  let runner: PostRailRunner | undefined
  const transports = new Map<string, PostRailFetch>()
  let runTimer: ReturnType<typeof setTimeout> | undefined
  let approval: AbortController | undefined
  let closing = false
  let shutdownWork: Promise<void> | undefined

  const transfer = postRailTransferDialogs(window)
  const getStore = () => store ??= new PostRailStore(profile, safeStorage)

  function notify(change: PostRailChange) {
    if (closing || window.isDestroyed() || window.webContents.isDestroyed()) return
    const sender = window.webContents
    if (!isTrustedSender({sender, senderFrame:sender.mainFrame}, window, rendererUrl)) return
    try { sender.send(postRailChanged, change) } catch { /* A navigation may remove the frame during delivery. */ }
  }

  function changed() {
    if (closing || runTimer) return
    runTimer = setTimeout(() => {
      runTimer = undefined
      notify('run')
    }, 100)
  }

  function transportFor(env: PrEnv): PostRailFetch {
    const existing = transports.get(env.id)
    if (existing) return existing
    // Chromium caches certificate decisions and keeps sockets alive within a Session.
    // A fresh in-memory partition gives every policy revision its own connection pool.
    const connection = session.fromPartition('postrail-' + randomUUID(), {cache:false})
    if (env.skipCertificateVerification === true) {
      connection.setCertificateVerifyProc((_request, verify) => verify(0))
    }
    const fetch: PostRailFetch = (url, init) => connection.fetch(url, {...init, bypassCustomProtocolHandlers:true})
    transports.set(env.id, fetch)
    return fetch
  }

  function getRunner() {
    return runner ??= new PostRailRunner({
      read: () => getStore().read(),
      reserveVariables: (id,names) => getStore().reserveVariables(id,names),
      openFile: (id,file) => getStore().openFile(id,file),
    }, transportFor, 30_000, changed)
  }

  function checkOpen(event: IpcMainInvokeEvent, writing: boolean) {
    if (closing || !isTrustedSender(event, window, rendererUrl)) throw new CommandError('PostRail 접근이 허용되지 않았습니다.')
    if (writing && blocked()) throw new CommandError('앱 종료 또는 업데이트가 진행 중입니다.')
  }

  async function start(event: IpcMainInvokeEvent, input: PrStart) {
    // The renderer can only supply request data. Native confirmation binds consent to the exact destinations.
    const attemptId = validAttemptId(input.attemptId) ? input.attemptId : undefined
    const draft = {attemptId, request:input.request, environmentId:input.environmentId, count:input.count}
    const active = getRunner()
    if (blocked()) active.rejectStart(draft, '앱 종료 또는 업데이트가 진행 중입니다.')
    if (approval) active.rejectStart(draft, '현재 전송 확인을 마친 뒤 다시 보내세요.')
    const {httpTargets,httpDisplay,destinations} = active.preview(draft)
    const scope = JSON.stringify(destinations)
    const db = getStore()
    const needsApproval = db.importApproval(draft.request.id,draft.environmentId,scope)==='required'
    const send = () => active.start({...draft,approvedHttpTargets:httpTargets,allowPlaintext:httpTargets.length>0},current=>{
      const currentScope = JSON.stringify(current)
      if (db.importApproval(draft.request.id,draft.environmentId,currentScope)!=='required') return
      if (!needsApproval || currentScope!==scope) throw new PostRailRunError('전송 대상이나 환경 변수가 변경되었습니다. 다시 확인하세요.')
      db.approveImportSend(draft.request.id,draft.environmentId,scope)
    })
    if (!needsApproval && !httpTargets.length) return send()
    const prompt = new AbortController()
    approval = prompt
    const confirm = async (title:string, message:string, detail:string, error:string) => {
      const choice = await dialog.showMessageBox(window, {
        type:'warning', title, message, detail, buttons:[tr('취소'),tr('보내기')], cancelId:0, defaultId:0,
        noLink:true, signal:prompt.signal,
      }).catch(() => {
        if (prompt.signal.aborted) return {response:0}
        return active.rejectStart(draft,error)
      })
      checkOpen(event,false)
      if (prompt.signal.aborted || choice.response!==1) return false
      if (blocked()) active.rejectStart(draft,'앱 종료 또는 업데이트가 진행 중입니다.')
      return true
    }
    try {
      if (needsApproval) {
        const detail = destinations.map(({role,origin,variables})=>{
          const names = variables.map(name=>JSON.stringify(name).replace(/[\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,
            character=>'\\u'+character.charCodeAt(0).toString(16).padStart(4,'0')))
          return [tr(role==='request' ? '본 요청' : '로그인')+' · '+origin,
            tr('참조하는 환경 변수 · {0}',names.join(', ') || tr('없음'))].join('\n')
        }).join('\n\n')
        if (!await confirm(tr('가져온 요청 전송 확인'),tr('이 대상으로 가져온 요청을 보내시겠습니까?'),detail,
          '전송 확인 창을 열 수 없습니다.')) return null
      }
      if (httpTargets.length) {
        const detail = httpTargets.map(({role},i)=>tr(role==='request' ? '본 요청' : '로그인')+' · '+httpDisplay[i]).join('\n')
        if (!await confirm(tr('PostRail 평문 연결'),tr('다음 HTTP 주소로 평문 전송하시겠습니까?'),detail,
          '평문 전송 확인 창을 열 수 없습니다.')) return null
      }
      checkOpen(event,true)
      if (prompt.signal.aborted) return null
      return send()
    } finally {
      if (approval === prompt) approval = undefined
    }
  }

  function mutate(cmd: PrMutation) {
    const db = getStore()
    const state = runner?.state()
    if (state && postRailBusy(state.phase) && cmd.type === 'request.delete' && cmd.id === state.requestId) {
      throw new CommandError('전송 중인 요청은 실행이 끝난 뒤 삭제하세요.')
    }
    const counterEdit=cmd.type==='request.repeat' ? cmd.id :
      cmd.type==='request.content' && cmd.baseRepeatVariables ? cmd.request.id : undefined
    if (state && postRailBusy(state.phase) && counterEdit===state.requestId) {
      throw new CommandError('현재 전송이 끝난 뒤 반복 키와 다음 번호를 변경하세요.')
    }
    const environmentEdit = cmd.type === 'env.save' || cmd.type === 'env.delete' || cmd.type === 'env.batch'
    const before = runner && environmentEdit ? db.read().environments : []
    const library = db.mutate(cmd)
    // An open confirmation applies to the definition and credentials shown at preview time.
    approval?.abort()
    if (runner && before.length) {
      const byId = new Map(library.environments.map(env => [env.id, env]))
      for (const previous of before) {
        const next = byId.get(previous.id)
        if (!next || !!previous.skipCertificateVerification !== !!next.skipCertificateVerification) {
          transports.delete(previous.id)
        }
        if (!next || authSettings(previous) !== authSettings(next)) {
          runner.invalidateEnvironment(previous.id)
        }
      }
    }
    notify('library')
    return library
  }

  ipcMain.handle(postRailChannel, async (event, method: unknown, ...args: unknown[]) => {
    try {
      checkOpen(event, method === 'exportLibrary' || method === 'previewImport' || method === 'applyImport' || method === 'mutate' || method === 'logout' || method === 'chooseFile' || method === 'clearConsole')
      switch (method) {
        case 'exportLibrary': if (args.length<=1) return await transfer.export(getStore(),()=>checkOpen(event,true),args[0]); break
        case 'previewImport': if (!args.length) return await transfer.preview(getStore(),()=>checkOpen(event,true)); break
        case 'cancelImport': if (args.length===1) return transfer.cancel(args[0]); break
        case 'applyImport': {
          if (args.length!==2) break
          const changes = transfer.apply(getStore(),args[0],args[1],runner?.state())
          approval?.abort()
          for (const env of changes.environments) {
            transports.delete(env.id)
            runner?.invalidateEnvironment(env.id)
          }
          notify('library')
          return
        }
        case 'read': if (!args.length) return getStore().read(); break
        case 'chooseFile': {
          const [id,retainedIds=[]] = args
          if (args.length <= 2 && typeof id === 'string' && Array.isArray(retainedIds) && retainedIds.every(ref=>typeof ref==='string')) {
            const choice=await dialog.showOpenDialog(window,{title:tr('PostRail 첨부 파일 선택'),properties:['openFile']})
            checkOpen(event,true)
            if (choice.canceled || !choice.filePaths.length) return null
            return getStore().selectFile(id,choice.filePaths[0],retainedIds)
          }
          break
        }
        case 'clearConsole': if (!args.length) return getRunner().clearConsole(); break
        case 'console':
          if (args.length === 1 && typeof args[0] === 'number' && Number.isSafeInteger(args[0]) && args[0] >= 0) return getRunner().consoleSince(args[0])
          break
        case 'invalidDraft':
          if ((args.length === 5 || (args.length === 6 && (args[5] === undefined || validAttemptId(args[5])))) && typeof args[4] === 'string' && typeof args[0] === 'string' && typeof args[1] === 'string' &&
              typeof args[2] === 'string' && Object.hasOwn(draftProblems, args[2]) &&
              typeof args[3] === 'string' && ['GET','POST','DELETE'].includes(args[3])) {
            return getRunner().invalidDraft(args[0], args[1], args[2] as PrDraftProblem, args[3] as PrMethod, args[4], args[5] as string|undefined)
          }
          break
        case 'state': if (!args.length) return getRunner().state(); break
        case 'mutate': if (args.length === 1 && args[0] && typeof args[0] === 'object') return mutate(args[0] as PrMutation); break
        case 'start': if (args.length === 1 && args[0] && typeof args[0] === 'object') return await start(event, args[0] as PrStart); break
        case 'stop':
          if (!args.length) {
            approval?.abort()
            return getRunner().stop()
          }
          break
        case 'logout':
          if (args.length === 1 && typeof args[0] === 'string') {
            approval?.abort()
            runner?.invalidateEnvironment(args[0])
            return
          }
          break
        case 'page':
        case 'detail':
          if (args.length === 2 && typeof args[0] === 'string' && typeof args[1] === 'string') {
            if (runner?.state().runId !== args[1]) return method === 'page' ? [] : null
            return method === 'page' ? runner.page(args[0]) : runner.detail(args[0])
          }
          break
      }
      throw new CommandError('잘못된 PostRail 명령입니다.')
    } catch (error) {
      if (error instanceof CommandError || error instanceof PostRailRunError || error instanceof PostRailStoreError) {
        throw Error(error.message)
      }
      throw Error('PostRail 작업을 완료할 수 없습니다.')
    }
  })

  function shutdown(): Promise<void> {
    if (shutdownWork) return shutdownWork
    closing = true
    approval?.abort()
    clearTimeout(runTimer)
    shutdownWork = Promise.resolve(runner?.shutdown()).finally(() => store?.close())
    return shutdownWork
  }

  function stopDispatch() {
    approval?.abort()
    runner?.stop()
  }

  return {shutdown, stopDispatch, dispose() {
    ipcMain.removeHandler(postRailChannel)
    void shutdown().catch(() => { /* The shutdown caller receives the same failure. */ })
  }}
}

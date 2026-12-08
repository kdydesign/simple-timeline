import {tr} from '../shared/locale'
import {startLocalizedWindow} from './state/locale'
import type { DeviceConfirmationDecision, DeviceRunConfirmationApi } from '../shared/device-run-confirmation'

declare global {
  interface Window { deviceRunConfirmation: DeviceRunConfirmationApi }
}

const api = window.deviceRunConfirmation
const overlay = document.querySelector<HTMLElement>('#overlay')!
const panel = overlay.querySelector('section')!
const cancel = panel.querySelector<HTMLButtonElement>('#cancel')!
const run = panel.querySelector<HTMLButtonElement>('#run')!

function decide(decision: DeviceConfirmationDecision) {
  if (cancel.disabled) return
  cancel.disabled = true
  run.disabled = true
  api.decide(decision)
}

cancel.onclick = () => decide('cancel')
run.onclick = () => decide('run')
overlay.onmousedown = event => {
  if (event.target === overlay) event.preventDefault()
}
document.onkeydown = event => {
  if (event.key === 'Escape') {
    event.preventDefault()
    decide('cancel')
  }
  if (event.key === 'Tab') {
    event.preventDefault()
    const active = document.activeElement
    if (active === cancel || (active !== run && event.shiftKey)) run.focus()
    else cancel.focus()
  }
}

void api.getModel().then(async model => {
  if (cancel.disabled) return
  if (!model) return decide('cancel')
  const question = panel.querySelector('#question')!
  const names = [model.targetName, model.macroName].map((name, i) => {
    const item = document.createElement('bdi')
    item.id = i === 0 ? 'target' : 'macro'
    item.textContent = name
    const strong = document.createElement('strong')
    strong.append(item)
    return strong
  })
  await startLocalizedWindow(() => {
    document.title = tr('매크로 실행')
    panel.querySelector('#title')!.textContent = document.title
    cancel.textContent = tr('취소')
    run.textContent = tr('실행')
    const template = tr('{0}에서 ‘{1}’ 매크로를 실행할까요?')
    question.replaceChildren(...template.split(/(\{[01]\})/).map(part =>
      part === '{0}' ? names[0] : part === '{1}' ? names[1] : part))
  })
  panel.querySelector('#address')!.textContent = model.targetAddress
  panel.hidden = false
  cancel.focus()
}).catch(() => decide('cancel'))

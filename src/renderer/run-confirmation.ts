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

void api.getModel().then(model => {
  if (cancel.disabled) return
  if (!model) return decide('cancel')
  panel.querySelector('#target')!.textContent = model.targetName
  panel.querySelector('#macro')!.textContent = model.macroName
  panel.querySelector('#address')!.textContent = model.targetAddress
  panel.hidden = false
  cancel.focus()
}).catch(() => decide('cancel'))

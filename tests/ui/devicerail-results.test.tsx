import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import type { DeviceMacroRun, RailDevice } from '../../src/shared/device-rail'
import { DeviceMacros } from '../../src/renderer/devicerail/DeviceMacros'
import { useDeviceRail } from '../../src/renderer/devicerail/useDeviceRail'

const qa: RailDevice = {
  id: 'qa', name: 'QA-03', host: 'qa.example', port: 22, favorite: false,
  location: '', description: '', service: { kind: 'none' },
  macros: [{ id: 'health', name: '상태 확인', commands: 'uptime' }, { id: 'version', name: '버전 확인', commands: 'node --version' }],
}
const dev: RailDevice = { ...qa, id: 'dev', name: 'DEV-API', host: 'dev.example' }
const start = Date.parse('2026-11-28T06:42:08Z')
const finish = Date.parse('2026-11-28T06:42:10Z')
const cappedOutput = '123456789abcdef\n'.repeat(2048)
const version: DeviceMacroRun = {
  id: 'version-1', deviceId: 'qa', macroId: 'version', macroName: '버전 확인',
  deviceName: '이전 QA 이름', host: '2001:db8::23', port: 2222, account: 'qa-user',
  phase: 'succeeded', startedAt: start, finishedAt: finish, exitCode: 0, message: '종료 코드 0',
  stdout: 'v24.22.3\nsecond line\n', stderr: '', truncated: false,
}
const health: DeviceMacroRun = {
  ...version, id: 'health-1', macroId: 'health', macroName: '상태 확인',
  startedAt: start - 8000, finishedAt: start - 7000, stdout: 'up 4 days\n',
}

function Panel({ qaRuns, devRuns = [], device = qa }: { qaRuns: DeviceMacroRun[]; devRuns?: DeviceMacroRun[]; device?: RailDevice }) {
  const rail = useDeviceRail(false)
  const snapshot = { devices: [qa, dev], health: {}, macroState: { qa: { runs: qaRuns }, dev: { runs: devRuns } } }
  return <DeviceMacros device={device} rail={{ ...rail, snapshot }} edit={() => {}} remove={() => {}}/>
}

function summary(macro: string) {
  const history = within(screen.getByRole('region', { name: '매크로 실행 기록' }))
  return history.getByText(macro, { exact: false, selector: 'summary, summary *' }).closest('summary')!
}

function output(label: string, result: HTMLElement) {
  return within(result).getByRole('heading', { name: label }).nextElementSibling?.textContent
}

it('keeps all results collapsed when the system clock moves backwards', () => {
  const last = { ...health, startedAt: start - 60_000, finishedAt: finish - 60_000 }
  render(<Panel qaRuns={[version, last]}/>)
  expect(summary('상태 확인').closest('details')).not.toHaveAttribute('open')
  expect(summary('버전 확인').closest('details')).not.toHaveAttribute('open')
})

it('shows the captured endpoint, finish time, exit code and standard output under the results heading when opened', async () => {
  render(<Panel qaRuns={[health, version]}/>)
  const line = summary('버전 확인')
  const result = line.closest('details')!
  expect(result).not.toHaveAttribute('open')
  await userEvent.click(line)
  expect(result).toHaveAttribute('open')
  expect(summary('상태 확인').closest('details')).not.toHaveAttribute('open')
  expect(within(line).getByText('성공')).toBeVisible()
  expect(line.querySelector('time')).toHaveAttribute('datetime', '2026-11-28T06:42:10.000Z')
  const body = within(result)
  expect(body.getByText('이전 QA 이름')).toBeVisible()
  expect(body.getByText('[2001:db8::23]:2222')).toBeVisible()
  expect(result).not.toHaveTextContent('qa.example')
  expect(result).toHaveTextContent('qa-user')
  expect(body.getByText('시작').nextElementSibling?.querySelector('time')).toHaveAttribute('datetime', '2026-11-28T06:42:08.000Z')
  expect(body.getByText('종료').nextElementSibling?.querySelector('time')).toHaveAttribute('datetime', '2026-11-28T06:42:10.000Z')
  expect(body.getByText('실행 결과').nextElementSibling).toHaveTextContent(/^성공 · 종료 코드 0$/)
  expect(output('표준 출력', result)).toBe('v24.22.3\nsecond line\n')
  expect(screen.getByRole('heading', { name: '결과' })).toBeVisible()
  expect(within(result).queryByRole('heading', {name:'표준 오류'})).toBeNull()
})

it.each([
  { phase: 'failed', label: '실패', message: 'SSH 연결 또는 인증에 실패했습니다.', stdout: '', stderr: '', exitCode: undefined },
  { phase: 'failed', label: '실패', message: '종료 코드 17', stdout: 'before exit\n', stderr: 'error\n', exitCode: 17 },
  { phase: 'failed', label: '실패', message: '종료 신호 TERM', stdout: '', stderr: '', exitCode: undefined },
  { phase: 'uncertain', label: '결과 확인 필요', message: '연결 종료 · 결과 확인 필요', stdout: cappedOutput, stderr: 'warning\n', truncated: true, exitCode: undefined },
  { phase: 'uncertain', label: '결과 확인 필요', message: '실행 제한 시간 초과 · 결과 확인 필요', stdout: 'partial\n', stderr: '', exitCode: undefined },
  { phase: 'cancelled', label: '취소됨', message: '사용자가 연결을 해제했습니다.', stdout: '', stderr: '', exitCode: undefined },
] as const)('opens the saved result of $message and displays only the reported status, code and output', async ({ label, ...saved }) => {
  const run = { ...version, ...saved }
  render(<Panel qaRuns={[run]}/>)
  const line = summary('버전 확인')
  const result = line.closest('details')!
  expect(result).not.toHaveAttribute('open')
  await userEvent.click(line)
  expect(result).toHaveAttribute('open')
  expect(within(line).getByText(label)).toBeVisible()
  const detail = within(result).getByText('실행 결과').nextElementSibling
  expect(detail?.textContent).toBe(saved.phase === 'uncertain' ? saved.message : label + ' · ' + saved.message)
  expect(output('표준 출력', result)).toBe(saved.stdout || '출력 없음')
  expect(within(result).queryByRole('heading', {name:'표준 오류'})).toBeNull()
  if (saved.stderr) expect(result.textContent).not.toContain(saved.stderr)
  expect(Boolean(within(result).queryByText('출력이 길어 일부만 표시합니다.'))).toBe(run.truncated)
})

it('names the run button for the server and macro, and shows every pending phase with the start time and execution lock', () => {
  const { rerender } = render(<Panel qaRuns={[]}/>)
  expect(screen.getByRole('button', { name: 'QA-03 버전 확인 실행' })).toHaveTextContent(/^실행$/)
  const phases = [
    ['connecting', '연결 중'], ['host-key', '호스트 키 확인'], ['login', '로그인 대기'], ['running', '실행 중'], ['input', '입력 대기'], ['debug-password', '디버그 비밀번호 대기'],
  ] as const
  for (const [phase, label] of phases) {
    const run: DeviceMacroRun = {
      id: 'pending', macroId: 'health', macroName: '상태 확인', deviceId: 'qa', deviceName: qa.name,
      host: qa.host, port: qa.port, phase, fingerprint: 'SHA256:test', startedAt: start, stdout: '', stderr: '', truncated: false,
    }
    rerender(<Panel qaRuns={[run]}/>)
    const line = summary('상태 확인')
    expect(within(line).getByText(label)).toBeVisible()
    expect(line.querySelector('time')).toHaveAttribute('datetime', '2026-11-28T06:42:08.000Z')
    expect(within(line.closest('details')!).queryByText('종료')).toBeNull()
    expect(screen.getByRole('button', { name: 'QA-03 버전 확인 실행' })).toBeDisabled()
  }
})

it.each(['succeeded', 'failed'] as const)('opens a new run, respects manual collapse during %s and reopens on rerun', async phase => {
  const user = userEvent.setup()
  const { rerender } = render(<Panel qaRuns={[health]}/>)
  const opened = () => summary('버전 확인').closest('details')!
  const running: DeviceMacroRun = { ...version, phase: 'running', finishedAt: undefined, exitCode: undefined, message: undefined }
  rerender(<Panel qaRuns={[health, running]}/>)
  expect(opened()).toHaveAttribute('open')
  expect(summary('상태 확인').closest('details')).not.toHaveAttribute('open')
  await user.click(summary('버전 확인'))
  rerender(<Panel qaRuns={[health, { ...running, stdout: 'streaming' }]}/>)
  expect(opened()).not.toHaveAttribute('open')
  const completed = { ...version, phase }
  rerender(<Panel qaRuns={[health, completed]}/>)
  expect(opened()).not.toHaveAttribute('open')
  await user.click(summary('상태 확인'))
  rerender(<Panel qaRuns={[health, { ...completed, id: 'another-run' }]}/>)
  expect(opened()).toHaveAttribute('open')
  expect(summary('상태 확인').closest('details')).toHaveAttribute('open')
})

it('keeps keyboard focus on the same summary when the command finishes', async () => {
  const user = userEvent.setup()
  const running: DeviceMacroRun = { ...version, phase: 'running', finishedAt: undefined, exitCode: undefined, message: undefined }
  const { rerender } = render(<Panel qaRuns={[health, running]}/>)
  screen.getByRole('button', { name: '버전 확인 삭제' }).focus()
  await user.tab()
  expect(summary('상태 확인')).toHaveFocus()
  await user.tab()
  expect(summary('버전 확인')).toHaveFocus()
  rerender(<Panel qaRuns={[health, version]}/>)
  expect(summary('버전 확인')).toHaveFocus()
  await user.tab({shift:true})
  expect(summary('상태 확인')).toHaveFocus()
})

it('starts with collapsed results when the selected server changes', async () => {
  const runs = {qaRuns:[health, version], devRuns:[{...version, deviceId:'dev', id:'dev-run'}]}
  const {rerender} = render(<Panel {...runs}/>)
  await userEvent.click(summary('버전 확인'))
  rerender(<Panel {...runs} device={dev}/>)
  expect(summary('버전 확인').closest('details')).not.toHaveAttribute('open')
  rerender(<Panel {...runs}/>)
  expect(summary('버전 확인').closest('details')).not.toHaveAttribute('open')
})

it('keeps the run control visible and disabled until an imported attachment is selected', () => {
  const missing = {...qa, macros:[{...qa.macros[0], requiresStartup:true}]}
  render(<Panel qaRuns={[]} device={missing}/>)
  const run = screen.getByRole('button', {name:'QA-03 상태 확인 실행'})
  expect(run).toBeDisabled()
  expect(run.closest('li')).toHaveTextContent('시작 파일 다시 선택')
  expect(screen.getByRole('button', {name:'상태 확인 수정'})).toBeEnabled()
})

it('follows the current run through its last chunk and keeps history at the reading position', async () => {
  const running: DeviceMacroRun = { ...version, phase: 'running', finishedAt: undefined, stdout: '' }
  const {rerender} = render(<Panel qaRuns={[health, running]}/>)
  const live = summary('버전 확인').closest('details')!.querySelector('pre')!
  Object.defineProperty(live, 'scrollHeight', {value: 420})
  const streamed = { ...running, stdout: 'next line' }
  rerender(<Panel qaRuns={[health, streamed]}/>)
  expect(live.scrollTop).toBe(420)
  live.scrollTop = 0
  rerender(<Panel qaRuns={[health, version]}/>)
  expect(live.scrollTop).toBe(420)
  live.scrollTop = 0
  const delayedOutput = {...version, stdout: version.stdout + 'PTY tail'}
  rerender(<Panel qaRuns={[health, delayedOutput]}/>)
  expect(live.scrollTop).toBe(420)
  await userEvent.click(summary('상태 확인'))
  const previous = summary('상태 확인').closest('details')!.querySelector('pre')!
  Object.defineProperty(previous, 'scrollHeight', {value: 730})
  previous.scrollTop = 50
  rerender(<Panel qaRuns={[health, version]} devRuns={[{...running, deviceId:'dev'}]}/>)
  expect(previous.scrollTop).toBe(50)
})

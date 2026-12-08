import { tr } from '../../shared/locale'
import {postRailBusy, type PrRunState} from '../../shared/postrail-run'

const phases = {
  idle: '실행 대기',
  authenticating: '인증 준비 중',
  running: '전송 중',
  stopping: '중지 중',
  completed: '실행 완료',
  stopped: '실행 중지',
  failed: '실행 실패',
}

export function formatPostRailStatus(run:PrRunState|null) {
  if (!run || run.phase === 'idle') return tr(phases.idle)
  const fields = [tr(phases[run.phase]), tr('{0} / {1}회 완료', run.completed, run.total)]
  if (run.failed !== '0') fields.push(tr('실패 {0}건', run.failed))
  if (run.uncertain !== '0') fields.push(tr('결과 확인 필요 {0}건', run.uncertain))
  if (!postRailBusy(run.phase) && BigInt(run.completed)<BigInt(run.total)) {
    fields.push(tr('미전송 {0}건', BigInt(run.total)-BigInt(run.completed)))
  }
  return fields.join(' · ')
}

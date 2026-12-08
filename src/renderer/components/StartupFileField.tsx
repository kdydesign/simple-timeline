import { tr } from '../../shared/locale'
import { useId } from 'react'
import './startup-file-field.css'

const example = `# workrail-user: <아이디>
# workrail-password: <비밀번호>
키워드1
sleep 2
키워드2`

export function StartupFileField({fileName, missing = false, disabled, onPick, onRemove}: {
  fileName?: string
  missing?: boolean
  disabled: boolean
  onPick: () => void
  onRemove: () => void
}) {
  const nameId = useId()
  const missingId = useId()
  return <>
    <div className="startup-file-field" role="group" aria-label={tr("시작 파일")}>
      <span className="startup-file-label">{tr("시작 파일")} <small>{tr("(선택)")}</small></span>
      <span className="startup-file-name" id={nameId} title={fileName}>{fileName ?? tr("선택한 파일 없음")}</span>
      <button type="button" className="workrail-control" aria-label={tr("시작 파일 가져오기")}
        title={tr("UTF-8 파일의 첫 두 줄에 # workrail-user: 아이디와 # workrail-password: 비밀번호를 적으세요. 셋째 줄부터는 기본 셸에서 사용할 명령을 한 줄에 하나씩 적으세요.")}
        aria-describedby={missing ? `${nameId} ${missingId}` : nameId}
        disabled={disabled} onClick={onPick}>{tr("가져오기")}</button>
      {(fileName || missing) && <button type="button" className="workrail-control" aria-label={tr("시작 파일 제거")}
        disabled={disabled} onClick={onRemove}>×</button>}
      {missing && <small className="startup-file-missing" id={missingId}>{tr("시작 파일을 다시 선택하세요.")}</small>}
    </div>
    <div className="startup-file-guide">
      <strong>{tr("시작 파일 작성 예시")}</strong>
      <pre><code>{tr(example)}</code></pre>
      <p>{tr("UTF-8로 저장하세요. SSH 로그인 후 셋째 줄부터 한 줄씩 Enter로 전송합니다.")} <code>sleep 2</code>{tr("는 다음 줄을 보내기 전에 2초 기다립니다.")}</p>
      {fileName && <p>{tr("원본 파일을 수정했다면 다시 가져와 저장하세요.")}</p>}
    </div>
  </>
}

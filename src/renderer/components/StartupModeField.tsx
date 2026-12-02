import {useId} from 'react'
import {Select} from './Select'

const options = [
  {value:'lines', label:'인증 후 줄별 전송'},
  {value:'prompt', label:'기존 프롬프트 대기'},
]

export function StartupModeField({lines, change, disabled, hint = '추가 인증은 직접 마치세요. 셸이 준비되면 작업 명령을 차례로 보냅니다. sleep 0.5는 0.5초 대기합니다.'}: {
  lines:boolean; change:(lines:boolean) => void; disabled:boolean; hint?:string
}) {
  const id = useId()
  return <div>
    <label htmlFor={id}>시작 파일 전송 방식</label>
    <Select id={id} label="시작 파일 전송 방식" value={lines ? 'lines' : 'prompt'} options={options}
      disabled={disabled} onChange={value => change(value === 'lines')} compact/>
    {lines && <small>{hint}</small>}
  </div>
}

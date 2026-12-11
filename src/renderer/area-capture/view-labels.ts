export const viewLabels = {
  ko: {
    record: '영역 녹화', screenshot: '스크린샷', preparing: '녹화 준비 중', recording: '녹화 중', stop: '녹화 종료',
    select: '드래그하여 녹화 영역을 선택하세요.', adjust: '가장자리나 모서리를 끌어 영역을 조절하세요.',
    snap: '드래그를 놓으면 캡처합니다.', reuse: '이전 영역', start: '녹화 시작', cancel: '취소',
    handles: ['왼쪽 위', '위', '오른쪽 위', '왼쪽', '오른쪽', '왼쪽 아래', '아래', '오른쪽 아래'],
    resize: (side: string) => side + ' 크기 조절 (방향키)',
  },
  en: {
    record: 'Area recording', screenshot: 'Screenshot', preparing: 'Preparing', recording: 'Recording', stop: 'Stop',
    select: 'Drag to select the recording area.', adjust: 'Drag an edge or corner to adjust the area.',
    snap: 'Release the drag to take a screenshot.', reuse: 'Previous area', start: 'Start recording', cancel: 'Cancel',
    handles: ['Top left', 'Top', 'Top right', 'Left', 'Right', 'Bottom left', 'Bottom', 'Bottom right'],
    resize: (side: string) => 'Resize ' + side.toLowerCase() + ' (arrow keys)',
  },
  ja: {
    record: '範囲録画', screenshot: 'スクリーンショット', preparing: '録画準備中', recording: '録画中', stop: '録画終了',
    select: 'ドラッグして録画範囲を選択してください。', adjust: '辺や角をドラッグして範囲を調整してください。',
    snap: 'ドラッグを離すと撮影します。', reuse: '前回の範囲', start: '録画開始', cancel: 'キャンセル',
    handles: ['左上', '上', '右上', '左', '右', '左下', '下', '右下'],
    resize: (side: string) => side + 'のサイズを調整（矢印キー）',
  },
  'zh-CN': {
    record: '区域录制', screenshot: '截图', preparing: '准备录制', recording: '录制中', stop: '停止录制',
    select: '拖动以选择录制区域。', adjust: '拖动边缘或角点来调整区域。',
    snap: '松开鼠标即可截图。', reuse: '上次区域', start: '开始录制', cancel: '取消',
    handles: ['左上', '上', '右上', '左', '右', '左下', '下', '右下'],
    resize: (side: string) => '调整' + side + '大小（方向键）',
  },
}

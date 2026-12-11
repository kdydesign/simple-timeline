export const widgetTitles = {
  today:'오늘의 일정', environment:'내 개발 환경', sharing:'PlanRail 상태', node:'Node 작업',
  post:'PostRail 즐겨찾기', device:'DeviceRail 즐겨찾기', capture:'영역 캡처', file:'FileRail 서버',
} as const

export type WidgetId = keyof typeof widgetTitles
export type WidgetSize = {width?:number; height?:number}
export const widgetOrder = Object.keys(widgetTitles) as WidgetId[]
export const layoutKey = 'workrail.home.layout.v1'
export interface HomeLayout {
  order:WidgetId[]
  hidden:WidgetId[]
  sizes:Partial<Record<WidgetId, WidgetSize>>
}

export function defaultLayout(): HomeLayout {
  return {order:[...widgetOrder], hidden:[], sizes:{}}
}

function ids(value: unknown): WidgetId[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((id): id is WidgetId => typeof id === 'string' && Object.hasOwn(widgetTitles, id)))]
}

export function limitWidth(width: number) { return Math.min(100, Math.max(15, Math.round(width * 10) / 10)) }
export function limitHeight(height: number) { return Math.min(1800, Math.max(96, Math.round(height))) }

export function readLayout(): HomeLayout {
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey) ?? 'null')
    const order = ids(saved?.order)
    const fileIndex = order.indexOf('file')
    if (fileIndex !== -1 && !order.includes('capture')) order.splice(fileIndex, 0, 'capture')
    const sizes:HomeLayout['sizes'] = {}
    for (const id of widgetOrder) {
      const size = saved?.sizes?.[id]
      if (!size) continue
      const entry:WidgetSize = {}
      if (Number.isFinite(size.width)) entry.width = limitWidth(size.width)
      if (Number.isFinite(size.height)) entry.height = limitHeight(size.height)
      sizes[id] = entry
    }
    return {order:[...order, ...widgetOrder.filter(id => !order.includes(id))], hidden:ids(saved?.hidden), sizes}
  } catch { return defaultLayout() }
}

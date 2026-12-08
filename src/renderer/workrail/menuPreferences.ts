export const toolNames = {
  home: 'Home', planrail: 'PlanRail', node: 'NodeRail', termrail: 'TermRail',
  postrail: 'PostRail', devicerail: 'DeviceRail', filerail: 'FileRail',
} as const
export type WorkRailTool = keyof typeof toolNames
const defaultOrder = Object.keys(toolNames) as WorkRailTool[]
export interface MenuPreferences { order: WorkRailTool[]; hidden: WorkRailTool[] }

const key = 'workrail.menu.v1'
export function defaultMenu(): MenuPreferences { return {order: [...defaultOrder], hidden: []} }

function optionalTools(value: unknown): WorkRailTool[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((id): id is WorkRailTool =>
    typeof id === 'string' && id !== 'home' && Object.hasOwn(toolNames, id)))]
}
export function readMenu(): MenuPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    const order: WorkRailTool[] = ['home', ...optionalTools(value?.order)]
    return {order: [...order, ...defaultOrder.filter(tool => !order.includes(tool))], hidden: optionalTools(value?.hidden)}
  } catch { return defaultMenu() }
}
export function writeMenu(value: MenuPreferences) { localStorage.setItem(key, JSON.stringify(value)) }

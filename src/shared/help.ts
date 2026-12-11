export const helpChannel = 'help:command'
export const helpOpened = 'help:opened'
// Keep the settings entry key so its existing reading position opens in 공통.
export const helpSectionIds = ['settings','home','planrail','noderail','termrail','postrail','devicerail','filerail'] as const
export type HelpSection = typeof helpSectionIds[number]
export const helpSectionLabels:Record<HelpSection,string>={home:'Home',planrail:'PlanRail',noderail:'NodeRail',termrail:'TermRail',postrail:'PostRail',devicerail:'DeviceRail',filerail:'FileRail',settings:'공통'}
export const isHelpSection = (value:unknown):value is HelpSection => helpSectionIds.some(id=>id===value)
export const helpTopicIds = [
 'workrail-start', 'notifications-mute', 'settings', 'personal-holidays', 'window-tray',
 'installation', 'help-reading', 'troubleshoot-notifications',
 'workrail-home', 'home-today', 'home-node', 'home-requests', 'home-area-capture', 'device-favorites',
 'app-overview', 'projects', 'schedules', 'gantt-navigation', 'schedule-drag',
 'calendar', 'calendar-dates', 'personal-reminders', 'saving-errors', 'getting-started',
 'host-start', 'host-participants', 'shared-holidays', 'host-projects', 'host-access',
 'host-updates', 'member-connect', 'member-sync', 'member-reminders', 'member-updates',
 'member-disconnect', 'troubleshoot-connection', 'troubleshoot-updates',
 'node-management', 'node-catalog', 'node-environments', 'node-install', 'node-operation-log',
 'ssh-terminal', 'ssh-host-key', 'ssh-layout', 'ssh-windows', 'ssh-startup-file',
 'ssh-startup-login', 'ssh-clipboard',
 'postrail-requests', 'postrail-library', 'postrail-environments', 'postrail-login', 'postrail-parameters',
 'postrail-body', 'postrail-repeat', 'postrail-results', 'postrail-console', 'postrail-transfer',
 'device-status', 'device-register', 'device-alerts', 'device-transfer', 'device-ssh',
 'device-macros', 'file-servers', 'file-transfers', 'menu-preferences',
] as const
export type HelpTopicId = typeof helpTopicIds[number]
interface LegacyHelpReading {topicId:HelpTopicId;query:string;scrollTop:number}
export interface HelpReadingState extends LegacyHelpReading {section:HelpSection}
export type HelpCommand = 'state'|'navigate'|'remember'|'minimize'|'toggle-maximize'|'close'|'ready'
export interface HelpReply {ok:boolean;reading?:HelpReadingState;readings?:Partial<Record<HelpSection,HelpReadingState>>;version?:string;maximized?:boolean;openId?:number}
export interface HelpApi {command(command:HelpCommand,reading?:HelpReadingState|number,openId?:number):Promise<HelpReply>;onOpen?(listener:()=>void):()=>void}
export function initialHelpTopic(role:string,section?:HelpSection):HelpTopicId {
 if(section)return ({home:'workrail-home',planrail:'app-overview',noderail:'node-management',termrail:'ssh-terminal',postrail:'postrail-requests',devicerail:'device-status',filerail:'file-servers',settings:'settings'} as const)[section]
 return role==='host'?'host-start':role==='member'?'member-connect':'app-overview'
}
function validReadingFields(value:unknown,keyCount:number):value is LegacyHelpReading {
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const s=value as LegacyHelpReading
 return Object.keys(s).length===keyCount&&helpTopicIds.includes(s.topicId)&&typeof s.query==='string'&&s.query.length<=200&&Number.isFinite(s.scrollTop)&&s.scrollTop>=0&&s.scrollTop<=1e7
}
export function validLegacyHelpReading(value:unknown):value is LegacyHelpReading {
 return validReadingFields(value,3)
}
export function validHelpReading(value:unknown):value is HelpReadingState {
 return validReadingFields(value,4)&&'section' in value&&isHelpSection(value.section)
}

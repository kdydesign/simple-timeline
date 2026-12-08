import { tr } from '../../shared/locale'
import {restoreFocus} from '../state/restoreFocus';
import {useState,useEffect,useRef,type ReactNode} from 'react';
import {parseBusinessDate} from '../../domain/date';
import {shiftSelectedDate} from '../state/dateNavigation';
import {DatePicker} from './DatePicker';
import {IconButton} from './Icon';
import {Popover} from './Popover';
import {Button} from './ui/button';
export function Toolbar({selectedDate,onDate,onInvalid,canEdit,hasProjects,onProject,onSchedule,onProjects,projectsOpen,mode,onMode,onToday,projectList,sharingSync,filter,onFilter}: {
 sharingSync?:ReactNode;filter?:string;onFilter?:(value:"all"|"personal"|"shared")=>void;selectedDate:string;onDate:(date:string)=>void;onInvalid:()=>void;canEdit:boolean;hasProjects:boolean;onProject:()=>void;onSchedule:()=>void;onProjects:(open:boolean)=>void;projectsOpen:boolean;mode:'gantt'|'calendar';onMode:(mode:'gantt'|'calendar')=>void;onToday?:()=>void;projectList?:ReactNode;
}) {
 const [text,setText]=useState(selectedDate);
 const folder=useRef<HTMLSpanElement>(null);
 useEffect(()=>{setText(selectedDate)},[selectedDate]);
 useEffect(()=>{if(projectsOpen)folder.current?.querySelector<HTMLElement>('.project-popup button')?.focus()},[projectsOpen]);
 const apply=(value:string,origin?:"blur")=>{if(origin==="blur" && value===selectedDate)return;try{onDate(parseBusinessDate(value))}catch{setText(selectedDate);onInvalid()}};
 const closeProjects=(restore:boolean)=>{onProjects(false);if(restore)restoreFocus(folder.current?.querySelector<HTMLElement>('[data-project-trigger]'))};
 return <header className="toolbar">
 <span ref={folder} className="project-anchor"><IconButton tooltip icon="folder" label={tr("프로젝트 목록")} data-project-trigger aria-expanded={projectsOpen} aria-controls="project-popup" onClick={()=>onProjects(!projectsOpen)}/>
 {projectsOpen&&<Popover id="project-popup" anchor={folder} onClose={closeProjects} label={tr("프로젝트 목록")} role="region" className="project-popup" width={290} height={442}>
 <div className="project-popup-heading"><h2>{tr("프로젝트 목록")}</h2><IconButton icon="close" label={tr("목록 닫기")} onClick={()=>closeProjects(true)}/></div>
 {projectList}
 <div className="project-popup-footer"><IconButton icon="project" label={tr("프로젝트 추가")} className="primary" disabled={!canEdit} onClick={()=>{onProjects(false);onProject()}}/></div>
 </Popover>}</span>
 <span className="toolbar-view-title">{mode==='gantt'?tr("전체 일정"):tr("월간 달력")}</span>
 {sharingSync}
 <nav aria-label={tr("조회 모드")} className="mode-switch"><IconButton tooltip icon="gantt" label={tr("간트")} aria-pressed={mode==='gantt'} onClick={()=>onMode('gantt')}/><IconButton tooltip icon="calendar" label={tr("달력")} aria-pressed={mode==='calendar'} onClick={()=>onMode('calendar')}/></nav>
 <nav aria-label={tr("조회 날짜")} className="month-controls"><IconButton icon="left" label={tr("이전 달")} disabled={!shiftSelectedDate(selectedDate,-1)} onClick={()=>onDate(shiftSelectedDate(selectedDate,-1)!)}/>
 <span className="month-input" data-update-dirty={text!==selectedDate}><DatePicker id="selected-date" label={tr("선택 날짜")} value={text} onChange={setText} onCommit={apply} noIcon/></span>
 <IconButton icon="right" label={tr("다음 달")} disabled={!shiftSelectedDate(selectedDate,1)} onClick={()=>onDate(shiftSelectedDate(selectedDate,1)!)}/><IconButton tooltip icon="today" label={tr("오늘")} onClick={onToday}/></nav>
 {onFilter&&<div className="sharing-filter" role="group" aria-label={tr("프로젝트 필터")}>{([["all",tr("전체")],["personal",tr("개인")],["shared",tr("공유")]] as const).map(([value,label])=><Button key={value} type="button" variant="ghost" aria-pressed={filter===value} onClick={()=>onFilter(value)}>{label}</Button>)}</div>}
 <div className="header-actions"><IconButton tooltip icon="project" label={tr("프로젝트 추가")} data-focus="project-add" disabled={!canEdit} onClick={onProject}/><IconButton tooltip icon="plus" label={tr("일정 추가")} className="primary" data-focus="schedule-add" disabled={!canEdit||!hasProjects} onClick={onSchedule}/></div>
 </header>
}

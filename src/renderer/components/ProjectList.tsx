import { tr } from '../../shared/locale'
import {useMemo} from 'react';
import type {Project,TimelineSnapshot} from '../../shared/types';
import {indexSnapshot} from '../../visualization/presentation';
import {IconButton} from './Icon';
export function ProjectList({snapshot,disabled,onProject,onAdd,onDelete}:{snapshot:TimelineSnapshot;disabled:boolean;onProject:(p:Project)=>void;onAdd:(p:Project)=>void;onDelete?:(p:Project)=>void}) {
 const index=useMemo(()=>indexSnapshot(snapshot),[snapshot]);
 return <div className="project-scroll" tabIndex={0} aria-label={tr("프로젝트 목록 스크롤")}>
 {!index.projects.length&&<p className="empty-projects">{tr("프로젝트를 추가해 일정을 관리하세요")}</p>}
 {index.projects.map(p=><div className="project-list-row" key={p.id}>
  <span className="color-dot" style={{backgroundColor:p.color}}/>
  <button className="project-list-name" data-focus={`project:${p.id}`} aria-label={tr("{0} 편집", index.projectLabel(p))} disabled={disabled} onClick={()=>onProject(p)}><strong>{index.projectLabel(p)}</strong><small>{p.sharing?(p.sharing==='member'?tr("공유 · 조회 전용 · "):tr("공유 · ")):tr("개인 · ")}{p.participants.join(' · ')||tr("참여자 없음")} {tr("· 일정")} {index.byProject.get(p.id)?.length??0}{tr("개")}</small></button>
  <IconButton icon="plus" label={tr("{0}에 일정 추가", index.projectLabel(p))} data-focus={`add:${p.id}`} disabled={disabled||p.sharing==='member'} onClick={()=>onAdd(p)}/>
  {onDelete&&<IconButton icon="trash" className="danger" label={tr("{0} 삭제", index.projectLabel(p))} disabled={disabled||p.sharing==='member'} onClick={()=>onDelete(p)}/>}
 </div>)}
 </div>
}

import type { WorkRailTool } from './menuPreferences'

const paths: Record<WorkRailTool, string> = {
  home: 'M3 10.5 12 3l9 7.5v10H15v-6h-6v6H3z',
  planrail: 'M3.5 3.5v17M7 6h8M10 12h8M13 18h8',
  termrail: 'M3 4h18v16H3z M6 8l3 3-3 3 M12 15h5',
  filerail: 'M9 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4l3 3h9a2 2 0 0 1 2 2v1 M12 10v4h4 M12 14l1.5-1.6a5 5 0 0 1 8 1.5 M22 22v-4h-4 M22 18l-1.5 1.6a5 5 0 0 1-8-1.5',
  devicerail: 'M3 3h18v7H3z M3 14h18v7H3z M6 6.5h1m3 0h1 M6 17.5h1m3 0h1',
  postrail: 'M3 7h16m-5-4 5 4-5 4M21 17H5m5-4-5 4 5 4',
  node: 'm12 2 8.7 5v10L12 22l-8.7-5V7z M9 15.5v-7l6 7v-7',
}

export function ToolIcon({ tool, size = 20 }: { tool: WorkRailTool; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={paths[tool]} />
    </svg>
  )
}

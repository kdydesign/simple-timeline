import type {FileRailApi, FileRailEntry, FileRailLocation} from '../../shared/filerail'
import {errorMessage} from './Dialogs'

export type FileDeletion = {
  kind: 'delete'
  location: FileRailLocation
  entries: FileRailEntry[]
  progress?: {completed: number; error?: string}
}

export async function deleteEntries(
  api: FileRailApi, deletion: FileDeletion, update: (next: FileDeletion) => void, refresh: () => Promise<void>
) {
  let completed = deletion.progress?.completed ?? 0
  try {
    while (completed < deletion.entries.length) {
      update({...deletion, progress:{completed}})
      await api.remove(deletion.location, deletion.entries[completed].name, true)
      completed++
    }
    update({...deletion, progress:{completed}})
    return true
  } catch (reason) {
    update({...deletion, progress:{completed, error:errorMessage(reason)}})
    return false
  } finally {
    await refresh()
  }
}

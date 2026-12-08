import {useCallback, useEffect, useRef, useState} from 'react'
import type {FileRailApi, FileRailEntry, FileRailListing, FileRailSide} from '../../shared/filerail'
import {errorMessage} from './Dialogs'

export function useExplorer(api: FileRailApi, side: FileRailSide, enabled: boolean, profileId?: string) {
  const [listing, setListing] = useState<FileRailListing>()
  const [selected, select] = useState<string[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [cache, setCache] = useState<Map<string, FileRailEntry[]>>(() => new Map())
  const request = useRef(0)
  const generation = useRef(0)
  const load = useCallback(async (path?: string | {home:true}) => {
    const sequence = ++request.current
    setLoading(true)
    setError('')
    try {
      const target = path === undefined ? {initial:true, profileId} as const : typeof path === 'string' ? {path} : path
      const next = await api.browse(side, target)
      if (sequence !== request.current) return
      setListing(next)
      select([])
      setCache(previous => new Map(previous).set(next.path, next.entries))
    } catch (reason) {
      if (sequence === request.current) setError(errorMessage(reason))
    } finally {
      if (sequence === request.current) setLoading(false)
    }
  }, [api, side, profileId])
  useEffect(() => {
    setListing(undefined)
    setCache(new Map())
    select([])
    setError('')
    setLoading(false)
    if (enabled) void load()
    return () => {request.current++; generation.current++}
  }, [load, enabled])
  async function loadTree(path: string) {
    const epoch = generation.current
    try {
      const next = await api.browse(side, {path})
      if (generation.current === epoch) setCache(previous => new Map(previous).set(next.path, next.entries))
    } catch (reason) {
      if (generation.current === epoch) setError(errorMessage(reason))
    }
  }
  // A finished background transfer may target a folder the user has already left.
  function afterWrite() {
    const sequence = request.current
    return async () => {
      if (listing && sequence === request.current) await load(listing.path)
    }
  }
  return {side, afterWrite, listing, selected, select, loading, error, setError, load, cache, loadTree}
}
export type Explorer = ReturnType<typeof useExplorer>

import { tr } from '../../shared/locale'
import { useCallback, useEffect, useRef, useState } from 'react'
import { serviceObservation } from './DeviceStatus'
import { deviceServices } from '../../shared/device-rail'
import type { DeviceRailApi, DeviceSnapshot, DeviceSnapshotEntry, DeviceStartupSelection, RailDevice } from '../../shared/device-rail'

const empty: DeviceSnapshot = { devices: [], health: {}, macroState: {} }
export function deviceError(cause: unknown) {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : tr("장비 작업을 완료하지 못했습니다.")
}

export function useDeviceRail(enabled = true) {
  const api = enabled ? window.deviceRail : undefined
  const [snapshot, setSnapshot] = useState<DeviceSnapshot>(empty)
  const [selectedId, selectDevice] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [favoriteError, setFavoriteError] = useState('')
  const favoriteRequests = useRef(new Set<string>())
  const [pendingFavorites, setPendingFavorites] = useState<ReadonlySet<string>>(new Set())
  const version = useRef(0)

  const reload = useCallback(async () => {
    if (!api) return
    const sequence = ++version.current
    try {
      const next = await api.snapshot()
      if (sequence === version.current) {
        setSnapshot(next)
        selectDevice(current => next.devices.some(device => device.id === current) ? current : next.devices[0]?.id ?? null)
        setReady(true)
        setError('')
      }
      return next
    } catch (cause) {
      if (sequence === version.current) setError(deviceError(cause))
    }
  }, [api])

  useEffect(() => {
    if (!api) return
    const unsubscribe = api.onChange(() => { void reload() })
    void reload()
    return () => { unsubscribe(); ++version.current }
  }, [api, reload])

  const consoleSince = useCallback((after:number) => api ? api.consoleSince(after) :
    Promise.resolve({firstId:1, entries:[]}), [api])

  function bridge(): DeviceRailApi {
    if (!api) throw new Error(tr("장비 도구를 사용할 수 없습니다."))
    return api
  }
  async function perform(action: (bridge: DeviceRailApi) => Promise<void>) {
    await action(bridge())
    return reload()
  }

  function applyEntry({device, health, macroState}: DeviceSnapshotEntry, creating = false) {
    ++version.current
    setSnapshot(current => {
      const index = current.devices.findIndex(item => item.id === device.id)
      if (index < 0 && !creating) return current
      const devices = current.devices.slice()
      if (index < 0) devices.push(device)
      else devices[index] = device
      return {...current, devices, health:{...current.health, [device.id]:health}, macroState:{...current.macroState, [device.id]:macroState}}
    })
  }

  async function save(device: RailDevice, selection?:DeviceStartupSelection) {
    const committed = selection ? await bridge().save(device,selection) : await bridge().save(device)
    applyEntry(committed, !device.id)
    if (!device.id) selectDevice(committed.device.id)
    void reload()
  }

  async function remove(id: string) {
    await bridge().remove(id)
    ++version.current
    setSnapshot(current => {
      const health = {...current.health}
      const macroState = {...current.macroState}
      delete health[id]
      delete macroState[id]
      return {...current, devices:current.devices.filter(device => device.id !== id), health, macroState}
    })
    selectDevice(current => current === id ? null : current)
    void reload()
  }
  async function toggleFavorite(device: RailDevice) {
    if (favoriteRequests.current.has(device.id)) return
    favoriteRequests.current.add(device.id)
    setPendingFavorites(new Set(favoriteRequests.current))
    setFavoriteError('')
    try {
      const favorite = !device.favorite
      await perform(async bridge => {
        applyEntry(await bridge.setFavorite(device.id, favorite))
      })
    } catch (cause) {
      setFavoriteError(device.name + tr(" 즐겨찾기 · ") + deviceError(cause))
    } finally {
      favoriteRequests.current.delete(device.id)
      setPendingFavorites(new Set(favoriteRequests.current))
    }
  }
  const needsAttention = snapshot.devices.filter(device => {
    const health = snapshot.health[device.id]
    return health?.ssh.state === 'failed' || deviceServices(device).some(service => serviceObservation(health, service.id)?.state === 'failed')
  }).length
  const selected = snapshot.devices.find(item => item.id === selectedId) ?? snapshot.devices[0]
  return { snapshot, selected, selectDevice, needsAttention, consoleSince, ready, available: !!api, error, reload, perform, save, remove,
    pendingFavorites, favoriteError, toggleFavorite }
}
export type DeviceRailController = ReturnType<typeof useDeviceRail>

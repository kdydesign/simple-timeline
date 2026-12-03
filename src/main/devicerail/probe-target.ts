import {deviceServices, type DeviceProbeAxis, type NamedDeviceService, type RailDevice} from '../../shared/device-rail'

export function probeAxes(device: RailDevice): DeviceProbeAxis[] {
  return ['ssh', ...deviceServices(device).map(service => `service:${service.id}` as const)]
}

// Validated definitions are replaced on edit. Index each service array once so a
// complete round (including alert eligibility) scales with the number of checks.
const serviceIndexes = new WeakMap<NamedDeviceService[], Map<string, NamedDeviceService>>()

export function serviceForAxis(device: RailDevice, axis: DeviceProbeAxis) {
  if (axis === 'ssh') return undefined
  const services = device.services
  if (!services) return axis === 'service:legacy' ? deviceServices(device)[0] : undefined
  let index = serviceIndexes.get(services)
  if (!index) {
    index = new Map(services.map(service => [service.id, service]))
    serviceIndexes.set(services, index)
  }
  return index.get(axis.slice('service:'.length))
}

export function axisAlertsEnabled(device: RailDevice, axis: DeviceProbeAxis): boolean {
  return axis === 'ssh' ? Boolean(device.alertsEnabled) : Boolean(serviceForAxis(device, axis)?.alertsEnabled)
}

export function sameProbeTarget(left: RailDevice, right: RailDevice, axis: DeviceProbeAxis): boolean {
  if (axis === 'ssh') return left.host === right.host && left.port === right.port
  const a = serviceForAxis(left, axis)?.check, b = serviceForAxis(right, axis)?.check
  if (!a || !b || a.kind !== b.kind) return false
  return a.kind === 'tcp' ? b.kind === 'tcp' && left.host === right.host && a.port === b.port
    : b.kind === 'http' && a.url === b.url
}

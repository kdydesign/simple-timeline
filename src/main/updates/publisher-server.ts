import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer, type Server } from 'node:https'
import { normalizeIPv4, validatePort } from '../../domain/sharing'
import type { SharingAddress } from '../../shared/sharing'
import { certificatePin, hostServerName, type HostIdentity } from '../sharing/identity'
import { REQUEST_TIMEOUT_MS, SharingNetworkError } from '../sharing/transport'
import type { UpdateCatalog } from './catalog'
import type { PublisherAclEntry } from './publisher-authority'
import { createUpdateRoutes } from './transport'

interface PublisherServerOptions {
  identity: HostIdentity
  catalog: Pick<UpdateCatalog, 'wireStatus' | 'readFile'>
  acl: readonly PublisherAclEntry[]
}

export function createPublisherServer({ identity, catalog, acl }: PublisherServerOptions) {
  let server: Server | undefined
  let binding: Promise<void> | undefined
  let allowed = new Map<string, PublisherAclEntry>()
  const requests = new Map<ServerResponse, PublisherAclEntry>()
  const permitted = (entry: PublisherAclEntry) => {
    const current = allowed.get(entry.tokenHash)
    return current?.deviceId === entry.deviceId && current.installationId === entry.installationId && current.ip === entry.ip
  }
  const setAcl = (entries: readonly PublisherAclEntry[]) => {
    allowed = new Map(entries.map(entry => [entry.tokenHash, { ...entry }]))
    for (const [res, entry] of requests) if (!permitted(entry)) res.destroy()
  }
  setAcl(acl)
  const routes = createUpdateRoutes({
    wireStatus(_pin,target) {
      const status = catalog.wireStatus(identity.pin,target)
      return { ...status, hostId: identity.hostId, publication: status.publication && { ...status.publication, hostId: identity.hostId } }
    },
    readFile: (releaseId, id) => catalog.readFile(releaseId, id, identity.pin),
  })
  const handle = async (instance: Server, req: IncomingMessage, res: ServerResponse) => {
    try {
      if (!req.url?.startsWith('/v1/updates/')) throw new SharingNetworkError('NOT_FOUND', 404)
      const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
      const entry = token && allowed.get(createHash('sha256').update(token).digest('hex'))
      if (!entry || entry.ip !== req.socket.remoteAddress) throw new SharingNetworkError('UNAUTHORIZED', 401)
      requests.set(res, entry)
      res.once('close', () => requests.delete(res))
      await routes(req, res, () => {
        if (server !== instance) throw new SharingNetworkError('ABORTED', 503)
        if (!permitted(entry)) throw new SharingNetworkError('REVOKED', 403)
        return { id: entry.deviceId }
      })
    } catch (error) {
      if (res.headersSent || res.destroyed) { res.destroy(); return }
      const failure = error instanceof SharingNetworkError ? error : new SharingNetworkError('UNAVAILABLE', 503)
      res.writeHead(failure.status ?? 503, { 'content-type': 'application/json', 'cache-control': 'no-store', connection: 'close' })
      res.end(JSON.stringify({ code: failure.code }))
    }
  }
  return {
    setAcl,
    async start(address: string, port: number): Promise<SharingAddress> {
      if (server) throw new SharingNetworkError('ALREADY_STARTED')
      address = normalizeIPv4(address)
      if (address === '0.0.0.0' || Number(address.split('.')[0]) >= 224) throw new SharingNetworkError('INVALID_ADDRESS')
      if (port !== 0 || !address.startsWith('127.')) validatePort(port)
      if (identity.serverName !== hostServerName(identity.hostId) || certificatePin(identity.certificate) !== identity.pin) throw new SharingNetworkError('TLS_UNTRUSTED')
      const instance = createServer({
        cert: identity.certificate, key: identity.privateKey, minVersion: 'TLSv1.2',
        handshakeTimeout: REQUEST_TIMEOUT_MS, requestTimeout: REQUEST_TIMEOUT_MS, headersTimeout: REQUEST_TIMEOUT_MS,
        connectionsCheckingInterval: 1000, maxHeaderSize: 16384,
      }, (req, res) => { void handle(instance, req, res) })
      instance.maxConnections = 64
      instance.on('secureConnection', socket => socket.setTimeout(REQUEST_TIMEOUT_MS, () => socket.destroy()))
      server = instance
      binding = new Promise<void>((resolve, reject) => {
        instance.once('error', reject)
        instance.listen(port, address, () => { instance.removeListener('error', reject); resolve() })
      })
      try { await binding } catch (error) { if (server === instance) server = undefined; throw error }
      const bound = instance.address()
      if (server !== instance || !bound || typeof bound === 'string') throw new SharingNetworkError('UNAVAILABLE')
      return { address, port: bound.port }
    },
    async stop() {
      const instance = server
      server = undefined
      if (!instance) return
      await binding?.catch(() => {})
      if (!instance.listening) return
      const closed = new Promise<void>(resolve => instance.close(() => resolve()))
      instance.closeAllConnections()
      await closed
    },
  }
}

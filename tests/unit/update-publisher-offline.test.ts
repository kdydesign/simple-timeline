import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createUpdateBundle } from '../../scripts/release/update-bundle.mjs'
import { createSharingHost, hashCredential, type HostStore } from '../../src/main/sharing/host'
import { createHostIdentity } from '../../src/main/sharing/identity'
import { createProtectedSecrets } from '../../src/main/sharing/secrets'
import { pinnedRequest } from '../../src/main/sharing/transport'
import { UpdateCatalog } from '../../src/main/updates/catalog'
import { createPublisherAuthority, type PublisherHostScope, type ReceiverGrant } from '../../src/main/updates/publisher-authority'
import { createPublisherServer } from '../../src/main/updates/publisher-server'
import { createUpdateService } from '../../src/main/updates/service'
import { downloadUpdateFile, readUpdateStatus } from '../../src/main/updates/transport'

const vault = {
  isAsyncEncryptionAvailable: async () => true,
  getSelectedStorageBackend: () => 'test',
  encryptStringAsync: async (text: string) => Buffer.from(text, 'utf8'),
  decryptStringAsync: async (bytes: Buffer) => ({ result: bytes.toString('utf8'), shouldReEncrypt: false }),
}
const authority = (profile: string) => createPublisherAuthority({ profile, secrets: async () => createProtectedSecrets(profile, vault) })

async function writeRelease(directory: string, sourceSha: string, installerBytes: Buffer) {
  const installer = 'WorkRail-1.7.0.exe'
  const sha512 = createHash('sha512').update(installerBytes).digest('base64')
  await mkdir(directory)
  await writeFile(join(directory, installer), installerBytes)
  await writeFile(join(directory, installer + '.blockmap'), 'fixture blockmap')
  await writeFile(join(directory, 'latest.yml'), JSON.stringify({
    version: '1.7.0', path: installer, sha512, files: [{ url: installer, sha512, size: installerBytes.length }],
  }))
  return createUpdateBundle({ directory, manifest: { version: '1.7.0', sourceSha, installer, arch: 'x64', signed: false, validationUpdateOnly: false } })
}

it('publishes after an offline restart and delivers the verified release to both a member and the schedule host', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'workrail-delegated-offline-'))
  const cleanup: Array<() => Promise<void>> = [() => rm(dir, { recursive: true, force: true })]
  const scheduleId = randomUUID(), datasetId = randomUUID()
  const scheduleIdentity = await createHostIdentity(scheduleId)
  const scheduleTokens = [randomBytes(32).toString('hex'), randomBytes(32).toString('hex')]
  const devices = ['Developer', 'Team member'].map((name, i) => ({
    name, id: randomUUID(), installationId: randomUUID(), ip: '127.0.0.' + (i + 2),
    enrollment: hashCredential(scheduleTokens[i]),
  }))
  const [developer, member] = devices
  const team: PublisherHostScope = { hostId: scheduleId, datasetId, address: { address: '127.0.0.1', port: 0 }, devices }
  const hostProfile = join(dir, 'host'), hostAuthority = authority(hostProfile)
  const store = {
    getConfig: () => ({ hostId: scheduleId, datasetId }), listDevices: () => devices, revokePendingCredentials: () => {},
    getDevice: (id: string) => devices.find(d => d.id === id),
    getDeviceInstallationId: (id: string) => devices.find(d => d.id === id)?.installationId,
    findCredential: (hash: string) => {
      const device = devices.find(d => d.enrollment === hash)
      return device && { status: 'active', deviceId: device.id, installationId: device.installationId }
    },
  } as unknown as HostStore
  const schedule = createSharingHost({ identity: scheduleIdentity, store, publisherGrant: id => hostAuthority.grantFor(() => team, id) })
  cleanup.push(() => schedule.stop())
  const memberScope = (device: typeof developer) => ({
    hostId: scheduleId, datasetId, installationId: device.installationId, credentialRef: device.id,
  })
  async function syncAssignment(device: typeof developer, token: string) {
    const response = await pinnedRequest({ address: team.address, trust: scheduleIdentity, localAddress: device.ip, token, path: '/v1/update-designation' })
    expect(response.status).toBe(200)
    return authority(join(dir, device.id)).accept(memberScope(device), (response.body as { grant: unknown }).grant)
  }
  try {
    team.address = await schedule.start('127.0.0.1', 0)
    await hostAuthority.select(() => team, developer.id)
    const formerGrant = await syncAssignment(member, scheduleTokens[1])
    if (formerGrant?.kind !== 'receiver') throw Error('Missing initial receiver grant')
    await hostAuthority.select(() => team, null)
    await hostAuthority.select(() => team, developer.id)
    await syncAssignment(developer, scheduleTokens[0])
    await syncAssignment(member, scheduleTokens[1])
    await schedule.stop()

    // Fresh processes restore the final, synchronized assignment from separate profiles.
    const publisher = await authority(join(dir, developer.id)).restore(memberScope(developer))
    const receiver = await authority(join(dir, member.id)).restore(memberScope(member))
    if (publisher?.kind !== 'publisher' || receiver?.kind !== 'receiver') throw Error('Missing persisted assignment')
    const sourceSha = 'a'.repeat(40)
    const catalog = await UpdateCatalog.open({
      root: join(dir, developer.id, 'catalog', publisher.identity.pin),
      hostId: publisher.identity.hostId, hostVersion: '1.7.0', hostSourceSha: sourceSha,
    })
    const server = createPublisherServer({ identity: publisher.identity, acl: publisher.acl, catalog })
    cleanup.push(() => server.stop())
    await server.start(publisher.address.address, publisher.address.port)
    const bytes = Buffer.from('fixture only - offline publisher package')
    const { zipPath } = await writeRelease(join(dir, 'release'), sourceSha, bytes)
    const source = await createUpdateService({
      root: join(dir, 'source-updates'), version: '1.7.0', catalog: async () => catalog, chooseBundle: async () => zipPath,
      install: async () => { throw Error('Publisher cannot receive') },
    })
    cleanup.push(() => source.dispose())
    const display = { deviceId: developer.id, name: developer.name, ...publisher.address }
    await source.setSharing({ role: 'member', connected: true, catalogId: publisher.identity.pin, publisher: { ...display, isPublisher: true, canDesignate: false } })
    await source.importBundle()
    await source.publish()
    expect(source.getState().host).toMatchObject({ publishing: true, currentVersion: '1.7.0' })

    const checkAndDownload = async (role: 'member' | 'host', connection: ReceiverGrant) => {
      let staged: Buffer | undefined
      const service = await createUpdateService({
        root: join(dir, role + '-updates'), version: '1.6.1',
        install: async input => { staged = await readFile(join(input.directory, 'WorkRail-1.7.0.exe')); return 'dirty' },
      })
      cleanup.push(() => service.dispose())
      await service.setSharing({ role, connected: false, connection, publisher: { ...display, isPublisher: false, canDesignate: role === 'host' } })
      await service.check()
      expect(service.getState()).toMatchObject({ role, host: null, version: '1.7.0', canDownload: true })
      await service.download()
      expect(staged).toEqual(bytes)
      expect(service.getState()).toMatchObject({ phase: 'waiting', canInstall: true })
    }
    await checkAndDownload('member', receiver)
    // The schedule host later boots and reads its own grant, without restarting its sharing listener.
    const returningHost = await authority(hostProfile).hostGrant(() => team)
    if (!returningHost) throw Error('Missing persisted host grant')
    await checkAndDownload('host', returningHost)
    await expect(readUpdateStatus({ ...receiver, token: scheduleTokens[1] })).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    await expect(readUpdateStatus({ ...receiver, token: formerGrant.token })).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    await expect(readUpdateStatus(formerGrant)).rejects.toMatchObject({ code: 'TLS_UNTRUSTED' })
    const published = catalog.wireStatus(publisher.identity.pin).publication
    const file = published?.manifest.files.find(f => f.id === 'installer')
    if (!published || !file) throw Error('Missing installer')
    const destination = join(dir, 'unauthorized-download')
    await expect(downloadUpdateFile({
      ...receiver, token: scheduleTokens[1], releaseId: published.releaseId, file, destination,
    })).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    await expect(readFile(destination)).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    for (const stop of cleanup.reverse()) await stop()
  }
}, 15000)

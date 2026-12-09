import { createHash } from 'node:crypto'
import { Client } from 'ssh2'
import { tr } from '../../shared/locale'
import { isTermRailEndpoint } from '../../shared/termrail-ssh'
import { SshHostKeys } from '../termrail/ssh-host-keys'
import { FileRailServiceError } from './errors'
import { SftpFileSystem } from './filesystem'

export interface FileRailHostKey {
  host: string
  port: number
  fingerprint: string
  previousFingerprint?: string
}

interface Session {
  stop(): void
  remote?: SftpFileSystem
}

interface Login {
  host: string
  port: number
  username: string
}

const closed = () => new FileRailServiceError(tr("SSH 연결이 종료되었습니다."))

export class FileRailSessions {
  private readonly sessions = new Map<string, Session>()
  constructor(private readonly pinFile: string, private readonly onDisconnected?: (tabId: string) => void) {}

  connect(tabId: string, profile: Login, password: string, confirmHost: (key: FileRailHostKey) => Promise<boolean>) {
    if (!isTermRailEndpoint(profile) || typeof profile.username !== 'string' || !profile.username ||
        typeof password !== 'string' || password.length > 4096) throw new FileRailServiceError(tr("이름과 필수 입력값을 확인하세요."))
    this.disconnect(tabId)
    const {host, port, username} = profile
    const pins = new SshHostKeys(this.pinFile, {host, port})
    const client = new Client()
    const secret = Buffer.from(password)
    password = ''
    return new Promise<SftpFileSystem>((resolve, reject) => {
      let deadline: ReturnType<typeof setTimeout>
      let trusted: string | undefined
      let attempted = false
      let finished = false
      const finish = (error: Error, intentional = false) => {
        if (finished) return
        finished = true
        const attached = this.sessions.get(tabId) === session
        if (attached) this.sessions.delete(tabId)
        clearTimeout(deadline)
        secret.fill(0)
        reject(error)
        client.destroy()
        if (attached && session.remote && !intentional) this.onDisconnected?.(tabId)
      }
      const session: Session = {stop: () => finish(closed(), true)}
      this.sessions.set(tabId, session)
      const arm = () => {
        clearTimeout(deadline)
        deadline = setTimeout(() => finish(new FileRailServiceError(tr("SSH 서버 응답 시간이 초과되었습니다."))), 30_000)
        deadline.unref()
      }
      client.on('error', error => finish(new FileRailServiceError(
        (error as Error & {level?: string}).level === 'client-authentication'
          ? tr("SSH 인증에 실패했습니다. 아이디와 비밀번호를 확인하세요.")
          : tr("SSH 서버 연결에 실패했습니다. 주소와 연결 상태를 확인하세요.")
      )))
      client.once('close', () => finish(closed()))
      client.once('ready', () => {
        if (this.sessions.get(tabId) !== session) return
        client.setNoDelay(true)
        client.sftp((error, sftp) => {
          if (this.sessions.get(tabId) !== session) return
          if (error) return finish(new FileRailServiceError(tr("SFTP를 열 수 없습니다. 서버에서 SFTP가 켜져 있는지 확인하세요.")))
          sftp.on('error', () => finish(closed()))
          sftp.once('close', () => finish(closed()))
          sftp.realpath('.', (error, home) => {
            if (this.sessions.get(tabId) !== session) return
            if (error || typeof home !== 'string' || !home.startsWith('/')) {
              return finish(new FileRailServiceError(tr("SFTP 로그인 폴더를 확인할 수 없습니다.")))
            }
            clearTimeout(deadline)
            // The same authenticated server can be open in multiple tabs.
            const identity = JSON.stringify([host.toLowerCase(), port, username])
            session.remote = new SftpFileSystem(sftp, home, identity)
            resolve(session.remote)
          })
        })
      })
      arm()
      try {
        client.connect({
          host, port, username: '', readyTimeout: 0, keepaliveInterval: 30_000, keepaliveCountMax: 3,
          hostVerifier: (key: Buffer, verify: (ok: boolean) => void) => {
            const verifyKey = async () => {
              const fingerprint = 'SHA256:' + createHash('sha256').update(key).digest('base64')
                .replace(/=+$/u, '')
              if (trusted) return trusted === fingerprint
              const previousFingerprint = pins.get()
              if (previousFingerprint !== fingerprint) {
                clearTimeout(deadline)
                const accepted = await confirmHost({host, port, fingerprint, previousFingerprint})
                if (this.sessions.get(tabId) !== session || !accepted) return false
                pins.approve(fingerprint, previousFingerprint)
                arm()
              }
              trusted = fingerprint
              return true
            }
            void verifyKey().then(ok => {
              if (this.sessions.get(tabId) !== session) return
              if (ok) verify(true)
              else finish(new FileRailServiceError(tr("서버 호스트 키가 승인되지 않았습니다.")))
            }, () => finish(new FileRailServiceError(tr("저장된 호스트 키를 확인할 수 없습니다."))))
          },
          authHandler: (_methods, _partial, next) => {
            if (this.sessions.get(tabId) !== session) return
            if (!trusted || attempted) return finish(new FileRailServiceError(tr("SSH 인증에 실패했습니다. 아이디와 비밀번호를 확인하세요.")))
            try {
              if (pins.get() !== trusted) return finish(new FileRailServiceError(tr("호스트 키가 바뀌었습니다. 다시 연결해 확인하세요.")))
            } catch { return finish(new FileRailServiceError(tr("저장된 호스트 키를 확인할 수 없습니다."))) }
            attempted = true
            try {
              // ssh2 copies the password buffer into the wire packet synchronously.
              // @ts-expect-error ssh2 also accepts a Buffer for password authentication.
              next({type: 'password', username, password: secret})
            } finally {
              secret.fill(0)
            }
          },
        })
      } catch {
        finish(new FileRailServiceError(tr("SSH 서버에 연결할 수 없습니다.")))
      }
    })
  }

  remote(tabId: string): SftpFileSystem {
    const fs = this.sessions.get(tabId)?.remote
    if (!fs) throw closed()
    return fs
  }

  // Keep a detached channel alive until its in-flight transfer has cleaned up staged files.
  detach(tabId: string): () => void {
    const session = this.sessions.get(tabId)
    if (!session?.remote) {
      session?.stop()
      return () => {}
    }
    this.sessions.delete(tabId)
    return session.stop
  }

  disconnect(tabId: string) {
    this.sessions.get(tabId)?.stop()
  }

  closeAll() {
    for (const session of this.sessions.values()) session.stop()
  }
}

import type {FileRailServerIdentity} from '../../shared/filerail'

export function serverAddress({host, port}: FileRailServerIdentity) {
  return (host.includes(':') ? '[' + host + ']' : host) + ':' + port
}

export function serverLoginAddress(profile: FileRailServerIdentity) {
  return profile.username + '@' + serverAddress(profile)
}

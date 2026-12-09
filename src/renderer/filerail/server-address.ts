import type {FileRailProfile} from '../../shared/filerail'

export function serverAddress({host, port}: FileRailProfile) {
  return (host.includes(':') ? '[' + host + ']' : host) + ':' + port
}

export function serverLoginAddress(profile: FileRailProfile) {
  return profile.username + '@' + serverAddress(profile)
}

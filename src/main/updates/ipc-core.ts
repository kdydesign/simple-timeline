import { validateSharingIdentity } from '../../domain/sharing'
import type { Result } from '../../shared/types'
import { updateRole, type UpdateState } from '../../shared/updates'
import { failure, toPublicError } from '../errors'
import type { UpdateService } from './service'

const publisherCommands = ['importBundle', 'publish', 'withdraw'] as const
const receiverCommands = ['check', 'download', 'cancel', 'retry', 'install'] as const
type Action = typeof publisherCommands[number] | typeof receiverCommands[number]

export async function dispatchUpdateCommand(service: UpdateService | undefined, args: unknown[], trusted: boolean): Promise<Result<UpdateState>> {
  try {
    const [command, value] = args
    if (!trusted || typeof command !== 'string') throw failure('FORBIDDEN')
    if (!service) throw failure('DB_NOT_READY')
    const state = service.getState()
    if (command === 'acknowledgeOpen') {
      if (args.length !== 2 || typeof value !== 'string' || !/^[a-f0-9-]{36}$/.test(value)) throw failure('FORBIDDEN')
      service.acknowledgeOpen(value)
    } else if (command === 'setPublisher') {
      if (args.length !== 2 || state.editingBlocked || !state.publisher?.canDesignate) throw failure('FORBIDDEN')
      await service.setPublisher(value === null ? null : validateSharingIdentity(value))
    } else {
      if (args.length !== 1) throw failure('FORBIDDEN')
      if (command === 'getState') return { ok: true, data: state }
      const role = updateRole(state)
      const allowed = (role === 'publisher' && publisherCommands.some(action => action === command))
        || (role === 'receiver' && receiverCommands.some(action => action === command))
      if (!allowed || state.editingBlocked) throw failure('FORBIDDEN')
      await service[command as Action]()
    }
    return { ok: true, data: service.getState() }
  } catch (e) { return { ok: false, error: toPublicError(e) } }
}

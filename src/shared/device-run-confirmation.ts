export const deviceConfirmationModelChannel = 'devicerail:confirmation-model'
export const deviceConfirmationDecisionChannel = 'devicerail:confirmation-decision'

export interface DeviceConfirmationModel {
  targetName: string
  targetAddress: string
  macroName: string
}

export type DeviceConfirmationDecision = 'cancel' | 'run'

export interface DeviceRunConfirmationApi {
  getModel(): Promise<DeviceConfirmationModel | null>
  decide(decision: DeviceConfirmationDecision): void
}

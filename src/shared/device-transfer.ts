interface DeviceImportChecks {
  serviceCount:number
  sshAlertsEnabled:boolean
  enabledServices:string[]
}

export interface DeviceImportMatch extends DeviceImportChecks {
  id:string
  name:string
  removedMacros:string[]
  serviceAlertChanges:{name:string; alertsEnabled:boolean}[]
}

export interface DeviceImportRow extends DeviceImportChecks {
  name:string
  host:string
  port:number
  macroCount:number
  matches:DeviceImportMatch[]
}

export interface DeviceImportPreview {
  token:string
  rows:DeviceImportRow[]
  errors:string[]
}

export interface DeviceImportReplacement {row:number; deviceId:string}

export interface DeviceTransferApi {
  exportDevices(ids:string[]):Promise<void>
  previewDeviceImport():Promise<DeviceImportPreview | null>
  applyDeviceImport(token:string, replacements:DeviceImportReplacement[]):Promise<void>
  cancelDeviceImport(token:string):Promise<void>
}

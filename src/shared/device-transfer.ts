export interface DeviceImportRow {
  name:string
  host:string
  port:number
  macroCount:number
  matches:{id:string; name:string; removedMacros:string[]}[]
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

export type PrTransferKind = 'group' | 'request' | 'environment'
export interface PrImportChoice {kind:PrTransferKind; id:string}
export interface PrImportRow extends PrImportChoice {
  name:string
  existing:boolean
  localNext?:{name:string;next:string}[]
  fileNext?:{name:string;next:string}[]
  paths?:string[]
}
export interface PrImportPreview {
  token:string
  rows:PrImportRow[]
  errors:string[]
}

export interface PostRailTransferApi {
  exportLibrary():Promise<void>
  previewImport():Promise<PrImportPreview|null>
  applyImport(token:string, updates:PrImportChoice[]):Promise<void>
  cancelImport(token:string):Promise<void>
}

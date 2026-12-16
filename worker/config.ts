import type { Company, Policy } from '../shared/domain.ts'
import type { BillingAuth } from './auth.ts'
import defaults from '../shared/default-policies.json'

export const defaultCompany:Company={
  name:'Go2clients',
  address:'09, 1st Main Road, East Balaji Nagar, Kallikuppam, Ambattur, Chennai, Greater Chennai, Tamil Nadu – 600053',
  phone:'+91 93637 11811',
  gstin:'33EMWPK2841B2Z1'
}
export const defaultPolicies:Policy[]=defaults
export type Branding={company:Company;logo:string|null;signature:string|null}
export const brandingKey='config/company-settings.json'
export const policiesKey='config/terms-and-conditions.json'
export type Env={
  ASSETS:Fetcher; ARCHIVE:R2Bucket; CONFIG:R2Bucket; ISSUANCE:DurableObjectNamespace
  AUTH:DurableObjectNamespace<BillingAuth>
  AUTH_EMAIL?:string; AUTH_PASSWORD_HASH?:string; SESSION_SECRET?:string; APP_HOST?:string
  INVOICE_SEQUENCE_FLOORS?:string
}
export async function branding(bucket:R2Bucket){
  const result=await bucket.get(brandingKey)
  return {value:result?await result.json<Branding>():{company:defaultCompany,logo:null,signature:null},etag:result?.etag??null}
}
export async function policies(bucket:R2Bucket){
  const result=await bucket.get(policiesKey)
  return {value:result?await result.json<Policy[]>():defaultPolicies,etag:result?.etag??null}
}
export async function saveConfig(bucket:R2Bucket,key:string,value:unknown,etag:string|null){
  return bucket.put(key,JSON.stringify(value),{
    onlyIf:etag===null?{etagDoesNotMatch:'*'}:{etagMatches:etag},
    httpMetadata:{contentType:'application/json'}
  })
}
export function fromBase64(value:string):Uint8Array<ArrayBuffer>{
  return Uint8Array.from(atob(value),char=>char.charCodeAt(0))
}
export function png(value:unknown){
  if(typeof value!=='string' || value.length>2_850_000)throw new Error('Choose a PNG image under 2 MB after processing.')
  const bytes=fromBase64(value)
  const prefix=[137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]
  if(bytes.length<45 || !prefix.every((byte,index)=>bytes[index]===byte))throw new Error('Choose a valid PNG image.')
  const view=new DataView(bytes.buffer)
  const width=view.getUint32(16),height=view.getUint32(20)
  if(!width || !height || width>2000 || height>2000)throw new Error('The image dimensions are unsupported.')
  return bytes
}

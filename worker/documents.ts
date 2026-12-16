import { documentAmounts, documentSchema } from '../shared/forms.ts'
import type { DocumentForm } from '../shared/forms.ts'
import { validGstin } from '../shared/domain.ts'
import type { Kind, Snapshot } from '../shared/domain.ts'
import { renderDocument, SignatureImageError } from '../shared/pdf.ts'
import { branding, png, policies } from './config.ts'
import type { Env } from './config.ts'
import { HttpError } from './http.ts'

export const requestLimit=650_000
export function validateForm(input:unknown,kind:Kind){
  // A form open before the update can still submit its retired product fields.
  const form=input && typeof input==='object' && !Array.isArray(input) ? {...input} : input
  if(form && typeof form==='object' && !Array.isArray(form)){
    Reflect.deleteProperty(form,'product_name')
    Reflect.deleteProperty(form,'product_description')
    if(kind==='estimate')Reflect.deleteProperty(form,'valid_until')
    const lines=Reflect.get(form,'lines')
    if(Array.isArray(lines))Reflect.set(form,'lines',lines.map((line:unknown)=>{
      if(!line || typeof line!=='object' || Array.isArray(line))return line
      const current={...line}
      Reflect.deleteProperty(current,'sac')
      return current
    }))
  }
  const parsed=documentSchema.safeParse(form)
  if(!parsed.success){
    const issue=parsed.error.issues[0]
    throw new HttpError(422,issue.code==='unrecognized_keys'
      ? 'Use the current software and digital services form. Special transactions require separate tax review.'
      : issue.message)
  }
  return parsed.data
}
export type Prepared=Awaited<ReturnType<typeof prepareDocument>>
export async function prepareDocument(env:Env,form:DocumentForm,kind:Kind,final:boolean){
  const [brand,terms]=await Promise.all([branding(env.CONFIG),policies(env.CONFIG)])
  const {company,logo,signature}=brand.value
  if(!validGstin(company.gstin))throw new HttpError(422,'Verify the registered GSTIN in Company Settings.')
  if(!logo)throw new HttpError(422,'Upload the official logo in Company Settings before generating final PDFs.')
  let signatureBytes
  try{signatureBytes=png(signature)}
  catch{throw new HttpError(422,'Upload a valid official founder signature in Company Settings before previewing or generating PDFs.')}
  let amounts
  try{amounts=documentAmounts(form,kind,company.gstin,final)}
  catch(error){throw new HttpError(422,(error as Error).message)}
  const {recipient,notes,supply_state}=form
  const details={recipient,notes,supply_state}
  const shared={number:null,document_date:form.document_date,details,lines:form.lines,
    terms:terms.value,totals:amounts.totals,received:amounts.received,company}
  const snapshot:Snapshot={...shared,kind}
  return {snapshot,logo:logo?png(logo):undefined,signature:signatureBytes}
}
export async function makePdf(prepared:Prepared,number:string,layout:'official'|'review'|'sample'='official'){
  try{
    const bytes=await renderDocument({...prepared.snapshot,number},{logo:prepared.logo,signature:prepared.signature},layout)
    return new Uint8Array(bytes)
  }catch(error){
    if(error instanceof SignatureImageError)throw new HttpError(422,'Upload a valid official founder signature in Company Settings before previewing or generating PDFs.')
    throw new HttpError(503,'The PDF could not be rendered. Verify the uploaded branding and document fields.')
  }
}
/** Reconstruct the previous request fingerprint for recovery during the retry window. */
export function previousInvoiceForm(form:DocumentForm,input:unknown){
  const raw=input as {recipient?:{phone?:unknown};lines?:{sac?:unknown}[]}|null
  const phone=raw?.recipient?.phone
  if(typeof phone!=='string' || !form.lines.every((_,index)=>typeof raw?.lines?.[index]?.sac==='string'))return
  return {
    ...form,recipient:{...form.recipient,phone:phone.trim()},
    lines:form.lines.map(({name,description,...amounts},index)=>({
      name,description,sac:(raw!.lines![index].sac as string).trim(),...amounts
    }))
  }
}


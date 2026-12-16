import { z } from 'zod'
import { calculate, decimal, financialYear, isDomesticSupplyState, taxReviewMessage, today, validGstin } from './domain.ts'
import { normalizePhone, validPhone } from './phone.ts'
import { officialServiceCode } from './services.ts'
import type { Kind } from './domain.ts'

const required = (name:string,max:number) => z.string().trim().min(1,name+' is required.').max(max)
const phone = z.string().refine(validPhone,'Enter a valid phone number.').transform(normalizePhone)
const placeOfSupply = z.string().min(1,'Choose the place of supply.').refine(value=>!value || isDomesticSupplyState(value),taxReviewMessage)
const gstin = z.string().trim().toUpperCase()
const day = z.string().refine(value => /^20\d\d-\d\d-\d\d$/.test(value) &&
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value,'Enter a valid date.')
export const companySchema = z.object({
  name:required('Company name',200),address:required('Company address',2000),phone,
  gstin:gstin.refine(validGstin,'GSTIN checksum failed. Verify the registered GSTIN.')
})
const recipientSchema = z.strictObject({
  name:required('Customer name',200),business:z.string().trim().max(200),address:required('Billing address',2000),
  phone,gstin:gstin.refine(value=>!value || validGstin(value),'Enter a valid GSTIN or leave it blank.').optional()
})
const lineSchema=z.strictObject({
  name:required('Service name',250),description:z.string().max(16000),
  quantity:z.string().max(11),
  rate:required('Service rate',12),discount:z.string().max(14).trim(),
  discount_mode:z.enum(['fixed','percent'])
})
export const policySchema=z.object({title:required('Policy heading',250),text:required('Policy text',20000),enabled:z.boolean()})
export const policiesSchema=z.array(policySchema).min(1).max(60).refine(rows=>rows.some(row=>row.enabled),'Enable at least one policy.')
const baseDocumentSchema=z.strictObject({
  recipient:recipientSchema,document_date:day,
  supply_state:placeOfSupply,notes:z.string().trim().max(16000),
  lines:z.array(lineSchema).min(1,'Add at least one service.').max(100,'Use at most 100 services per document.'),
  received:z.string().max(16)
})
type BaseDocumentForm=z.infer<typeof baseDocumentSchema>
function validateAmounts(value:BaseDocumentForm,ctx:z.RefinementCtx){
  if(isDomesticSupplyState(value.supply_state))value.lines.forEach((line,index)=>{
    try { calculate([line],value,'33') }
    catch(error){ctx.addIssue({code:'custom',path:['lines',index,'rate'],message:(error as Error).message})}
  })
  try { decimal(value.received,2,13) }
  catch { ctx.addIssue({code:'custom',path:['received'],message:'Enter a nonnegative Advance Amount Received in rupees, with up to two decimal places.'}) }
}
export const documentSchema=baseDocumentSchema.superRefine(validateAmounts)
export type DocumentForm=BaseDocumentForm

export function documentAmounts(form:DocumentForm,kind:Kind,supplierGstin:string,final=false){
  const totals=calculate(form.lines,form,supplierGstin)
  const received=kind==='invoice'?Number(decimal(form.received,2,13)):0
  if(received>totals.total)throw new Error('Advance Amount Received cannot exceed the grand total.')
  if(final && form.document_date>today())throw new Error('The document date cannot be in the future.')
  if(final && kind==='invoice'){
    if(financialYear(form.document_date)<2000)throw new Error('Choose an invoice date on or after 01/04/2000.')
    form.lines.forEach(service=>officialServiceCode(service.name))
    if(!form.recipient.gstin && totals.taxable>=5000000){
      throw new Error('Separate tax review is required for unregistered recipients when taxable value is ₹50,000 or more. Verify the applicable recipient address particulars before issuing.')
    }
  }
  return {totals,received}
}

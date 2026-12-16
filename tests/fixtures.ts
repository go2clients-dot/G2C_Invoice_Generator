import { createCanvas } from '@napi-rs/canvas'
import { blankLine, calculate, today } from '../shared/domain.ts'
import type { Snapshot } from '../shared/domain.ts'
import type { DocumentForm } from '../shared/forms.ts'
import { defaultCompany } from '../worker/config.ts'
export const customerFixture={name:'Test Customer',business:'Test Studio',address:'Test Billing Address',phone:'+91 99999 99999',gstin:''}
export const lineFixture={...blankLine(),name:'Website Design and Development',rate:'20000'}
export function formFixture(date=today()):DocumentForm{
  return {recipient:{...customerFixture},
    notes:'Thank you for working with us.',supply_state:'33',
    document_date:date,received:'11800',lines:[lineFixture]}
}
export function fixture(kind:Snapshot['kind']='invoice'):Snapshot{
  const form=formFixture('2026-12-15')
  return {
    kind,
    number:kind==='invoice'?'G2C/INV/2627/001':'G2C/EST/2627/001',document_date:form.document_date,
    details:form,lines:form.lines,totals:calculate(form.lines,form,defaultCompany.gstin),company:defaultCompany,
    terms:[{title:'Advance Payment',text:'A 50% advance payment is required upon acceptance.',enabled:true}]
  }
}
export function imageFixture(color:string){
  const canvas=createCanvas(150,55)
  const context=canvas.getContext('2d')
  context.fillStyle=color;context.fillRect(5,5,130,43)
  return canvas.toBuffer('image/png')
}
export const testBranding={logo:imageFixture('#ffff54').toString('base64'),signature:imageFixture('#163ad0').toString('base64')}

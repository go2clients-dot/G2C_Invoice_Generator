import { financialYear, labelFor, yearCode } from './domain.ts'
import type { Kind } from './domain.ts'

const series={invoice:'INV',estimate:'EST'}

export function documentNumber(kind:Kind,year:number,serial:number){
  return 'G2C/'+series[kind]+'/'+yearCode(year)+'/'+String(serial).padStart(3,'0')
}

export const invoiceNumber=(year:number,serial:number)=>documentNumber('invoice',year,serial)

export function invoiceYear(date:string,kind:Kind='invoice'){
  if(!/^20\d\d-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0,10)!==date || financialYear(date)<2000){
    throw new Error('Choose a valid '+kind+' date on or after 01/04/2000.')
  }
  return financialYear(date)
}

export function parseDocumentNumber(kind:Kind,input:unknown,date:string){
  const value=typeof input==='string'?input.trim().toUpperCase():''
  const label=labelFor(kind)
  if(!value)throw new Error(label+' Number is required.')
  if(value.length>16)throw new Error(label+' Number must be 16 characters or fewer.')
  const match=/^G2C[/-](INV|EST)[/-](\d{4})[/-](\d{3})$/.exec(value)
  if(!match || match[1]!==series[kind] || Number(match[3])===0){
    throw new Error('Use the '+kind+' number format G2C/'+series[kind]+'/YYZZ/001.')
  }
  const year=invoiceYear(date,kind)
  if(match[2]!==yearCode(year))throw new Error(label+' Number must match the financial year of the '+label+' Date.')
  const serial=Number(match[3])
  return {number:documentNumber(kind,year,serial),year,serial}
}

export const parseInvoiceNumber=(input:unknown,date:string)=>parseDocumentNumber('invoice',input,date)


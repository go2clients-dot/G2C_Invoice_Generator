import { financialYear, today } from '../shared/domain.ts'
import type { ArchiveEntry } from '../shared/domain.ts'

export const invoiceId=/^G2C-(?:INV-(\d{2})(\d{2})-\d{3}|I-(\d{2})(\d{2})-\d{4,5})$/
export function archiveKey(id:string){
  const matched=invoiceId.exec(id)
  if(!matched)return null
  const year=2000+Number(matched[1]??matched[3])
  if(Number(matched[2]??matched[4])!==(year+1)%100)return null
  return 'invoices/'+year+'-'+(year+1)+'/'+id+'.pdf'
}
export async function archiveMetadata(bucket:R2Bucket,year?:number):Promise<ArchiveEntry[]>{
  const rows:ArchiveEntry[]=[]
  let cursor:string|undefined
  do{
    const result=await bucket.list({prefix:year?'invoices/'+year+'-'+(year+1)+'/':'invoices/',
      cursor,include:['customMetadata'],limit:1000})
    for(const object of result.objects){
      const id=object.key.split('/').at(-1)?.slice(0,-4)??''
      const {number,customer,date}=object.customMetadata??{}
      if(archiveKey(id)===object.key && number?.replaceAll('/','-')===id &&
        customer && /^20\d\d-\d\d-\d\d$/.test(date??''))rows.push({id,number,customer,date})
    }
    cursor=result.truncated?result.cursor:undefined
  }while(cursor)
  return rows
}
const compare=(a:ArchiveEntry,b:ArchiveEntry)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id,undefined,{numeric:true})
export async function dashboard(bucket:R2Bucket){
  const records=await archiveMetadata(bucket)
  const current=today()
  return {total:records.length,month:records.filter(row=>row.date.startsWith(current.slice(0,7))).length,
    year:records.filter(row=>financialYear(row.date)===financialYear(current)).length,
    recent:records.sort((a,b)=>compare(b,a)).slice(0,5)}
}
export async function listInvoices(bucket:R2Bucket,params:URLSearchParams){
  const yearArg=params.get('year')??''
  const year=/^20\d{2}$/.test(yearArg)?Number(yearArg):undefined
  const search=(params.get('search')??'').slice(0,200).trim().toLowerCase()
  const from=params.get('from')??'',to=params.get('to')??''
  const records=(await archiveMetadata(bucket,year)).filter(row=>
    (!search || [row.number,row.id,row.customer].some(value=>value.toLowerCase().includes(search))) &&
    (!from || row.date>=from) && (!to || row.date<=to))
  const oldest=params.get('sort')==='oldest'
  records.sort((a,b)=>oldest?compare(a,b):compare(b,a))
  const pageSize=12
  const page=Math.min(Math.max(1,Math.floor(Number(params.get('page'))||1)),Math.max(1,Math.ceil(records.length/pageSize)))
  return {items:records.slice((page-1)*pageSize,page*pageSize),page,pageSize,total:records.length}
}


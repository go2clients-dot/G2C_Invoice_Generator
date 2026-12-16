import { DurableObject } from 'cloudflare:workers'
import { filename, yearCode } from '../shared/domain.ts'
import { documentNumber, invoiceNumber, invoiceYear, parseDocumentNumber, parseInvoiceNumber } from '../shared/invoice-number.ts'
import { archiveKey } from './archive.ts'
import type { Env } from './config.ts'
import { hash, HttpError, json, pdfResponse, readJson, respondError } from './http.ts'
import { makePdf, prepareDocument, previousInvoiceForm, requestLimit, validateForm } from './documents.ts'

export const retryWindow=24*60*60*1000
export const attemptPattern=/^(\d{13})-([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/

type Reservation={id:string; fingerprint:string; number:string; digests:string; expires:number}
type EstimateAttempt={number:string;fingerprint:string;digest:string}
type Result={bytes:Uint8Array<ArrayBuffer>; number:string}
export class InvoiceIssuance extends DurableObject<Env> {
  private inFlight=new Map<string,{fingerprint:string;result:Promise<Result>}>()
  constructor(ctx:DurableObjectState,env:Env){
    super(ctx,env)
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS sequences (year INTEGER PRIMARY KEY, last_number INTEGER NOT NULL)')
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, number TEXT NOT NULL, digests TEXT NOT NULL, expires INTEGER NOT NULL)')
    this.ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS attempts_number ON attempts (number)')
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS issued_numbers (number TEXT PRIMARY KEY)')
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS estimate_sequences (year INTEGER PRIMARY KEY, last_number INTEGER NOT NULL)')
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS finalized_estimates (number TEXT PRIMARY KEY)')
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS estimate_attempts (id TEXT PRIMARY KEY, number TEXT NOT NULL, fingerprint TEXT NOT NULL, digest TEXT NOT NULL, expires INTEGER NOT NULL)')
  }
  private floor(year:number){
    const floors=JSON.parse(this.env.INVOICE_SEQUENCE_FLOORS||'{}') as Record<string,number>
    const configured=floors[String(year)]??0
    if(!Number.isInteger(configured)||configured<0||configured>999)throw new HttpError(503,'Review the configured invoice sequence floor.')
    return Math.max(configured,year===2026?14:0)
  }
  private async nextNumber(year:number){
    const series='G2C-INV-'+yearCode(year)+'-'
    const prefix='invoices/'+year+'-'+(year+1)+'/'+series
    let highest=this.floor(year)
    let cursor:string|undefined
    do{
      const page=await this.env.ARCHIVE.list({prefix,cursor,limit:1000})
      for(const object of page.objects){
        const suffix=object.key.slice(prefix.length)
        if(/^\d{3}\.pdf$/.test(suffix))highest=Math.max(highest,Number(suffix.slice(0,3)))
      }
      cursor=page.truncated?page.cursor:undefined
    }while(cursor)
    const sql=this.ctx.storage.sql
    const last=sql.exec<{last_number:number}>('SELECT last_number FROM sequences WHERE year=?',year).toArray()[0]?.last_number??0
    const reserved=new Set(sql.exec<{number:string}>('SELECT number FROM attempts WHERE number LIKE ?','G2C/INV/'+yearCode(year)+'/%').toArray().map(row=>row.number))
    for(let serial=Math.max(highest,last)+1;serial<=999;serial++){
      const number=invoiceNumber(year,serial)
      if(!reserved.has(number))return number
    }
    return null
  }
  private async duplicate(year:number){
    return new HttpError(409,'This invoice number already exists or is being issued. Please enter a different invoice number.',await this.nextNumber(year))
  }
  private nextEstimateNumber(year:number){
    const last=this.ctx.storage.sql.exec<{last_number:number}>('SELECT last_number FROM estimate_sequences WHERE year=?',year).toArray()[0]?.last_number??0
    return last<999?documentNumber('estimate',year,last+1):null
  }
  private async finalizeEstimate(id:string,email:string,rawForm:unknown,requestedNumber:unknown,expires:number){
    const form=validateForm(rawForm,'estimate')
    let chosen:ReturnType<typeof parseDocumentNumber>
    try{chosen=parseDocumentNumber('estimate',requestedNumber,form.document_date)}
    catch(error){throw new HttpError(422,(error as Error).message)}
    const {number,year,serial}=chosen
    const fingerprint=await hash(JSON.stringify([email,form,number]))
    const sql=this.ctx.storage.sql
    const check=()=>{
      const attempt=sql.exec<EstimateAttempt>('SELECT number,fingerprint,digest FROM estimate_attempts WHERE id=?',id).toArray()[0]
      if(attempt){
        if(attempt.fingerprint!==fingerprint || attempt.number!==number){
          throw new HttpError(409,'This estimate finalization attempt is already tied to different details.')
        }
        return attempt
      }
      if(sql.exec('SELECT 1 FROM finalized_estimates WHERE number=?',number).toArray().length){
        throw new HttpError(409,'This estimate number has already been used. Please enter a different estimate number.',this.nextEstimateNumber(year))
      }
    }
    check()
    const bytes=await makePdf(await prepareDocument(this.env,form,'estimate',true),number)
    const digest=await hash(bytes)
    this.ctx.storage.transactionSync(()=>{
      const attempt=check()
      if(attempt){
        if(attempt.digest!==digest){
          throw new HttpError(409,'The finalized estimate could not be reproduced exactly. Use the original PDF if available, or choose a new estimate number.',this.nextEstimateNumber(year))
        }
        return
      }
      sql.exec('INSERT INTO finalized_estimates VALUES (?)',number)
      sql.exec('INSERT INTO estimate_attempts VALUES (?,?,?,?,?)',id,number,fingerprint,digest,expires)
      sql.exec('INSERT INTO estimate_sequences VALUES (?,?) ON CONFLICT(year) DO UPDATE SET last_number=MAX(last_number,excluded.last_number)',year,serial)
    })
    if((await this.ctx.storage.getAlarm())===null)await this.ctx.storage.setAlarm(expires+60_000)
    return pdfResponse(bytes,filename('estimate',number))
  }
  async fetch(request:Request){
    try{
      const url=new URL(request.url)
      const estimate=url.pathname.startsWith('/estimate/')
      if(request.method==='GET' && url.pathname.endsWith('/next-number')){
        const year=invoiceYear(url.searchParams.get('date')??'',estimate?'estimate':'invoice')
        return json({number:estimate?this.nextEstimateNumber(year):await this.nextNumber(year)})
      }
      const body=await readJson(request,requestLimit+1024) as {attempt?:string; email?:string; form?:unknown;invoiceNumber?:unknown}|null
      const stamp=typeof body?.attempt==='string'?attemptPattern.exec(body.attempt):null
      const now=Date.now()
      if(!stamp || !body?.attempt || typeof body.email!=='string')throw new HttpError(400,'Start a document before finalizing it.')
      if(Number(stamp[1])>now+300_000 || Number(stamp[1])+retryWindow<=now){
        throw new HttpError(409,estimate?'This estimate finalization attempt expired. Choose a new estimate number.':'This issuance attempt expired. Check Saved Invoices before starting a new one.')
      }
      if(estimate)return await this.finalizeEstimate(body.attempt,body.email,body.form,body.invoiceNumber,Number(stamp[1])+retryWindow)
      const form=validateForm(body.form,'invoice')
      const id=body.attempt
      let chosen:ReturnType<typeof parseInvoiceNumber>
      const reserved=this.reservation(id)
      const legacy=body.invoiceNumber===undefined && reserved
      try{chosen=parseInvoiceNumber(legacy?legacy.number:body.invoiceNumber,form.document_date)}
      catch(error){throw new HttpError(422,(error as Error).message)}
      const sign=(fields:unknown)=>hash(JSON.stringify(legacy?[body.email,fields]:[body.email,fields,chosen.number]))
      let fingerprint=await sign(form)
      if(reserved && fingerprint!==reserved.fingerprint){
        const previous=previousInvoiceForm(form,body.form)
        if(previous)fingerprint=await sign(previous)
      }
      let active=this.inFlight.get(id)
      if(!active){
        active={fingerprint,result:this.issue(id,fingerprint,form,chosen,Number(stamp[1])+retryWindow)}
        this.inFlight.set(id,active)
      }
      if(active.fingerprint!==fingerprint)throw new HttpError(409,'This issuance attempt is already tied to different details.')
      try{
        const result=await active.result
        return pdfResponse(result.bytes,filename('invoice',result.number))
      }finally{
        if(this.inFlight.get(id)===active)this.inFlight.delete(id)
      }
    }catch(error){return respondError(error)}
  }
  private reservation(id:string):Reservation|undefined{
    return this.ctx.storage.sql.exec<Reservation>('SELECT * FROM attempts WHERE id=?',id).toArray()[0]
  }
  private async issue(id:string,fingerprint:string,form:ReturnType<typeof validateForm>,
    {number,year,serial}:ReturnType<typeof parseInvoiceNumber>,expires:number):Promise<Result>{
    const row=this.reservation(id)
    if(row && (row.fingerprint!==fingerprint || row.number!==number)){
      throw new HttpError(409,'This issuance attempt is already tied to different details.')
    }
    const key=archiveKey(number.replaceAll('/','-'))
    if(!key)throw new HttpError(422,'Enter a valid Invoice Number.')
    const sql=this.ctx.storage.sql
    const digests=JSON.parse(row?.digests??'[]') as string[]
    const verifyArchive=async ()=>{
      const object=await this.env.ARCHIVE.get(key)
      if(!object)return
      const bytes=new Uint8Array(await object.arrayBuffer())
      if(!digests.includes(await hash(bytes)))throw await this.duplicate(year)
      this.ctx.storage.transactionSync(()=>{
        sql.exec('INSERT OR IGNORE INTO issued_numbers VALUES (?)',number)
        sql.exec('INSERT INTO sequences VALUES (?,?) ON CONFLICT(year) DO UPDATE SET last_number=MAX(last_number,excluded.last_number)',year,serial)
      })
      return {bytes,number}
    }
    const existing=await verifyArchive()
    if(existing)return existing
    if(row && sql.exec('SELECT 1 FROM issued_numbers WHERE number=?',number).toArray().length){
      throw new HttpError(409,'This invoice was already issued. Check the archive before retrying.')
    }
    if(!row){
      const floor=this.floor(year)
      if(floor===999)throw new HttpError(409,'The invoice series has reached 999 for this financial year. Review the invoice series before issuing.',null)
      if(serial<=floor)throw new HttpError(422,'Invoice Number must start at '+invoiceNumber(year,floor+1)+' for this financial year.')
    }
    let bytes
    try{bytes=await makePdf(await prepareDocument(this.env,form,'invoice',true),number)}
    catch(error){
      if(row && error instanceof HttpError && error.status===422)throw new HttpError(503,error.message)
      throw error
    }
    if(!row){
      // Lock the chosen number for this retry token without committing the sequence.
      const reserved=this.ctx.storage.transactionSync(()=>{
        if(sql.exec('SELECT 1 FROM attempts WHERE number=? UNION ALL SELECT 1 FROM issued_numbers WHERE number=?',number,number).toArray().length)return false
        sql.exec('INSERT INTO attempts VALUES (?,?,?,?,?)',id,fingerprint,number,'[]',expires)
        return true
      })
      if(!reserved)throw await this.duplicate(year)
    }
    if((await this.ctx.storage.getAlarm())===null)await this.ctx.storage.setAlarm(expires+60_000)
    const digest=await hash(bytes)
    // Persist only a digest before the network write so recovery can identify the original bytes.
    if(!digests.includes(digest)){
      if(digests.length>=12)throw new HttpError(409,'This attempt reached its recovery limit. Review the archive before continuing.')
      digests.push(digest)
      sql.exec('UPDATE attempts SET digests=? WHERE id=?',JSON.stringify(digests),id)
    }
    await this.env.ARCHIVE.put(key,bytes,{
      onlyIf:{etagDoesNotMatch:'*'},customMetadata:{number,customer:form.recipient.name,date:form.document_date},
      httpMetadata:{contentType:'application/pdf'}
    })
    const archived=await verifyArchive()
    if(!archived)throw new HttpError(503,'The archive write could not be confirmed. Retry this issuance attempt.')
    return archived
  }
  async alarm(){
    const sql=this.ctx.storage.sql
    sql.exec('DELETE FROM attempts WHERE expires <= ?',Date.now())
    sql.exec('DELETE FROM estimate_attempts WHERE expires <= ?',Date.now())
    const remaining=sql.exec<{next:number|null}>('SELECT MIN(expires) AS next FROM (SELECT expires FROM attempts UNION ALL SELECT expires FROM estimate_attempts)').one().next
    if(remaining!==null)await this.ctx.storage.setAlarm(remaining+60_000)
  }
}

import { authSession, requireSameOrigin } from './auth.ts'
import { normalizeEmail } from '../shared/auth.ts'
import { archiveKey, dashboard, listInvoices } from './archive.ts'
import { branding, brandingKey, defaultPolicies, png, policies, policiesKey, saveConfig } from './config.ts'
import type { Env } from './config.ts'
import { filename } from '../shared/domain.ts'
import type { Identity } from '../shared/domain.ts'
import { companySchema, policiesSchema } from '../shared/forms.ts'
import { normalizePhone } from '../shared/phone.ts'
import { invoiceYear, parseDocumentNumber } from '../shared/invoice-number.ts'
import { HttpError, json, pdfResponse, privateHeaders, readJson, respondError } from './http.ts'
import { makePdf, prepareDocument, requestLimit, validateForm } from './documents.ts'
export { BillingAuth } from './auth.ts'
export { InvoiceIssuance } from './issuance.ts'

async function handle(request:Request,env:Env,identity:Identity){
  const url=new URL(request.url)
  const path=url.pathname
  try{
    const route=request.method+' '+path
    if(route==='GET /api/session')return json(identity)
    if(route==='GET /api/dashboard')return json(await dashboard(env.ARCHIVE))
    if(route==='GET /api/invoices')return json(await listInvoices(env.ARCHIVE,url.searchParams))
    const archived=/^\/api\/invoices\/([A-Z0-9-]+)\/(preview|download)$/.exec(path)
    if(request.method==='GET' && archived){
      const key=archiveKey(archived[1])
      if(!key)throw new HttpError(404,'Invoice not found.')
      const stored=await env.ARCHIVE.get(key)
      if(!stored)throw new HttpError(404,'Invoice not found.')
      return pdfResponse(stored.body,filename('invoice',archived[1]),archived[2]==='preview')
    }
    if(route==='GET /api/invoices/next-number' || route==='GET /api/estimates/next-number'){
      const kind=path.startsWith('/api/estimates')?'estimate':'invoice'
      try{invoiceYear(url.searchParams.get('date')??'',kind)}catch(error){throw new HttpError(422,(error as Error).message)}
      const stub=env.ISSUANCE.get(env.ISSUANCE.idFromName('go2clients-invoices'))
      return await stub.fetch('https://issuance.internal/'+kind+'/next-number'+url.search)
    }
    if(route==='POST /api/invoices/generate' || route==='POST /api/estimates/generate'){
      const kind=path.startsWith('/api/estimates')?'estimate':'invoice'
      const payload=await readJson(request,requestLimit) as {attempt?:unknown;form?:unknown;invoiceNumber?:unknown;documentNumber?:unknown}|null
      const stub=env.ISSUANCE.get(env.ISSUANCE.idFromName('go2clients-invoices'))
      return await stub.fetch('https://issuance.internal/'+kind+'/issue',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({form:payload?.form,attempt:payload?.attempt,invoiceNumber:payload?.documentNumber??payload?.invoiceNumber,email:identity.email})})
    }
    if(route==='POST /api/invoices/preview' || route==='POST /api/estimates/preview'){
      const payload=await readJson(request,requestLimit) as {form?:unknown;invoiceNumber?:unknown;documentNumber?:unknown}|null
      const kind=path.startsWith('/api/estimates')?'estimate':'invoice'
      const form=validateForm(payload?.form,kind)
      let number:string
      try{number=parseDocumentNumber(kind,payload?.documentNumber??payload?.invoiceNumber,form.document_date).number}
      catch(error){throw new HttpError(422,(error as Error).message)}
      const prepared=await prepareDocument(env,form,kind,kind==='estimate')
      return pdfResponse(await makePdf(prepared,number,'review'),filename(kind,number).replace(/\.pdf$/,'_Draft.pdf'),true)
    }
    if(route==='GET /api/company-settings'){
      const current=await branding(env.CONFIG)
      return json({company:{...current.value.company,phone:normalizePhone(current.value.company.phone)},hasLogo:!!current.value.logo,hasSignature:!!current.value.signature,revision:current.etag})
    }
    if(route==='GET /api/branding/logo' || route==='GET /api/branding/signature'){
      const signature=path.endsWith('/signature')

      const current=(await branding(env.CONFIG)).value
      const image=signature?current.signature:current.logo
      if(!image)throw new HttpError(404,'Branding has not been uploaded.')
      return new Response(png(image),{headers:{...privateHeaders,'Content-Type':'image/png'}})
    }
    if(route==='PUT /api/company-settings'){

      const payload=await readJson(request,5_750_000) as {company?:unknown;logo?:unknown;signature?:unknown;revision?:string|null}|null
      const parsed=companySchema.safeParse(payload?.company)
      if(!parsed.success)throw new HttpError(422,parsed.error.issues[0].message)
      const current=await branding(env.CONFIG)
      if(payload?.revision!==current.etag)throw new HttpError(409,'Company Settings changed. Reload before saving.')
      const logo=payload?.logo??current.value.logo,signature=payload?.signature??current.value.signature
      if(!logo || !signature)throw new HttpError(422,'Upload the official company logo and signature.')
      try{png(logo);png(signature)}catch{throw new HttpError(422,'The uploaded logo or signature is invalid. Use a supported PNG image.')}
      const saved=await saveConfig(env.CONFIG,brandingKey,{company:parsed.data,logo,signature},current.etag)
      if(!saved)throw new HttpError(409,'Company Settings changed. Reload before saving.')
      return json({company:parsed.data,hasLogo:true,hasSignature:true,revision:saved.etag})
    }
    if(route==='GET /api/policies'){
      const current=await policies(env.CONFIG)
      return json({items:current.value,revision:current.etag})
    }
    if(route==='PUT /api/policies'){

      const payload=await readJson(request,320_000) as {items?:unknown;restore?:boolean;revision?:string|null}|null
      const parsed=policiesSchema.safeParse(payload?.restore===true?defaultPolicies:payload?.items)
      if(!parsed.success)throw new HttpError(422,parsed.error.issues[0].message)
      const current=await policies(env.CONFIG)
      if(payload?.revision!==current.etag)throw new HttpError(409,'Policies changed. Reload before saving.')
      const saved=await saveConfig(env.CONFIG,policiesKey,parsed.data,current.etag)
      if(!saved)throw new HttpError(409,'Policies changed. Reload before saving.')
      return json({items:parsed.data,revision:saved.etag})
    }
    return json({error:'Route not found.'},404)
  }catch(error){return respondError(error)}
}

function secureResponse(response:Response,https:boolean,publicAsset:boolean){
  const headers=new Headers(response.headers)
  headers.set('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; frame-src 'self' blob:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'")
  headers.set('X-Frame-Options','DENY')
  headers.set('X-Content-Type-Options','nosniff')
  headers.set('Referrer-Policy','no-referrer')
  if(https)headers.set('Strict-Transport-Security','max-age=31536000')
  if(!publicAsset)headers.set('Cache-Control','private, no-store')
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers})
}

export async function serve(request:Request,env:Env,local=false){
  const url=new URL(request.url)
  const path=url.pathname
  const route=request.method+' '+path
  const asset=request.method==='GET' && /^\/assets\/[a-zA-Z\d_.-]+\.(?:css|js|mjs|woff2?)$/.test(path)
  const respond=async()=>{
    if(!local && (url.protocol!=='https:' || (env.APP_HOST && url.hostname!==env.APP_HOST))){
      return json({error:'Secure access is required.'},403)
    }
    if(!['GET','HEAD'].includes(request.method))requireSameOrigin(request)
    if(asset)return env.ASSETS.fetch(request)
    if(route==='GET /api/auth/logo'){
      const logo=(await branding(env.CONFIG)).value.logo
      return logo?new Response(png(logo),{headers:{'Content-Type':'image/png'}}):new Response(null,{status:404})
    }
    const session=authSession(request,env,local)
    if(path.startsWith('/api/auth/'))return session.route(route)
    const authenticated=await session.verify()
    if(path.startsWith('/api/')){
      if(!authenticated)return json({error:'Sign in to Go2clients Billing.'},401)
      if(local && path.startsWith('/api/local/samples/')){
        const {localSample}=await import('./local-samples.ts')
        return localSample(request,env)
      }
      return handle(request,env,{email:normalizeEmail(env.AUTH_EMAIL??'')})
    }
    if(path==='/login'){
      if(authenticated)return new Response(null,{status:302,headers:{Location:'/'}})
      return env.ASSETS.fetch(request)
    }
    if(!authenticated)return new Response(null,{status:302,headers:{Location:'/login'}})
    return env.ASSETS.fetch(request)
  }
  let response:Response
  try{response=await respond()}catch(error){response=respondError(error)}
  return secureResponse(response,!local && url.protocol==='https:',asset && response.ok)
}

export default {fetch:(request:Request,env:Env)=>serve(request,env)} satisfies ExportedHandler<Env>

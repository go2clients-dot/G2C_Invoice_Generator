import type { ArchiveEntry, Company, Identity, Kind, Policy } from '../shared/domain.ts'
import type { DocumentForm } from '../shared/forms.ts'

export type CompanySettings={company:Company;hasLogo:boolean;hasSignature:boolean;revision:string|null}
export type Policies={items:Policy[];revision:string|null}
export type DashboardData={total:number;month:number;year:number;recent:ArchiveEntry[]}
export type ArchivePage={items:ArchiveEntry[];page:number;pageSize:number;total:number}
export type PdfFile={blob:Blob;name:string}
export class ApiError extends Error {
  constructor(readonly status:number,message:string,readonly nextNumber?:string|null){super(message)}
}
export function errorText(error:unknown){
  return error instanceof Error?error.message:'The operation could not be completed.'
}
async function fetchApi(path:string,options:RequestInit={}){
  const response=await fetch('/api'+path,{...options,cache:'no-store',headers:{...options.headers,...(options.body?{'Content-Type':'application/json'}:{})}})
  if(!response.ok){
    if(response.status===401 && !path.startsWith('/auth/'))window.dispatchEvent(new Event('billing:unauthorized'))
    const body=await response.json().catch(()=>null)
    throw new ApiError(response.status,body?.error??'The server could not complete the request.',body?.nextNumber)
  }
  if(response.redirected || response.headers.get('Content-Type')?.includes('text/html')){
    throw new Error('Your session has expired. Please sign in again.')
  }
  return response
}
export async function get<T>(path:string,signal?:AbortSignal){
  return (await fetchApi(path,{signal})).json() as Promise<T>
}
export async function put<T>(path:string,body:unknown){
  return (await fetchApi(path,{method:'PUT',body:JSON.stringify(body)})).json() as Promise<T>
}
async function pdf(path:string,options:RequestInit={}):Promise<PdfFile>{
  const response=await fetchApi(path,options)
  const name=/filename="([^"]+)"/.exec(response.headers.get('Content-Disposition')??'')?.[1]
  if(!name || !response.headers.get('Content-Type')?.includes('application/pdf'))throw new Error('A PDF was not returned.')
  return {name,blob:await response.blob()}
}
type AuthStatus={authenticated:false}|{authenticated:true;expiresAt:number;remainingMs:number}
export const authStatus=()=>get<AuthStatus>('/auth/session')
export const recordActivity=async()=>{
  const response=await fetch('/api/auth/activity',{method:'POST',cache:'no-store'})
  if(response.status===401)return {authenticated:false} as const
  if(!response.ok)throw new Error('Could not verify the session.')
  return response.json() as Promise<AuthStatus>
}
export const signIn=(email:string,password:string)=>fetchApi('/auth/login',{method:'POST',body:JSON.stringify({email,password})})
export const signOut=()=>fetchApi('/auth/logout',{method:'POST'})
export const session=()=>get<Identity>('/session')
export const companySettings=()=>get<CompanySettings>('/company-settings')
export const policies=()=>get<Policies>('/policies')
export const dashboard=()=>get<DashboardData>('/dashboard')
export const archivePage=(query:URLSearchParams,signal:AbortSignal)=>get<ArchivePage>('/invoices?'+query,signal)
export const archivePdf=(id:string)=>pdf('/invoices/'+encodeURIComponent(id)+'/preview')
export const nextDocumentNumber=(kind:Kind,date:string,signal:AbortSignal)=>
  get<{number:string|null}>('/'+kind+'s/next-number?'+new URLSearchParams({date}),signal)
export const previewPdf=(kind:Kind,form:DocumentForm,documentNumber:string,signal?:AbortSignal)=>
  pdf('/'+kind+'s/preview',{method:'POST',signal,body:JSON.stringify({form,documentNumber})})
export const finalizePdf=(kind:Kind,form:DocumentForm,attempt:string,documentNumber:string)=>
  pdf('/'+kind+'s/generate',{method:'POST',body:JSON.stringify({form,attempt,documentNumber})})

export async function readBrandImage(source:File){
  if(!/\.(png|jpe?g|svg|webp)$/i.test(source.name) || source.size>10_000_000){
    throw new Error('Choose a PNG, JPG, SVG or WEBP image up to 10 MB.')
  }
  const url=URL.createObjectURL(source)
  try{
    const img=new Image()
    img.src=url
    await img.decode()
    if(!img.naturalWidth||!img.naturalHeight)throw new Error('The image has no visible dimensions.')
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight))
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
    const ctx=canvas.getContext('2d',{willReadFrequently:true})!
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    const {data}=ctx.getImageData(0,0,canvas.width,canvas.height)
    let x0=canvas.width,y0=canvas.height,x1=-1,y1=-1
    for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
      const i=(y*canvas.width+x)*4
      if(data[i+3]>5 && (data[i]<248 || data[i+1]<248 || data[i+2]<248)){
        x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)
      }
    }
    if(x1<0)throw new Error('The image appears blank.')
    const crop=ctx.getImageData(x0,y0,x1-x0+1,y1-y0+1)
    canvas.width=crop.width;canvas.height=crop.height
    ctx.putImageData(crop,0,0)
    const image=canvas.toDataURL('image/png')
    if(image.length>2_850_000)throw new Error('The processed image is too large. Use a smaller original file.')
    return image.slice(image.indexOf(',')+1)
  }finally{URL.revokeObjectURL(url)}
}

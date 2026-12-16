export class HttpError extends Error {
  constructor(readonly status:number,message:string,readonly nextNumber?:string|null){super(message)}
}
export const privateHeaders={
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer'
}
export const json=(data:unknown,status=200)=>Response.json(data,{status,headers:privateHeaders})
export function pdfResponse(body:BodyInit,filename:string,inline=false){
  return new Response(body,{headers:{...privateHeaders,
    'Content-Type':'application/pdf','Content-Disposition':(inline?'inline':'attachment')+'; filename="'+filename+'"'
  }})
}
export async function readJson(request:Request,max:number):Promise<unknown>{
  if(request.headers.get('Content-Type')?.split(';',1)[0]!=='application/json'){
    throw new HttpError(415,'Use a JSON request.')
  }
  if(Number(request.headers.get('Content-Length'))>max)throw new HttpError(413,'The request is too large.')
  const reader=request.body?.getReader()
  if(!reader)throw new HttpError(400,'The request body is missing.')
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false})
  let bytes=0,text=''
  try{
    for(;;){
      const {value,done}=await reader.read()
      if(done)break
      bytes+=value.byteLength
      if(bytes>max){await reader.cancel();throw new HttpError(413,'The request is too large.')}
      text+=decoder.decode(value,{stream:true})
    }
    return JSON.parse(text+decoder.decode())
  }catch(error){if(error instanceof HttpError)throw error;throw new HttpError(400,'The JSON request is invalid.')}
  finally{reader.releaseLock()}
}
export async function hash(data:string|Uint8Array<ArrayBuffer>){
  const digest=await crypto.subtle.digest('SHA-256',typeof data==='string'?new TextEncoder().encode(data):data)
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
export function respondError(error:unknown){
  return error instanceof HttpError?json({error:error.message,nextNumber:error.nextNumber},error.status):json({error:'The operation could not be completed. Your form can be retried.'},503)
}

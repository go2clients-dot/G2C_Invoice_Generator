import { mkdir, writeFile } from 'node:fs/promises'
import { ask } from './auth-input.mjs'
import { fileURLToPath } from 'node:url'

const output=new URL('../sample-pdfs/',import.meta.url)
const types=['Invoice','Estimate']
const variants=['standard','long','andhra-pradesh']

try{
  const origin='http://127.0.0.1:8787'
  const login=await fetch(origin+'/api/auth/login',{method:'POST',redirect:'error',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({email:await ask('Billing email: '),password:await ask('Password (entry hidden): ',true)})})
  if(!login.ok)throw new Error('Sign-in failed. Check your local credentials and try again.')
  const cookie=login.headers.get('set-cookie').split(';')[0]
  try{
    const files=[]
    for(const kind of types)for(const variant of variants){
      if(variant==='andhra-pradesh' && kind!=='Invoice')continue
      const path='http://127.0.0.1:8787/api/local/samples/'+kind.toLowerCase()+'/'+variant
      const result=await fetch(path,{redirect:'error',signal:AbortSignal.timeout(60000),headers:{Cookie:cookie}})
      if(!result.ok){
        const error=await result.json().catch(()=>null)
        throw new Error(error?.error??'The loopback sample generator returned HTTP '+result.status+'.')
      }
      const pdf=new Uint8Array(await result.arrayBuffer())
      if(!result.headers.get('Content-Type')?.includes('application/pdf') || new TextDecoder().decode(pdf.subarray(0,5))!=='%PDF-'){
        throw new Error('The local Worker did not return a PDF.')
      }
      files.push({pdf,path:new URL('Go2clients_Sample_'+kind+(variant==='andhra-pradesh'?'_Andhra_Pradesh':variant==='long'?'_Long':'')+'.pdf',output)})
    }
    await mkdir(output,{recursive:true})
    for(const file of files){
      // Exclusive creation preserves any prior sample shared for approval.
      await writeFile(file.path,file.pdf,{flag:'wx'})
      console.log(fileURLToPath(file.path))
    }
  }finally{
    await fetch(origin+'/api/auth/logout',{method:'POST',headers:{Origin:origin,Cookie:cookie}}).catch(()=>{})
  }
}catch(error){
  console.error(error.message, 'Use npm run dev on loopback and upload both official assets in Company Settings.')
  process.exitCode=1
}

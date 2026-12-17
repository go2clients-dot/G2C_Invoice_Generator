import { access, mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { promptCredentials } from './auth-credentials.mjs'
import { authFile } from './auth-input.mjs'

const reset=process.argv.includes('--reset')
try{
  const exists=await access(authFile).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error})
  if(exists&&!reset)throw new Error('Credentials already exist. Use npm run auth:reset to replace them.')
  const credentials=await promptCredentials()
  const settings=Object.entries(credentials).map(([key,value])=>key+'='+JSON.stringify(value)).join('\n')+'\n'
  await mkdir(dirname(authFile),{recursive:true,mode:0o700})
  if(reset){
    const staging=authFile+'.'+randomBytes(8).toString('hex')
    await writeFile(staging,settings,{flag:'wx',mode:0o600})
    try{await rename(staging,authFile)}finally{await unlink(staging).catch(()=>{})}
  }else await writeFile(authFile,settings,{flag:'wx',mode:0o600})
  console.log('Local credentials saved. Start or restart Go2clients Billing to use them.')
}catch(error){
  console.error(error.name==='AbortError'?'Credential setup canceled.':error.code?'Could not save local credentials. Check your local file permissions.':error.message)
  process.exitCode=1
}

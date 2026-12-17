import { access, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { ask, authFile } from './auth-input.mjs'
import { promptCredentials } from './auth-credentials.mjs'

const directory=join(dirname(dirname(authFile)),'BillingProduction')
const secretsFile=join(directory,'go2clients-billing.secrets.json')

try{
  const exists=await access(secretsFile).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error})
  if(exists)throw new Error('A production secret file already exists. It has been preserved.')
  const host=(await ask('Production hostname (optional, press Enter to skip): ')).trim().toLowerCase()
  const hostname=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/
  if(host && (host.length>253 || !hostname.test(host) || /\.(?:localhost|invalid|test|workers\.dev|r2\.dev)$/.test(host))){
    throw new Error('Enter the approved production DNS hostname without a scheme, port or path.')
  }
  const credentials=await promptCredentials()
  if(host)credentials.APP_HOST=host
  await mkdir(directory,{recursive:true,mode:0o700})
  await writeFile(secretsFile,JSON.stringify(credentials,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log('Production credentials prepared in the private Go2clients BillingProduction directory.')
  console.log('No Cloudflare request was made.')
}catch(error){
  console.error(error.name==='AbortError'?'Production credential setup canceled.':error.code?'Could not stage production credentials. Check local file permissions.':error.message)
  process.exitCode=1
}

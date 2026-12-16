import { access, mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { emailPattern, normalizeEmail } from '../shared/auth.ts'
import { ask, authFile } from './auth-input.mjs'

const reset=process.argv.includes('--reset')
try{
  const exists=await access(authFile).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error})
  if(exists&&!reset)throw new Error('Credentials already exist. Use npm run auth:reset to replace them.')
  const email=normalizeEmail(await ask('Authorized email address: '))
  if(email.length>254||!emailPattern.test(email))throw new Error('Enter a valid email address.')
  const password=await ask('Password (at least 15 characters, entry hidden): ',true)
  if([...password].length<15||password.length>1024)throw new Error('Use a password with 15 to 1024 characters.')
  if(password!==await ask('Confirm password (entry hidden): ',true))throw new Error('The passwords did not match.')
  const salt=randomBytes(32)
  const verifier=pbkdf2Sync(password,salt,600_000,32,'sha256')
  const settings=[
    'AUTH_EMAIL="'+email+'"',
    'AUTH_PASSWORD_HASH=pbkdf2-sha256-v1:600000:'+salt.toString('hex')+':'+verifier.toString('hex'),
    'SESSION_SECRET='+randomBytes(32).toString('hex')
  ].join('\n')+'\n'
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

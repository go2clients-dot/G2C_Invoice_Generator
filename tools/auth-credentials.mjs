import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { emailPattern, normalizeEmail } from '../shared/auth.ts'
import { ask } from './auth-input.mjs'

export async function promptCredentials(){
  const email=normalizeEmail(await ask('Authorized email address: '))
  if(email.length>254||!emailPattern.test(email))throw new Error('Enter a valid email address.')
  const password=await ask('Password (at least 15 characters, entry hidden): ',true)
  if([...password].length<15||password.length>1024)throw new Error('Use a password with 15 to 1024 characters.')
  if(password!==await ask('Confirm password (entry hidden): ',true))throw new Error('The passwords did not match.')
  const salt=randomBytes(32)
  const verifier=pbkdf2Sync(password,salt,600_000,32,'sha256')
  return {
    AUTH_EMAIL:email,
    AUTH_PASSWORD_HASH:'pbkdf2-sha256-v1:600000:'+salt.toString('hex')+':'+verifier.toString('hex'),
    SESSION_SECRET:randomBytes(32).toString('hex')
  }
}

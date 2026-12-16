import assert from 'node:assert/strict'
import { pbkdf2Sync } from 'node:crypto'

const email='billing-test@example.invalid'
const password='Test-only billing passphrase 2026'
const salt='91'.repeat(32)
export const credentials={email,password}
export const authVars={
  AUTH_EMAIL:email,
  AUTH_PASSWORD_HASH:'pbkdf2-sha256-v1:600000:'+salt+':'+pbkdf2Sync(password,Buffer.from(salt,'hex'),600_000,32,'sha256').toString('hex'),
  SESSION_SECRET:'a2'.repeat(32)
}
export async function signedCookie(send:(path:string,options:RequestInit)=>Promise<Response>,origin:string){
  const response=await send('/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(credentials)})
  assert.equal(response.status,200,await response.clone().text())
  return response.headers.get('Set-Cookie')!.split(';')[0]
}

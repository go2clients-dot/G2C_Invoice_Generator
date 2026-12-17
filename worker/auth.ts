import { DurableObject } from 'cloudflare:workers'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { pbkdf2 } from '@noble/hashes/pbkdf2.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { Buffer } from 'node:buffer'
import { isIP } from 'node:net'
import { emailPattern, inactivityMs, normalizeEmail, sessionLifetimeMs } from '../shared/auth.ts'
import { HttpError, json, readJson } from './http.ts'
import type { Env } from './config.ts'

const badCredentials='Invalid email address or password.'
const rateMessage='Too many login attempts. Please try again later.'
const ipWindow=15*60_000
const accountWindow=60_000
const verifierPattern=/^pbkdf2-sha256-v1:600000:([a-f0-9]{64}):([a-f0-9]{64})$/
const tokenPattern=/^[a-f0-9]{64}$/
const credentialDigest=(value:string)=>createHash('sha256').update(value).digest()

function configuration(env:Env){
  const email=normalizeEmail(env.AUTH_EMAIL??'')
  const hash=env.AUTH_PASSWORD_HASH??''
  const secret=env.SESSION_SECRET??''
  const verifier=verifierPattern.exec(hash)
  if(email.length<=254 && emailPattern.test(email) && verifier && tokenPattern.test(secret)){
    return {email,hash,secret,salt:verifier[1],expected:verifier[2]}
  }
}

type SessionRecord={created:number; last_active:number}
type LoginCounter={attempts:number; expires:number}
export class BillingAuth extends DurableObject<Env> {
  constructor(ctx:DurableObjectState,env:Env){
    super(ctx,env)
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, created INTEGER NOT NULL, last_active INTEGER NOT NULL)')
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS login_limits (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL)')
  }
  protected now(){return Date.now()}
  private tokenHash(token:string){
    const config=configuration(this.env)
    if(!config || !tokenPattern.test(token))return
    return createHmac('sha256',Buffer.from(config.secret,'hex'))
      .update(JSON.stringify([config.email,config.hash,token])).digest('hex')
  }
  private cleanup(now:number){
    const sql=this.ctx.storage.sql
    sql.exec('DELETE FROM sessions WHERE created<=? OR last_active<=?',now-sessionLifetimeMs,now-inactivityMs)
    sql.exec('DELETE FROM login_limits WHERE expires<=?',now)
  }
  private async schedule(){
    const next=this.ctx.storage.sql.exec<{deadline:number|null}>(`
      SELECT MIN(deadline) AS deadline FROM (
        SELECT MIN(created + ?,last_active + ?) AS deadline FROM sessions
        UNION ALL SELECT expires FROM login_limits
      )`,sessionLifetimeMs,inactivityMs).one().deadline
    if(next!==null){
      const alarm=await this.ctx.storage.getAlarm()
      if(alarm===null || next<alarm)await this.ctx.storage.setAlarm(next)
    }
  }
  async alarm(){
    this.cleanup(this.now())
    await this.schedule()
  }
  async login(email:string,password:string,client:string,previous:string){
    const config=configuration(this.env)
    if(!config)return {status:503 as const}
    const now=this.now()
    const ipKey=createHmac('sha256',Buffer.from(config.secret,'hex')).update('login:'+client).digest('hex')
    const sql=this.ctx.storage.sql
    const result=this.ctx.storage.transactionSync(()=>{
      this.cleanup(now)
      const ip=sql.exec<LoginCounter>('SELECT attempts,expires FROM login_limits WHERE key=?',ipKey).toArray()[0]
      const account=sql.exec<LoginCounter>("SELECT attempts,expires FROM login_limits WHERE key='account'").toArray()[0]
      const retry=Math.max(ip && ip.attempts>=5?ip.expires-now:0,account && account.attempts>=20?account.expires-now:0)
      if(retry)return {status:429 as const,retryAfter:Math.ceil(retry/1000)}
      // Cloudflare's native PBKDF2 caps iterations at 100,000. Preserve the existing 600,000-iteration verifier.
      const candidate=pbkdf2(sha256,Buffer.from(password,'utf8'),Buffer.from(config.salt,'hex'),{c:600_000,dkLen:32})
      const passwordMatches=timingSafeEqual(candidate,Buffer.from(config.expected,'hex'))
      const emailMatches=timingSafeEqual(credentialDigest(email),credentialDigest(config.email))
      if(!passwordMatches || !emailMatches){
        sql.exec('INSERT INTO login_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1,expires=?',ipKey,now+ipWindow,now+ipWindow)
        sql.exec("INSERT INTO login_limits VALUES ('account',1,?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1",now+accountWindow)
        return {status:401 as const}
      }
      sql.exec("DELETE FROM login_limits WHERE key IN (?, 'account')",ipKey)
      const old=this.tokenHash(previous)
      if(old)sql.exec('DELETE FROM sessions WHERE token_hash=?',old)
      const token=randomBytes(32).toString('hex')
      sql.exec('INSERT INTO sessions VALUES (?,?,?)',this.tokenHash(token)!,now,now)
      return {status:200 as const,token}
    })
    await this.schedule()
    return result
  }
  verify(token:string,activity=false){
    const fingerprint=this.tokenHash(token)
    if(!fingerprint)return null
    const sql=this.ctx.storage.sql
    const now=this.now()
    this.cleanup(now)
    const row=sql.exec<SessionRecord>('SELECT created,last_active FROM sessions WHERE token_hash=?',fingerprint).toArray()[0]
    if(!row)return null
    if(activity)sql.exec('UPDATE sessions SET last_active=? WHERE token_hash=?',now,fingerprint)
    return {expiresAt:Math.min(row.created+sessionLifetimeMs,(activity?now:row.last_active)+inactivityMs),remainingMs:Math.min(row.created+sessionLifetimeMs,(activity?now:row.last_active)+inactivityMs)-now}
  }
  revoke(token:string){
    const fingerprint=this.tokenHash(token)
    if(fingerprint)this.ctx.storage.sql.exec('DELETE FROM sessions WHERE token_hash=?',fingerprint)
  }
}

export function requireSameOrigin(request:Request){
  if(request.headers.get('Origin')!==new URL(request.url).origin ||
    ['cross-site','same-site'].includes(request.headers.get('Sec-Fetch-Site')??'')){
    throw new HttpError(403,'This request must come from Go2clients Billing.')
  }
}

export function authSession(request:Request,env:Env,local:boolean){
  const name=local?'billing_session':'__Host-billing_session'
  const token=request.headers.get('Cookie')?.split(';').map(part=>part.trim()).find(part=>part.startsWith(name+'='))?.slice(name.length+1)??''
  const stub=env.AUTH.get(env.AUTH.idFromName('billing-account'))
  const cookie=(value:string,age:number)=>name+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(local?'':'; Secure')
  return {verify:(activity=false)=>stub.verify(token,activity),async route(path:string){
    if(path==='GET /api/auth/session'){
      const session=await stub.verify(token)
      return json(session?{authenticated:true,...session}:{authenticated:false})
    }
    if(path==='POST /api/auth/logout'){
      await stub.revoke(token)
      const response=json({authenticated:false})
      response.headers.set('Set-Cookie',cookie('',0))
      return response
    }
    if(path==='POST /api/auth/activity'){
      const session=await stub.verify(token,true)
      return session?json({authenticated:true,...session}):json({error:'Your session has expired. Please sign in again.'},401)
    }
    if(path==='POST /api/auth/login'){
      const body=await readJson(request,8192) as {email?:unknown;password?:unknown}|null
      const email=typeof body?.email==='string'?normalizeEmail(body.email):''
      if(email.length>254 || !emailPattern.test(email) || typeof body?.password!=='string' || !body.password || body.password.length>1024){
        return json({error:badCredentials},400)
      }
      const ip=local?'loopback':request.headers.get('CF-Connecting-IP')??''
      const result=await stub.login(email,body.password,isIP(ip)?ip:local?'loopback':'unavailable',token)
      if(result.status===503)return json({error:'Sign-in is currently unavailable.'},503)
      if(result.status===401)return json({error:badCredentials},401)
      if(result.status===429){
        const response=json({error:rateMessage},429)
        response.headers.set('Retry-After',String(result.retryAfter))
        return response
      }
      const response=json({authenticated:true})
      response.headers.set('Set-Cookie',cookie(result.token,sessionLifetimeMs/1000))
      return response
    }
    return json({error:'Route not found.'},404)
  }}
}

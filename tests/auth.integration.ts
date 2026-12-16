import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authVars, credentials, signedCookie } from './auth-fixture.ts'
import { localRuntime } from './local-runtime.ts'

const origin='https://billing.invalid'
const loginPath='/api/auth/login'
const privatePaths=['dashboard','session','invoices','invoices/next-number?date=2026-12-16','estimates/next-number?date=2026-12-16',
  'invoices/G2C-INV-2627-015/preview','invoices/G2C-INV-2627-015/download','branding/logo','branding/signature','company-settings','policies','local/samples/invoice/standard']

test('protects pages and APIs, rotates tokens, and revokes them on logout',async t=>{
  const runtime=await localRuntime()
  t.after(()=>runtime.dispose())
  const send=(path:string,options:RequestInit={})=>runtime.dispatchFetch(origin+path,options)
  for(const path of privatePaths)assert.equal((await send('/api/'+path)).status,401,path)
  for(const path of ['invoices/preview','invoices/generate','estimates/preview','estimates/generate','company-settings','policies']){
    assert.equal((await send('/api/'+path,{method:'POST',headers:{Origin:origin}})).status,401,path)
  }
  for(const path of ['/','/invoices/new','/estimates/new','/terms','/settings','/profile']){
    const response=await send(path,{redirect:'manual'})
    assert.equal(response.status,302)
    assert.equal(response.headers.get('Location'),'/login')
  }
  const denied=await runtime.dispatchFetch('http://billing.invalid/api/auth/session')
  assert.equal(denied.status,403)
  const login=(input:unknown,headers:Record<string,string>={})=>send(loginPath,{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(input)
  })
  for(const input of [{email:'',password:'nonempty'},{email:'invalid',password:'nonempty'},{email:credentials.email,password:''}]){
    const response=await login(input)
    assert.equal(response.status,400)
    assert.deepEqual(await response.json(),{error:'Invalid email address or password.'})
  }
  for(const input of [{...credentials,password:'incorrect'},{...credentials,email:'other@example.invalid'}]){
    const response=await login(input)
    assert.equal(response.status,401)
    assert.deepEqual(await response.json(),{error:'Invalid email address or password.'})
  }
  assert.equal((await login(credentials,{Origin:'https://other.invalid'})).status,403)
  const response=await login({...credentials,email:'  '+credentials.email.toUpperCase()+'  '})
  assert.equal(response.status,200,await response.clone().text())
  assert.deepEqual(await response.json(),{authenticated:true})
  assert.match(response.headers.get('Cache-Control')!,/no-store/)
  assert.match(response.headers.get('Content-Security-Policy')!,/frame-ancestors 'none'/)
  assert.equal(response.headers.get('X-Frame-Options'),'DENY')
  assert.equal(response.headers.get('Strict-Transport-Security'),'max-age=31536000')
  const setCookie=response.headers.get('Set-Cookie')!
  assert.match(setCookie,/^__Host-billing_session=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200; Secure$/)
  const cookie=setCookie.split(';')[0]
  const access=(path:string,value=cookie)=>send(path,{headers:{Cookie:value}})
  assert.equal((await access('/api/dashboard')).status,200)
  assert.equal((await access('/api/dashboard',cookie.slice(0,-1)+(cookie.endsWith('0')?'1':'0'))).status,401)
  assert.equal((await send('/login',{redirect:'manual',headers:{Cookie:cookie}})).headers.get('Location'),'/')
  const state=await (await access('/api/auth/session')).json<{authenticated:boolean;remainingMs:number}>()
  assert.equal(state.authenticated,true)
  assert.ok(state.remainingMs<=30*60_000)
  const replaced=await login(credentials,{Cookie:cookie})
  const newCookie=replaced.headers.get('Set-Cookie')!.split(';')[0]
  assert.notEqual(cookie,newCookie)
  assert.equal((await access('/api/dashboard')).status,401)
  const logout=(requestOrigin:string)=>send('/api/auth/logout',{method:'POST',headers:{Origin:requestOrigin,Cookie:newCookie}})
  assert.equal((await logout('https://other.invalid')).status,403)
  assert.equal((await access('/api/dashboard',newCookie)).status,200)
  const ended=await logout(origin)
  assert.equal(ended.status,200)
  assert.match(ended.headers.get('Set-Cookie')!,/Max-Age=0/)
  assert.equal((await access('/api/dashboard',newCookie)).status,401)
})

test('expires idle and absolute sessions, and limits login attempts by trusted IP and account',async t=>{
  const runtime=await localRuntime()
  t.after(()=>runtime.dispose())
  const ns=await runtime.getDurableObjectNamespace('AUTH')
  const actor=ns.get(ns.idFromName('billing-account')) as unknown as {
    advanceTime(ms:number):Promise<void>;authCounts():Promise<number[]>;runCleanup():Promise<void>
  }
  const minute=60_000
  const send=(path:string,options:RequestInit={})=>runtime.dispatchFetch(origin+path,options)
  const login=(ip:string,password:string)=>send(loginPath,{method:'POST',headers:{
    Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':ip,'X-Forwarded-For':'198.51.100.31'
  },body:JSON.stringify({email:credentials.email,password})})
  const cookie=await signedCookie(send,origin)
  const api=(path:string,method='GET',session=cookie)=>send(path,{method,headers:{Origin:origin,Cookie:session}})
  await actor.advanceTime(29*minute)
  assert.equal((await api('/api/dashboard')).status,200)
  assert.equal((await (await api('/api/auth/session')).json<{authenticated:boolean}>()).authenticated,true)
  await actor.advanceTime(2*minute)
  assert.equal((await api('/api/dashboard')).status,401)
  assert.deepEqual(await actor.authCounts(),[0,0])
  const second=await signedCookie(send,origin)
  for(let i=0;i<28;i++){
    await actor.advanceTime(25*minute)
    assert.equal((await api('/api/auth/activity','POST',second)).status,200)
  }
  await actor.advanceTime(20*minute+1)
  assert.equal((await api('/api/auth/activity','POST',second)).status,401)
  for(let i=0;i<5;i++)assert.equal((await login('192.0.2.5','wrong')).status,401)
  const limited=await login('192.0.2.5',credentials.password)
  assert.equal(limited.status,429)
  assert.ok(Number(limited.headers.get('Retry-After'))>0)
  assert.deepEqual(await limited.json(),{error:'Too many login attempts. Please try again later.'})
  for(let i=0;i<15;i++)assert.equal((await login('192.0.2.'+(20+i),'wrong')).status,401)
  assert.equal((await login('192.0.2.83',credentials.password)).status,429)
  await actor.advanceTime(minute+1000)
  assert.equal((await login('192.0.2.83',credentials.password)).status,200)
  await actor.advanceTime(16*minute)
  await actor.runCleanup()
  assert.deepEqual(await actor.authCounts(),[1,0])
})

test('an unconfigured account fails closed',async t=>{
  const runtime=await localRuntime({...authVars,AUTH_PASSWORD_HASH:''})
  t.after(()=>runtime.dispose())
  const response=await runtime.dispatchFetch(origin+loginPath,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(credentials)})
  assert.equal(response.status,503)
  assert.equal(response.headers.get('Set-Cookie'),null)
})

import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, ShieldCheck } from 'lucide-react'
import { emailPattern, normalizeEmail } from '../shared/auth.ts'
import { errorText, signIn } from './api'

export function Login({expired=false}:{expired?:boolean}){
  const [show,setShow]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [fieldError,setFieldError]=useState<'email'|'password'>()
  const pending=useRef(false)
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(pending.current)return
    const form=event.currentTarget
    const email=form.elements.namedItem('email') as HTMLInputElement
    const password=form.elements.namedItem('password') as HTMLInputElement
    email.value=normalizeEmail(email.value)
    setError('')
    if(!emailPattern.test(email.value) || email.value.length>254){
      setFieldError('email');setError(email.value?'Enter a valid email address.':'Enter your email address.')
      email.focus();return
    }
    if(!password.value){
      setFieldError('password');setError('Enter your password.')
      password.focus();return
    }
    setFieldError(undefined)
    pending.current=true;setBusy(true)
    try{
      await signIn(email.value,password.value)
      password.value=''
      window.location.replace('/')
    }catch(err){
      setError(errorText(err));pending.current=false;setBusy(false)
    }
  }
  return <main className="login-page"><div className="login-shell">
    <div className="login-logo"><img src="/api/auth/logo" alt="Go2clients" onError={event=>{event.currentTarget.hidden=true}}/></div>
    <section className="login-card" aria-labelledby="login-heading">
      <p className="login-name">Go2clients Billing</p>
      <h1 id="login-heading">Welcome back</h1>
      <p className="login-subtitle">Sign in to Go2clients Billing</p>
      <form method="post" action="/api/auth/login" onSubmit={submit} noValidate aria-busy={busy}>
        <label htmlFor="login-email">Email Address</label>
        <div className="login-input"><Mail size={18} aria-hidden="true"/>
          <input id="login-email" name="email" type="email" required maxLength={254} autoComplete="username"
            autoCapitalize="none" spellCheck={false} placeholder="Enter your email address" disabled={busy}
            aria-invalid={fieldError==='email'} aria-describedby={fieldError==='email'?'login-message':undefined}
            onBlur={event=>{event.currentTarget.value=normalizeEmail(event.currentTarget.value)}}/>
        </div>
        <label htmlFor="login-password">Password</label>
        <div className="login-input"><LockKeyhole size={18} aria-hidden="true"/>
          <input id="login-password" name="password" type={show?'text':'password'} required maxLength={1024}
            autoComplete="current-password" placeholder="Enter your password" disabled={busy}
            aria-invalid={fieldError==='password'} aria-describedby={fieldError==='password'?'login-message':undefined}/>
          <button className="password-toggle" type="button" aria-label={show?'Hide Password':'Show Password'}
            onClick={()=>setShow(value=>!value)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button>
        </div>
        {(error||expired) && <p className={error?'login-error':'login-notice'} id="login-message" role={error?'alert':'status'}>
          {error||'Your session has expired. Please sign in again.'}
        </p>}
        <button className="login-submit" type="submit" disabled={busy}>
          {busy&&<LoaderCircle className="spin" size={16} aria-hidden="true"/>}{busy?'Signing in…':'Sign In'}
        </button>
      </form>
      <p className="login-security"><ShieldCheck size={15} aria-hidden="true"/>Secure access to Go2clients Billing</p>
    </section>
    <footer>© {new Date().getFullYear()} Go2clients. All rights reserved.</footer>
  </div></main>
}

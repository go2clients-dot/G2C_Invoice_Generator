import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { authStatus, errorText, recordActivity, signOut } from './api'
import { Login } from './login'
import { Root } from './workspace'
import { Button, Callout, Loading } from './ui'

export function AuthGate(){
  const location=useLocation()
  const login=location.pathname==='/login'
  const [authenticated,setAuthenticated]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    let timer:number|undefined
    let lastActivity=-Infinity
    const channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('go2clients-billing-session')
    const end=(expired:boolean)=>{
      if(!active)return
      document.documentElement.dataset.billingLocked='true'
      setAuthenticated(false)
      channel?.postMessage('ended')
      window.location.replace(expired?'/login?expired=1':'/login')
    }
    const status=async(activity=false)=>{
      try{
        const result=await (activity?recordActivity():authStatus())
        if(!active)return
        window.clearTimeout(timer)
        if(!result.authenticated){
          if(!login)end(document.documentElement.dataset.billingAuthenticated==='true')
          return
        }
        if(login){window.location.replace('/');return}
        setError('')
        setAuthenticated(true)
        document.documentElement.dataset.billingAuthenticated='true'
        delete document.documentElement.dataset.billingLocked
        timer=window.setTimeout(()=>void status(),Math.min(60_000,result.remainingMs+100))
      }catch(err){
        if(!active)return
        if(!login && document.documentElement.dataset.billingAuthenticated==='true'){end(true);return}
        setError(errorText(err))
      }
    }
    const userActivity=(event:Event)=>{
      if(login || !event.isTrusted || document.hidden || performance.now()-lastActivity<15_000)return
      lastActivity=performance.now()
      void status(true)
    }
    const hide=()=>{if(!login)document.documentElement.dataset.billingLocked='true'}
    const show=(event:PageTransitionEvent)=>{if(event.persisted)void status()}
    const visible=()=>{if(!document.hidden && !login)void status()}
    const unauthorized=()=>{if(!login)end(true)}
    const otherTab=async()=>{
      try{if(!login && !(await authStatus()).authenticated){
        document.documentElement.dataset.billingLocked='true'
        window.location.replace('/login')
      }}catch{if(!login)end(true)}
    }
    window.addEventListener('billing:unauthorized',unauthorized)
    window.addEventListener('pagehide',hide)
    window.addEventListener('pageshow',show)
    document.addEventListener('visibilitychange',visible)
    for(const event of ['pointerdown','keydown','input','wheel'])window.addEventListener(event,userActivity,{passive:true})
    channel?.addEventListener('message',otherTab)
    if(!login)void status()
    return ()=>{
      active=false
      window.clearTimeout(timer)
      channel?.close()
      window.removeEventListener('billing:unauthorized',unauthorized)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('pageshow',show)
      document.removeEventListener('visibilitychange',visible)
      for(const event of ['pointerdown','keydown','input','wheel'])window.removeEventListener(event,userActivity)
    }
  },[login])
  if(login)return <Login expired={new URLSearchParams(location.search).has('expired')}/>
  if(authenticated)return <Root onLogout={async()=>{
    await signOut()
    document.documentElement.dataset.billingLocked='true'
    setAuthenticated(false)
    const channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('go2clients-billing-session')
    channel?.postMessage('ended');channel?.close()
    window.location.replace('/login')
  }}/>
  return <main className="center-page">{error?
    <div className="center-card"><Callout error>{error}</Callout><Button onClick={()=>window.location.reload()}>Reload</Button></div>:
    <Loading text="Opening Go2clients Billing…"/>}</main>
}

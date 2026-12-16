import { Children, cloneElement, isValidElement, useEffect, useId, useRef } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { CircleAlert, Inbox, LoaderCircle, X } from 'lucide-react'
import { Link, useBlocker } from 'react-router-dom'
import { isDomesticSupplyState, states } from '../shared/domain.ts'

export function Button({className='',variant='secondary',...props}: ButtonHTMLAttributes<HTMLButtonElement> & {variant?:'primary'|'secondary'|'danger'|'plain'}) {
  return <button type="button" className={'button '+variant+' '+className} {...props}/>
}
export function ActionLink({to,children,primary=false}:{to:string;children:ReactNode;primary?:boolean}) {
  return <Link className={'button '+(primary?'primary':'secondary')} to={to}>{children}</Link>
}
export function Intro({title,description,children}:{title:string;description?:ReactNode;children?:ReactNode}) {
  return <header className="page-intro"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children && <div className="page-actions">{children}</div>}</header>
}
export function Panel({title,action,children,className=''}:{title?:string;action?:ReactNode;children:ReactNode;className?:string}) {
  return <section className={'panel '+className}>{(title || action) && <header className="panel-head"><h2>{title}</h2>{action}</header>}{children}</section>
}
export function Empty({title,description,action}:{title:string;description?:string;action?:ReactNode}) {
  return <div className="empty"><span className="empty-icon"><Inbox size={20}/></span><strong>{title}</strong>{description && <p>{description}</p>}{action}</div>
}
export function Loading({text='Loading…'}:{text?:string}) {
  return <div className="loading" role="status"><LoaderCircle size={20} className="spin"/>{text}</div>
}
export function Callout({children,error=false}:{children:ReactNode;error?:boolean}) {
  return <div className={'callout '+(error?'error':'')} role={error?'alert':undefined}><CircleAlert size={17}/><div>{children}</div></div>
}
export function Field({label,error,hint,children}:{label:string;error?:string;hint?:string;children:ReactNode}) {
  const id=useId()
  const help=error ?? hint
  function attach(node:ReactNode):ReactNode {
    if(!isValidElement<{id?:string; 'aria-invalid'?:boolean; 'aria-describedby'?:string; children?:ReactNode}>(node))return node
    if(node.type==='input' || node.type==='select' || node.type==='textarea'){
      return cloneElement(node,{id,'aria-invalid':Boolean(error),'aria-describedby':help?id+'-help':undefined})
    }
    if(node.type==='span')return cloneElement(node,{},Children.map(node.props.children,attach))
    return node
  }
  return <div className="field"><label htmlFor={id}>{label}</label>{Children.map(children,attach)}
    {help && <small id={id+'-help'} className={error?'error-text':undefined}>{help}</small>}</div>
}
export function StateOptions() {
  return <><option value="">Select state</option>{Object.entries(states).filter(([code])=>isDomesticSupplyState(code)).sort((a,b)=>a[1].localeCompare(b[1])).map(([code,label])=><option key={code} value={code}>{label} ({code})</option>)}</>
}
export function Dialog({title,children,onClose,className}:{title:string;children:ReactNode;onClose:()=>void;className?:string}) {
  const ref=useRef<HTMLDialogElement>(null)
  const heading=useId()
  useEffect(()=>{ const dialog=ref.current; dialog?.showModal(); return ()=>dialog?.close() },[])
  return <dialog className={className} ref={ref} aria-labelledby={heading} onCancel={e=>{e.preventDefault();onClose()}}>
    <div className="dialog-head"><h2 id={heading}>{title}</h2><Button variant="plain" aria-label="Close dialog" onClick={onClose}><X size={20}/></Button></div>
    <div className="dialog-body">{children}</div>
  </dialog>
}
export function useUnsaved(dirty: boolean) {
  const blocker=useBlocker(dirty)
  useEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{ if(dirty && document.documentElement.dataset.billingLocked!=='true'){e.preventDefault();e.returnValue=''} }
    const logout=(event:Event)=>{if(dirty && !window.confirm('Sign out without saving your changes?'))event.preventDefault()}
    window.addEventListener('beforeunload',warn)
    window.addEventListener('billing:logout',logout)
    return ()=>{
      window.removeEventListener('beforeunload',warn)
      window.removeEventListener('billing:logout',logout)
    }
  },[dirty])
  useEffect(()=>{
    if (blocker.state==='blocked') {
      if (window.confirm('Leave without saving your changes?')) blocker.proceed()
      else blocker.reset()
    }
  },[blocker])
}
export function saveBlob(blob: Blob,name:string) {
  const url=URL.createObjectURL(blob)
  const anchor=document.createElement('a')
  anchor.href=url; anchor.download=name
  document.body.append(anchor); anchor.click(); anchor.remove()
  window.setTimeout(()=>URL.revokeObjectURL(url),60000)
}

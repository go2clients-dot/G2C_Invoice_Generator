import { createContext, useContext, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ClipboardList, FilePlus2, Files, LayoutDashboard, LogOut, Menu, ReceiptText, Settings, UserRound, X } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import type { DocumentForm } from '../shared/forms.ts'
import type { Identity } from '../shared/domain.ts'
import { companySettings, errorText, session } from './api'
import type { CompanySettings } from './api'
import { Button, Callout, Intro, Loading, Panel } from './ui'

type Workspace={identity:Identity;settings:CompanySettings;logo?:string;refresh:()=>Promise<void>;
  notify:(message:string,error?:boolean)=>void;conversion:DocumentForm|null;setConversion:(value:DocumentForm|null)=>void}
const Context=createContext<Workspace|null>(null)
export function useWorkspace(){return useContext(Context)!}
const links=[
  {href:'/',name:'Dashboard',icon:LayoutDashboard},{href:'/invoices/new',name:'Create Invoice',icon:FilePlus2},
  {href:'/estimates/new',name:'Create Estimate',icon:ClipboardList},{href:'/invoices',name:'Saved Invoices',icon:Files},
  {href:'/terms',name:'Terms & Conditions',icon:ReceiptText},{href:'/settings',name:'Company Settings',icon:Settings}
]

export function Brand({src,short=false}:{src?:string;short?:boolean}){
  return <div className="brand">
    {src?<span className="brand-image"><img src={src} alt="Go2clients"/></span>:<span className="brand-icon"><ReceiptText size={21}/></span>}
    {!short && <span className="brand-copy"><strong>Go2clients<span> Billing</span></strong><small>Invoice &amp; Estimate Management</small></span>}
  </div>
}
export function Root({onLogout}:{onLogout:()=>Promise<void>}){
  const location=useLocation()
  const [data,setData]=useState<{identity:Identity;settings:CompanySettings}>()
  const [error,setError]=useState('')
  const [toast,setToast]=useState<{message:string;error:boolean}|null>(null)
  const [conversion,setConversion]=useState<DocumentForm|null>(null)
  const [collapsed,setCollapsed]=useState(false)
  const [drawer,setDrawer]=useState(false)
  const [signingOut,setSigningOut]=useState(false)
  async function refresh(){const [identity,settings]=await Promise.all([session(),companySettings()]);setData({identity,settings})}
  useEffect(()=>{void refresh().catch(err=>setError(errorText(err)))},[])
  useEffect(()=>{setDrawer(false);if(location.pathname!=='/invoices/new')setConversion(null)},[location.pathname])
  useEffect(()=>{
    if(!toast)return
    const timer=window.setTimeout(()=>setToast(null),5000)
    return ()=>window.clearTimeout(timer)
  },[toast])
  const notify=(message:string,isError=false)=>setToast({message,error:isError})
  async function logout(){
    if(signingOut || !window.dispatchEvent(new Event('billing:logout',{cancelable:true})))return
    setSigningOut(true)
    try{await onLogout()}
    catch{notify('Could not sign out. Please try again.',true);setSigningOut(false)}
  }
  if(!data)return <main className="center-page"><div className="center-card"><Brand/>
    {error?<><h1>Company access</h1><Callout error>{error}</Callout><Button onClick={()=>window.location.reload()}>Reload</Button></>:<Loading text="Opening Go2clients Billing…"/>}
  </div></main>
  const {identity,settings}=data
  const logo=settings.hasLogo?'/api/branding/logo?v='+encodeURIComponent(settings.revision??'') : undefined
  const active=links.find(item=>item.href===location.pathname)
  return <Context.Provider value={{identity,settings,logo,refresh,notify,conversion,setConversion}}>
    <div className={'workspace '+(collapsed?'collapsed':'')}>
      {drawer && <button className="drawer-overlay" type="button" onClick={()=>setDrawer(false)} aria-label="Close navigation"/>}
      <aside className={'sidebar '+(drawer?'drawer-open':'')} aria-label="Main navigation">
        <div className="sidebar-brand"><Link to="/" aria-label="Go2clients Billing dashboard"><Brand src={logo} short={collapsed}/></Link>
          <Button variant="plain" className="mobile-close" onClick={()=>setDrawer(false)} aria-label="Close navigation"><X size={20}/></Button></div>
        <nav>{links.map(({href,icon:Icon,name})=><NavLink to={href} end key={href} title={name}><Icon size={19}/><span>{name}</span></NavLink>)}</nav>
        <div className="sidebar-bottom">
          <NavLink to="/profile" title="User Information"><UserRound size={18}/><span>User Information</span></NavLink>
          <button type="button" onClick={()=>void logout()} disabled={signingOut} title="Logout"><LogOut size={18}/><span>Logout</span></button>
          <button className="collapse-toggle" type="button" onClick={()=>setCollapsed(!collapsed)} aria-label={collapsed?'Expand sidebar':'Collapse sidebar'}>
            {collapsed?<ChevronRight size={18}/>:<ChevronLeft size={18}/>}<span>Collapse sidebar</span></button>
        </div>
      </aside>
      <div className="workspace-body">
        <header className="topbar">
          <div><Button className="mobile-menu" variant="plain" aria-label="Open navigation" onClick={()=>setDrawer(true)}><Menu size={21}/></Button>
          <span className="breadcrumb">Workspace <ChevronRight size={13}/> <strong>{active?.name??'User Information'}</strong></span></div>
          <Link className="account-menu" to="/profile"><span className="avatar">{identity.email[0]?.toUpperCase()}</span>
            <span><strong>{identity.email}</strong></span></Link>
        </header>
        <main className="page" id="main-content"><Outlet/></main>
      </div>
      {toast && <div className="toast" role={toast.error?undefined:'status'}><Callout error={toast.error}>{toast.message}</Callout>
        <Button variant="plain" aria-label="Dismiss notification" onClick={()=>setToast(null)}><X size={16}/></Button></div>}
    </div>
  </Context.Provider>
}
export function Profile(){
  const {identity}=useWorkspace()
  return <><Intro title="User Information"/><Panel title="Billing account" className="narrow">
    <div className="panel-content"><dl className="details-list"><div><dt>Email address</dt><dd>{identity.email}</dd></div>
    </dl></div>
  </Panel></>
}

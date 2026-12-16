import { useEffect, useState } from 'react'
import { CalendarDays, FilePlus2, FileText, Files, ReceiptText } from 'lucide-react'
import { displayDate, today } from '../shared/domain.ts'
import { dashboard, errorText } from './api'
import type { DashboardData } from './api'
import { ArchiveTable } from './records'
import { ActionLink, Callout, Intro, Loading, Panel } from './ui'
import { useWorkspace } from './workspace'

export function Dashboard(){
  const {identity}=useWorkspace()
  const [data,setData]=useState<DashboardData>()
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    dashboard().then(result=>{if(active)setData(result)}).catch(err=>{if(active)setError(errorText(err))})
    return ()=>{active=false}
  },[])
  return <>
    <Intro title="Dashboard" description="Create invoices, generate estimates and access your saved documents."/>
    <div className="dashboard-filter">
      <div className="dashboard-date"><CalendarDays size={16}/>{displayDate(today())}</div>
    </div>
    <p className="dashboard-welcome">Welcome, {identity.email.split('@')[0]}.</p>
    {error && <Callout error>{error}</Callout>}
    {data?<div className="stat-grid stat-grid-three">
      {[{label:'Total Saved Invoices',value:data.total,Icon:Files},{label:'Invoices Generated This Month',value:data.month,Icon:CalendarDays},
        {label:'Invoices Generated This Financial Year',value:data.year,Icon:ReceiptText}].map(({label,value,Icon},index)=><div className="stat-card" key={label}>
          <div><span>{label}</span><strong>{value}</strong></div><span className={'stat-icon '+(index===0?'yellow':'')}><Icon size={19}/></span></div>)}
    </div>:!error&&<Loading text="Loading archive counts…"/>}
    <Panel title="Quick actions"><div className="panel-content row-actions">
      <ActionLink primary to="/invoices/new"><FilePlus2 size={16}/>Create Invoice</ActionLink>
      <ActionLink to="/estimates/new"><ReceiptText size={16}/>Create Estimate</ActionLink>
      <ActionLink to="/invoices"><FileText size={16}/>View Saved Invoices</ActionLink>
    </div></Panel>
    {data&&<Panel title="Recent invoices"><ArchiveTable rows={data.recent} recent/></Panel>}
  </>
}

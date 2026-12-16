import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Eye, Plus, Printer, Search } from 'lucide-react'
import { displayDate, financialYear, today } from '../shared/domain.ts'
import type { ArchiveEntry } from '../shared/domain.ts'
import { archivePage, archivePdf, errorText } from './api'
import type { ArchivePage, PdfFile } from './api'
import { printPdf } from './print'
import { PdfPreview } from './pdf-preview'
import { ActionLink, Button, Callout, Dialog, Empty, Field, Intro, Loading, Panel } from './ui'

export function ArchiveTable({rows,recent=false}:{rows:ArchiveEntry[];recent?:boolean}){
  const [selection,setSelection]=useState<ArchiveEntry|null>(null)
  const [file,setFile]=useState<PdfFile>()
  const [error,setError]=useState('')
  const [printError,setPrintError]=useState('')
  const [printing,setPrinting]=useState('')
  async function print(row:ArchiveEntry){
    if(window.matchMedia('(pointer: coarse)').matches){
      window.open('/api/invoices/'+row.id+'/preview','_blank','noopener,noreferrer')
      return
    }
    setPrinting(row.id);setPrintError('')
    try{printPdf(await archivePdf(row.id),setPrintError)}
    catch(err){setPrintError(errorText(err))}
    finally{setPrinting('')}
  }
  useEffect(()=>{
    if(!selection)return
    let active=true
    setFile(undefined);setError('')
    archivePdf(selection.id).then(value=>{if(active)setFile(value)}).catch(err=>{if(active)setError(errorText(err))})
    return ()=>{active=false}
  },[selection])
  return <>
    {printError && <div className="panel-content"><Callout error>{printError}</Callout></div>}
    {rows.length?<div className="table-scroll"><table>
      <thead><tr><th scope="col">Invoice Number</th><th scope="col">Customer Name</th><th scope="col">Invoice Date</th><th scope="col">Actions</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}><td><strong>{row.number}</strong></td><td>{row.customer}</td><td>{displayDate(row.date)}</td><td>
        <div className="row-actions">
          <Button className="small" onClick={()=>{setFile(undefined);setError('');setSelection(row)}}><Eye size={14}/>Preview PDF</Button>
          <a className="button secondary small" href={'/api/invoices/'+row.id+'/download'} download><Download size={14}/>Download PDF</a>
          {!recent && <Button className="small" disabled={Boolean(printing)} onClick={()=>void print(row)}><Printer size={14}/>{printing===row.id?'Retrieving…':'Print PDF'}</Button>}
        </div>
      </td></tr>)}</tbody>
    </table></div>:<Empty title="No saved invoices found."/>}
    {selection && <Dialog title={selection.number} onClose={()=>setSelection(null)} className="archive-dialog">
      {error?<Callout error>{error}</Callout>:file?<PdfPreview file={file}/>:<Loading text="Retrieving original PDF…"/>}
      <div className="row-actions end"><Button onClick={()=>setSelection(null)}>Close</Button></div>
    </Dialog>}
  </>
}
export function Records(){
  const [term,setTerm]=useState('')
  const [year,setYear]=useState('')
  const [from,setFrom]=useState('')
  const [to,setTo]=useState('')
  const [sort,setSort]=useState('newest')
  const [page,setPage]=useState(1)
  const [data,setData]=useState<ArchivePage>()
  const [error,setError]=useState('')
  const [refresh,setRefresh]=useState(0)
  const [loading,setLoading]=useState(true)
  useEffect(()=>{
    const controller=new AbortController()
    setError('');setLoading(true)
    const timer=window.setTimeout(()=>{
      const query=new URLSearchParams({search:term.trim(),year,from,to,sort,page:String(page)})
      archivePage(query,controller.signal).then(value=>{if(!controller.signal.aborted)setData(value)})
        .catch(err=>{if(!controller.signal.aborted)setError(errorText(err))})
        .finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    },200)
    return ()=>{window.clearTimeout(timer);controller.abort()}
  },[term,year,from,to,sort,page,refresh])
  const current=financialYear(today())
  return <>
    <Intro title="Saved Invoices" description="View, preview and download your previously generated invoices.">
      <ActionLink to="/invoices/new" primary><Plus size={16}/>Create Invoice</ActionLink>
    </Intro>
    <Panel>
      <div className="filter-bar">
        <Field label="Search invoices"><span className="search-input"><Search size={17}/><input value={term} onChange={e=>{setTerm(e.target.value);setPage(1)}}
          placeholder="Invoice number or customer name"/></span></Field>
        <Field label="Financial year"><select value={year} onChange={e=>{setYear(e.target.value);setPage(1)}}>
          <option value="">All years</option>
          {Array.from({length:current-1999},(_,i)=>current-i).map(value=><option value={value} key={value}>{value}–{value+1}</option>)}
        </select></Field>
        <Field label="Invoice date from"><input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1)}}/></Field>
        <Field label="Invoice date to"><input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPage(1)}}/></Field>
        <Field label="Sort"><select value={sort} onChange={e=>{setSort(e.target.value);setPage(1)}}><option value="newest">Newest</option><option value="oldest">Oldest</option></select></Field>
      </div>
      {from && to && from>to?<div className="panel-content"><Callout error>Choose an end date on or after the start date.</Callout></div>:
        error?<div className="panel-content stack"><Callout error>{error}</Callout><Button onClick={()=>setRefresh(refresh+1)}>Retry</Button></div>:
          loading || !data?<Loading text="Loading saved invoices…"/>:<>
            <ArchiveTable rows={data.items}/>
            {data.total>0 && <footer className="pagination"><span>{(data.page-1)*data.pageSize+1}–{Math.min(data.page*data.pageSize,data.total)} of {data.total}</span>
              <div><Button aria-label="Previous page" disabled={data.page<2} onClick={()=>setPage(data.page-1)}><ChevronLeft size={16}/></Button>
                <Button aria-label="Next page" disabled={data.page*data.pageSize>=data.total} onClick={()=>setPage(data.page+1)}><ChevronRight size={16}/></Button></div></footer>}
          </>}
    </Panel>
  </>
}

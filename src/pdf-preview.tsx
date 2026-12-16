import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react'
import type { PdfFile } from './api'
import { Button, Callout, Panel, saveBlob } from './ui'
import { printPdf } from './print'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc=workerUrl

export function PdfPreview({file,title='PDF preview',canDownload=true,canPrint=true,onDownload}:{file:PdfFile;title?:string;canDownload?:boolean;canPrint?:boolean;onDownload?:()=>void}){
  const [url,setUrl]=useState('')
  const [previewMessage,setPreviewMessage]=useState('')
  useEffect(()=>{
    const next=URL.createObjectURL(file.blob)
    setUrl(next);setPreviewMessage('')
    return ()=>URL.revokeObjectURL(next)
  },[file])
  return <Panel title={title} className="pdf-panel" action={url && <a className="text-button" href={url} target="_blank" rel="noreferrer" aria-label="Open PDF in a new tab"><ArrowUpRight size={16}/></a>}>
    <PdfCanvas blob={file.blob} onError={setPreviewMessage}/>
    {previewMessage && <div className="panel-content"><Callout>{previewMessage}</Callout></div>}
    {(canDownload||canPrint) && <div className="pdf-actions">
      {canDownload && <Button onClick={onDownload??(()=>saveBlob(file.blob,file.name))}><Download size={16}/>Download PDF</Button>}
      {canPrint && <Button onClick={()=>printPdf(file,setPreviewMessage)}><Printer size={16}/>Print PDF</Button>}
    </div>}
  </Panel>
}

function PdfCanvas({blob,onError}:{blob:Blob;onError:(value:string)=>void}){
  const [pdf,setPdf]=useState<PDFDocumentProxy|null>(null)
  const [page,setPage]=useState(1)
  const [width,setWidth]=useState(0)
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const stage=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    let active=true
    let cancel:(()=>void)|undefined
    blob.arrayBuffer().then(buffer=>{
      if(!active)return
      const task=getDocument({data:buffer, isEvalSupported:false})
      cancel=()=>{void task.destroy()}
      return task.promise.then(document=>{if(active)setPdf(document)})
    }).catch(()=>{if(active)onError('The preview could not be displayed. Open or download the PDF to view it.')})
    return ()=>{active=false;cancel?.()}
  },[blob,onError])
  useEffect(()=>{
    if(!stage.current)return
    const observer=new ResizeObserver(([entry])=>setWidth(entry.contentRect.width))
    observer.observe(stage.current)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    const canvas=canvasRef.current
    if(!pdf || !canvas || !width)return
    let active=true
    let cancel:(()=>void)|undefined
    void pdf.getPage(page).then(result=>{
      if(!active)return
      const view=result.getViewport({scale:1})
      const scale=width/view.width
      const density=Math.min(window.devicePixelRatio||1,2)
      const viewport=result.getViewport({scale:scale*density})
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
      const task=result.render({canvas,viewport})
      cancel=()=>task.cancel()
      return task.promise
    }).catch(()=>{if(active)onError('This page could not be rendered. Open or download the PDF to view it.')})
    return ()=>{active=false;cancel?.()}
  },[pdf,page,width,onError])
  return <>
    <div className="pdf-stage"><div ref={stage}><canvas ref={canvasRef} aria-label={'PDF page '+page}/></div></div>
    {pdf && <div className="pdf-nav">
      <Button aria-label="Previous PDF page" disabled={page<=1} onClick={()=>setPage(page-1)}><ChevronLeft size={16}/></Button>
      <span>Page {page} of {pdf.numPages}</span>
      <Button aria-label="Next PDF page" disabled={page>=pdf.numPages} onClick={()=>setPage(page+1)}><ChevronRight size={16}/></Button>
    </div>}
  </>
}

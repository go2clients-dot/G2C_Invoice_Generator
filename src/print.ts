import type { PdfFile } from './api'

export function printPdf(file:PdfFile,report:(message:string)=>void,tab?:Window|null){
  const url=URL.createObjectURL(file.blob)
  if(window.matchMedia('(pointer: coarse)').matches){
    if(tab){
      tab.location.replace(url)
      report('Use the PDF viewer’s print command.')
    }else{
      const viewer=window.open('')
      if(viewer){
        viewer.opener=null
        viewer.location.replace(url)
        report('Use the PDF viewer’s print command.')
      }else report('Open the finalized PDF and use the viewer’s print command.')
    }
    window.setTimeout(()=>URL.revokeObjectURL(url),120_000)
    return
  }
  const frame=document.createElement('iframe')
  frame.className='print-frame'
  frame.title='Print PDF'
  frame.onload=()=>{
    try{frame.contentWindow?.focus();frame.contentWindow?.print()}
    catch{report('Open the PDF and use its print command.')}
  }
  frame.src=url
  document.body.append(frame)
  window.setTimeout(()=>{frame.remove();URL.revokeObjectURL(url)},120_000)
}

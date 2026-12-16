import { useEffect, useRef, useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowDown, ArrowUp, Copy, Download, Eye, Plus, Printer, RotateCcw, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { amountWords, blankLine, labelFor, money, standardGstRate, summary, states, taxReviewMessage, today } from '../shared/domain.ts'
import { invoiceYear, parseDocumentNumber } from '../shared/invoice-number.ts'
import type { Kind } from '../shared/domain.ts'
import { documentAmounts, documentSchema } from '../shared/forms.ts'
import type { DocumentForm } from '../shared/forms.ts'
import { ApiError, errorText, finalizePdf, nextDocumentNumber, previewPdf } from './api'
import type { PdfFile } from './api'
import { PdfPreview } from './pdf-preview'
import { printPdf } from './print'
import { serviceNames } from '../shared/services.ts'
import { phoneFieldProps } from './phone-field'
import { Button, Callout, Empty, Field, Intro, Panel, saveBlob, StateOptions, useUnsaved } from './ui'
import { useWorkspace } from './workspace'

function initial(converted?:DocumentForm|null):DocumentForm{
  const date=today()
  return {
    recipient:converted?.recipient??{name:'',business:'',address:'',phone:'',gstin:''},
    document_date:date,
    supply_state:converted?.supply_state??'33',
    notes:converted?.notes??'',lines:converted?.lines??[blankLine()],received:'0'
  }
}
type FinalAction='download'|'print'
export function DocumentPage({kind}:{kind:Kind}){
  const {settings,conversion,setConversion,notify}=useWorkspace()
  const {company,hasLogo,hasSignature}=settings
  const invoice=kind==='invoice'
  const label=labelFor(kind)
  const navigate=useNavigate()
  const [enteredNumber,setEnteredNumber]=useState<string|null>(null)
  const [suggestion,setSuggestion]=useState<{date:string;number:string|null;error?:string}|null>(null)
  const [numberError,setNumberError]=useState('')
  const [replacement,setReplacement]=useState<string|null>(null)
  const [suggestionVersion,reloadSuggestion]=useState(0)
  const [file,setFile]=useState<{pdf:PdfFile;stamp:string;final:boolean}|null>(null)
  const [busy,setBusy]=useState('')
  const [previewError,setPreviewError]=useState('')
  const [error,setError]=useState('')
  const [converting,setConverting]=useState(false)
  const [retry,setRetry]=useState(false)
  const request=useRef<{attempt:string;form:DocumentForm;number:string;action:FinalAction}|null>(null)
  const active=useRef(false)
  const finalized=Boolean(file?.final)
  const {register,control,watch,handleSubmit,reset,setValue,formState:{errors,isDirty}}=useForm<DocumentForm>({
    resolver:zodResolver(documentSchema),defaultValues:initial(invoice?conversion:null)
  })
  const items=useFieldArray({control,name:'lines'})
  const values=watch()
  const date=values.document_date
  const currentSuggestion=suggestion?.date===date?suggestion:null
  const number=enteredNumber??currentSuggestion?.number??''
  useUnsaved(!converting && !finalized && (isDirty || enteredNumber!==null || Boolean(file)||retry))
  useEffect(()=>{
    try{invoiceYear(date,kind)}catch{return}
    const controller=new AbortController()
    nextDocumentNumber(kind,date,controller.signal).then(result=>{
      if(!controller.signal.aborted)setSuggestion({date,number:result.number})
    }).catch(error=>{
      if(!controller.signal.aborted)setSuggestion({date,number:null,error:errorText(error)})
    })
    return ()=>controller.abort()
  },[date,kind,suggestionVersion])
  useEffect(()=>{if(invoice && conversion)setConversion(null)},[invoice,conversion,setConversion])
  useEffect(()=>{if(converting)navigate('/invoices/new')},[converting,navigate])
  let amountError=''
  let amountData:ReturnType<typeof documentAmounts>|undefined
  try{amountData=documentAmounts(values,kind,company.gstin)}catch(err){amountError=errorText(err)}
  const stamp=JSON.stringify({form:values,number})
  const visible=file && (file.final || file.stamp===stamp) ? file : null
  useEffect(()=>{
    setPreviewError('')
    if(!file || file.final || file.stamp===stamp || busy || retry || converting)return
    const saved=JSON.parse(stamp) as {form:unknown;number:string}
    const parsed=documentSchema.safeParse(saved.form)
    if(!parsed.success)return
    let previewNumber=''
    try{
      previewNumber=parseDocumentNumber(kind,saved.number,parsed.data.document_date).number
      documentAmounts(parsed.data,kind,company.gstin,!invoice)
    }
    catch(err){setPreviewError(errorText(err));return}
    const controller=new AbortController()
    const timer=window.setTimeout(()=>{
      if(active.current)return
      previewPdf(kind,parsed.data,previewNumber,controller.signal).then(pdf=>{
        if(!controller.signal.aborted && !active.current)setFile({pdf,stamp,final:false})
      }).catch(err=>{
        if(!controller.signal.aborted && !active.current)setPreviewError(errorText(err))
      })
    },350)
    return ()=>{window.clearTimeout(timer);controller.abort()}
  },[busy,company.gstin,converting,file,invoice,kind,retry,stamp])
  
  function clear(){
    if(active.current)return
    if((isDirty || enteredNumber!==null || file || retry) && !window.confirm(retry?
      (invoice?'Discard this attempt? Check Saved Invoices before issuing the same invoice again.':'Discard this attempt? Its estimate number may already have been used.'):'Clear this document form?'))return
    setEnteredNumber(null);setSuggestion(null);setNumberError('');setReplacement(null);reloadSuggestion(version=>version+1)
    reset(initial());setFile(null);setError('');setRetry(false);request.current=null
  }
  async function generate(data:DocumentForm,action:'preview'|FinalAction){
    if(active.current)return
    active.current=true;setBusy(action);setError('')
    let printTab:Window|null=null
    try{
      const final=action!=='preview'
      let confirmedNumber:string
      setNumberError('')
      try{confirmedNumber=parseDocumentNumber(kind,number,data.document_date).number}
      catch(err){setNumberError(errorText(err));return}
      documentAmounts(data,kind,company.gstin,final||!invoice)
      if(final && !request.current){
        if(invoice){
          const place=states[data.supply_state]
          if(!window.confirm('Confirm '+place+' as the Place of Supply and issue '+confirmedNumber+' at '+standardGstRate+'% GST?'))return
        }
        request.current={attempt:Date.now()+'-'+crypto.randomUUID(),form:data,number:confirmedNumber,action}
        setRetry(true)
      }
      if(action==='print' && window.matchMedia('(pointer: coarse)').matches){
        printTab=window.open('')
        if(printTab)printTab.opener=null
      }
      const pending=request.current
      const pdf=final && pending
        ?await finalizePdf(kind,pending.form,pending.attempt,pending.number)
        :await previewPdf(kind,data,confirmedNumber)
      setFile({pdf,stamp,final})
      if(final){
        setEnteredNumber(confirmedNumber)
        setRetry(false)
        if(invoice)notify('Invoice generated and saved successfully.')
      }
      if(action==='download')saveBlob(pdf.blob,pdf.name)
      if(action==='print')printPdf(pdf,notify,printTab)
    }catch(err){
      printTab?.close()
      if(err instanceof ApiError && [400,413,415,422].includes(err.status)){request.current=null;setRetry(false)}
      if(err instanceof ApiError && err.status===409 && err.nextNumber!==undefined){
        request.current=null;setRetry(false);setNumberError(err.message);setReplacement(err.nextNumber)
      }else setError(errorText(err))
    }
    finally{active.current=false;setBusy('')}
  }
  const retryIssue=()=>{if(request.current)void generate(request.current.form,request.current.action)}
  const download=()=>{
    if(file?.final){saveBlob(file.pdf.blob,file.pdf.name);return}
    if(retry){retryIssue();return}
    void handleSubmit(data=>generate(data,'download'))()
  }
  const print=()=>{
    if(visible && (invoice || visible.final)){printPdf(visible.pdf,notify);return}
    if(!invoice)void handleSubmit(data=>generate(data,'print'))()
  }
  function convert(data:DocumentForm){
    if(active.current)return
    try{documentAmounts(data,'invoice',company.gstin)}
    catch(err){setError(errorText(err));return}
    setConversion(data);setConverting(true)
  }
  const ready=hasLogo && hasSignature
  const phoneField=phoneFieldProps(register('recipient.phone'),value=>setValue('recipient.phone',value,{shouldDirty:true,shouldValidate:true}))
  const gstinField=register('recipient.gstin')
  const summaryRows=amountData?summary(amountData.totals,kind,amountData.received):[]
  return <>
    <Intro title={'Create '+label} description="Enter customer and service details."/>
    {!ready && <Callout>Upload the official logo and signature in Company Settings before generating final documents.</Callout>}
    {retry && <Callout>{invoice?'Retry uses the same issuance request and recovers the original invoice if it was already archived.':'Retry uses the same estimate number and finalization request.'}</Callout>}
    <div className="document-layout">
      <form className="document-form stack" onSubmit={handleSubmit(data=>generate(data,'preview'))}>
        <fieldset className="stack" disabled={!!busy||finalized||retry}>
          <Panel title={label+' Information'}><div className="panel-content form-grid document-info">
            <div className="document-reference">
              <Field label={label+' Number'} error={numberError||currentSuggestion?.error}
                hint={currentSuggestion && !currentSuggestion.number && !currentSuggestion.error?'No automatic number available for this series.':undefined}>
                <input required value={number} autoComplete="off" onChange={event=>{
                  setEnteredNumber(event.target.value);setNumberError('');setReplacement(null)
                }} onBlur={()=>{
                  if(enteredNumber===null)return
                  try{setEnteredNumber(parseDocumentNumber(kind,number,date).number)}
                  catch(err){setNumberError(errorText(err))}
                }}/>
              </Field>
              {replacement && <Button variant="plain" onClick={()=>{
                setEnteredNumber(replacement);setNumberError('');setReplacement(null)
              }}>Use {replacement}</Button>}
            </div>
            <Field label={label+' date'} error={errors.document_date?.message}><input type="date" required {...register('document_date')}/></Field>
          </div></Panel>
          <Panel title="Customer Information"><div className="panel-content stack">
            <div className="form-grid customer-fields">
              <Field label="Customer Name" error={errors.recipient?.name?.message}><input required {...register('recipient.name')}/></Field>
              <Field label="Company Name (Optional)" error={errors.recipient?.business?.message}><input {...register('recipient.business')}/></Field>
              <Field label="Phone Number" error={errors.recipient?.phone?.message}><input required {...phoneField}/></Field>
              <Field label="GSTIN" error={errors.recipient?.gstin?.message} hint="Optional">
                <input className="uppercase" placeholder="Enter GSTIN, if applicable" {...gstinField}
                  onBlur={event=>{setValue('recipient.gstin',event.target.value.trim().toUpperCase(),{shouldDirty:true});void gstinField.onBlur(event)}}/>
              </Field>
            </div>
            <Field label="Billing Address" error={errors.recipient?.address?.message} hint="Include the city, state, and PIN code.">
              <textarea required rows={3} {...register('recipient.address')}/>
            </Field>
            <Field label="Place of Supply" error={values.supply_state==='review'?undefined:errors.supply_state?.message}>
              <select required {...register('supply_state')}><StateOptions/><option value="review">Requires separate tax review</option></select>
            </Field>
            {values.supply_state==='review' && <Callout error>{taxReviewMessage}</Callout>}
          </div></Panel>
          <Panel title="Service Details" action={<Button className="small" onClick={()=>items.append(blankLine())} disabled={items.fields.length>=100}><Plus size={15}/>Add Service</Button>}>
            <div className="panel-content stack">
              <datalist id="services">{serviceNames.map(name=><option key={name} value={name}/>)}</datalist>
              {items.fields.map((item,index)=>{
                const service=values.lines[index]
                const fieldErrors=errors.lines?.[index]
                const subtotal=amountData?.totals.lines[index]
                return <div key={item.id} className="line-item">
                  <div className="line-item-head"><strong>Service {index+1}</strong><div className="row-actions">
                    <Button variant="plain" aria-label={'Move service '+(index+1)+' up'} disabled={index===0} onClick={()=>items.move(index,index-1)}><ArrowUp size={16}/></Button>
                    <Button variant="plain" aria-label={'Move service '+(index+1)+' down'} disabled={index===items.fields.length-1} onClick={()=>items.move(index,index+1)}><ArrowDown size={16}/></Button>
                    <Button variant="plain" aria-label={'Duplicate Service '+(index+1)} disabled={items.fields.length>=100} onClick={()=>items.insert(index+1,{...service})}><Copy size={16}/></Button>
                    <Button variant="plain" aria-label={'Remove Service '+(index+1)} disabled={items.fields.length===1} onClick={()=>items.remove(index)}><Trash2 size={16}/></Button>
                  </div></div>
                  <Field label="Service Name" error={fieldErrors?.name?.message}>
                    <input required list="services" placeholder="Search or enter a service" {...register(`lines.${index}.name`)}/>
                  </Field>
                  <Field label="Service Description (Optional)" error={fieldErrors?.description?.message}><textarea rows={2} {...register(`lines.${index}.description`)}/></Field>
                  <div className="form-grid line-fields">
                    <Field label="Quantity" error={fieldErrors?.quantity?.message}><input inputMode="decimal" required {...register(`lines.${index}.quantity`)}/></Field>
                    <Field label="Service Rate (₹)" error={fieldErrors?.rate?.message}><input inputMode="decimal" required placeholder="Enter service rate" {...register(`lines.${index}.rate`)}/></Field>
                    <Field label="Discount (Optional)" error={fieldErrors?.discount?.message}><input inputMode="decimal" {...register(`lines.${index}.discount`)}/></Field>
                    <Field label="Discount Type"><select {...register(`lines.${index}.discount_mode`)}><option value="fixed">Fixed amount</option><option value="percent">Percentage</option></select></Field>
                  </div>
                  {subtotal && <div className="line-amounts">
                    <span>Taxable Amount {money(subtotal.taxable)}</span><span>Applicable GST ({standardGstRate}%) {money(subtotal.tax)}</span>
                    <strong>Total Amount {money(subtotal.total)}</strong>
                  </div>}
                </div>
              })}
            </div>
          </Panel>
          <Panel title="Financial Summary"><div className="panel-content stack">
            {invoice && <Field label="Advance Amount Received" error={errors.received?.message}><input inputMode="decimal" required {...register('received')}/></Field>}
            {amountData && <>
              <dl className="financial-summary">{summaryRows.map(row=><div className={row.tone??''} key={row.label}>
                <dt>{row.label}</dt><dd>{money(row.value)}</dd></div>)}</dl>
              <p className="billing-hint"><strong>Amount in Words:</strong> {amountWords(amountData.totals.total)}</p>
            </>}
            {amountError && values.supply_state && values.supply_state!=='review' && <p className="error-text" role="alert">{amountError}</p>}
          </div></Panel>
          <Panel title="Additional Notes"><div className="panel-content">
            <Field label="Notes (Optional)" error={errors.notes?.message}><textarea rows={3} {...register('notes')}/></Field>
          </div></Panel>
        </fieldset>
        <Panel title="Document Actions"><div className="panel-content stack">
          {error && <Callout error>{error}</Callout>}
          <div className="row-actions">
            <Button type="submit" disabled={!!busy||finalized||retry||values.supply_state==='review'||!ready}><Eye size={16}/>{busy==='preview'?'Preparing…':'Preview '+label}</Button>
            <Button variant="primary" onClick={download}
              disabled={!!busy||(invoice&&finalized)||(!finalized&&(!ready||values.supply_state==='review'))}><Download size={16}/>{busy==='download'?'Generating…':retry?(invoice?'Retry Issuance':'Retry Finalization'):invoice?'Generate & Download PDF':'Download Estimate PDF'}</Button>
            <Button disabled={!!busy||retry||(invoice?!visible:!ready||values.supply_state==='review')} onClick={print}><Printer size={16}/>Print PDF</Button>
            {!invoice && <Button onClick={handleSubmit(convert)} disabled={!!busy||retry||values.supply_state==='review'}>Convert to Invoice</Button>}
            <Button onClick={clear} disabled={!!busy}><RotateCcw size={16}/>Reset Form</Button>
          </div>
        </div></Panel>
      </form>
      {visible?<PdfPreview key={visible.pdf.name} title={invoice ? (visible.final?'Signed invoice preview':'Invoice draft preview') : (visible.final?'Signed estimate preview':'Estimate draft preview')}
        file={visible.pdf} canDownload={visible.final||(!invoice&&!busy&&!retry)} onDownload={download} canPrint={false}/>:<Panel title="PDF preview" className="pdf-panel">
        {previewError ? <div className="panel-content"><Callout error>{previewError}</Callout></div> :
          <Empty title={file?'Updating the preview':'Preview your '+kind} description={file?'The preview refreshes when the document details are valid.':'Complete the form and select Preview '+label+'.'}/>}
      </Panel>}
    </div>
  </>
}

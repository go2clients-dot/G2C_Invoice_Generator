import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowDown, ArrowUp, FileUp, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { validGstin } from '../shared/domain.ts'
import type { Policy } from '../shared/domain.ts'
import { phoneFieldProps } from './phone-field'
import { companySchema } from '../shared/forms.ts'
import { errorText, policies, put, readBrandImage } from './api'
import type { CompanySettings, Policies } from './api'
import { Button, Callout, Field, Intro, Loading, Panel, useUnsaved } from './ui'
import { useWorkspace } from './workspace'

function ImageUpload({title,url,onChange,file,privateImage=false}:{title:string;url?:string;file?:File;onChange:(value?:File)=>void;privateImage?:boolean}){
  const [preview,setPreview]=useState<string>()
  useEffect(()=>{
    if(!file){setPreview(undefined);return}
    const object=URL.createObjectURL(file);setPreview(object)
    return ()=>URL.revokeObjectURL(object)
  },[file])
  return <div className="asset-field">
    <div className="asset-preview">{preview||url?<img src={preview||url} alt={title}/>:<FileUp size={24}/>}</div>
    <Field label={title} hint={privateImage?'Private branding asset':'PNG, JPG, SVG or WEBP'}>
      <input type="file" accept=".png,.jpg,.jpeg,.svg,.webp" onChange={e=>onChange(e.target.files?.[0])}/>
    </Field>
  </div>
}
export function Settings(){
  const {settings,logo,refresh,notify}=useWorkspace()
  const {company,hasSignature}=settings
  const [logoFile,setLogoFile]=useState<File>()
  const [signatureFile,setSignatureFile]=useState<File>()
  const [error,setError]=useState('')
  const {register,handleSubmit,reset,watch,setValue,formState:{errors,isSubmitting,isDirty}}=useForm({
    resolver:zodResolver(companySchema),defaultValues:company
  })
  const phoneField=phoneFieldProps(register('phone'),value=>setValue('phone',value,{shouldDirty:true,shouldValidate:true}))
  useUnsaved(isDirty||Boolean(logoFile||signatureFile))
  return <>
    <Intro title="Company Settings" description="Manage the registered company profile and branding."/>
    <Panel title="Company information" className="narrow"><div className="panel-content stack">
      {error && <Callout error>{error}</Callout>}
      {(!settings.hasLogo||!hasSignature)&&<Callout>Upload the official Go2clients logo and blue signature to enable final documents.</Callout>}
      <form className="stack" onSubmit={handleSubmit(async data=>{
        setError('')
        try{
          if((!settings.hasLogo&&!logoFile)||(!hasSignature&&!signatureFile))throw new Error('The company logo and authorised signature are required.')
          const [newLogo,signature]=await Promise.all([logoFile?readBrandImage(logoFile):null,signatureFile?readBrandImage(signatureFile):null])
          await put<CompanySettings>('/company-settings',{company:data,logo:newLogo,signature,revision:settings.revision})
          await refresh()
          reset(data);setLogoFile(undefined);setSignatureFile(undefined);notify('Company settings saved.')
        }catch(err){setError(errorText(err))}
      })}>
        <ImageUpload key={'logo'+settings.revision} title="Company Logo" file={logoFile} url={logo} onChange={setLogoFile}/>
        <Field label="Registered Company Name" error={errors.name?.message}><input required {...register('name')}/></Field>
        <Field label="Company Address" error={errors.address?.message}><textarea required rows={3} {...register('address')}/></Field>
        <div className="form-grid">
          <Field label="GSTIN" error={errors.gstin?.message??(!validGstin(watch('gstin').trim().toUpperCase())?'Verify the GSTIN format and checksum.':undefined)}>
            <input required className="uppercase" maxLength={15} {...register('gstin')}/>
          </Field>
          <Field label="Phone Number" error={errors.phone?.message}><input required {...phoneField}/></Field>
        </div>
        <ImageUpload key={'signature'+settings.revision} title="Authorised Signature" file={signatureFile} onChange={setSignatureFile} privateImage
          url={hasSignature?'/api/branding/signature?v='+encodeURIComponent(settings.revision??''):undefined}/>
        <div className="row-actions end"><Button variant="primary" type="submit" disabled={isSubmitting}><Save size={16}/>{isSubmitting?'Saving…':'Save settings'}</Button></div>
      </form>
    </div></Panel>
  </>
}
export function Terms(){
  const {logo,notify}=useWorkspace()
  const [current,setCurrent]=useState<Policies>()
  const [draft,setDraft]=useState<Policy[]|null>(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [reload,setReload]=useState(0)
  useUnsaved(draft!==null)
  useEffect(()=>{
    let active=true
    setError('')
    policies().then(value=>{if(active)setCurrent(value)}).catch(err=>{if(active)setError(errorText(err))})
    return ()=>{active=false}
  },[reload])
  function update(index:number,change:Partial<Policy>){
    setDraft(rows=>rows?.map((row,i)=>i===index?{...row,...change}:row)??null)
  }
  function move(index:number,next:number){
    if(!draft)return
    const rows=[...draft]
    const [row]=rows.splice(index,1)
    rows.splice(next,0,row);setDraft(rows)
  }
  async function save(restore=false){
    if(!current||busy)return
    if(restore && !window.confirm('Restore the default policies for newly generated documents?'))return
    setBusy(true);setError('')
    try{
      const value=await put<Policies>('/policies',{revision:current.revision,items:draft,restore})
      setCurrent(value);setDraft(null);notify(restore?'Default policies restored.':'Policies saved.')
    }catch(err){setError(errorText(err))}
    finally{setBusy(false)}
  }
  return <>
    <Intro title="Terms & Conditions" description="Company policies included in newly generated documents.">
      {current && <>
        {!draft && <Button variant="primary" onClick={()=>setDraft(current.items.map(item=>({...item})))}>Edit policies</Button>}
        <Button disabled={busy} onClick={()=>void save(true)}><RotateCcw size={16}/>Restore Default Policies</Button>
      </>}
    </Intro>
    {error && <Callout error>{error} {!current && <Button onClick={()=>setReload(reload+1)}>Retry</Button>}</Callout>}
    {!current&&!error && <Loading/>}
    {current && <Panel title={draft?'Edit company policies':'Current company policies'} className="narrow"><div className="panel-content">
      {logo && <img className="company-logo" src={logo} alt="Go2clients"/>}
      {draft?<form className="stack" onSubmit={event=>{event.preventDefault();void save()}}>
        {draft.map((item,index)=><div className="line-item" key={index}>
          <div className="line-item-head"><strong>Policy {index+1}</strong><div className="row-actions">
            <Button variant="plain" disabled={!index} aria-label={'Move policy '+(index+1)+' up'} onClick={()=>move(index,index-1)}><ArrowUp size={16}/></Button>
            <Button variant="plain" disabled={index===draft.length-1} aria-label={'Move policy '+(index+1)+' down'} onClick={()=>move(index,index+1)}><ArrowDown size={16}/></Button>
            <Button variant="plain" aria-label={'Remove policy '+(index+1)} onClick={()=>setDraft(draft.filter((_,i)=>i!==index))}><Trash2 size={16}/></Button>
          </div></div>
          <Field label="Heading"><input required maxLength={250} value={item.title} onChange={e=>update(index,{title:e.target.value})}/></Field>
          <Field label="Policy text"><textarea required maxLength={20000} rows={3} value={item.text} onChange={e=>update(index,{text:e.target.value})}/></Field>
          <label className="checkbox"><input type="checkbox" checked={item.enabled} onChange={e=>update(index,{enabled:e.target.checked})}/> Include in PDFs</label>
        </div>)}
        <div className="row-actions">
          <Button disabled={draft.length>=60} onClick={()=>setDraft([...draft,{title:'',text:'',enabled:true}])}><Plus size={16}/>Add policy</Button>
          <Button disabled={busy} onClick={()=>{if(window.confirm('Discard policy edits?'))setDraft(null)}}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy||!draft.some(item=>item.enabled)}><Save size={16}/>Save policies</Button>
        </div>
      </form>:<ol className="policy-list">{current.items.map((item,index)=><li key={index}>
        <h3>{item.title} {!item.enabled&&<small> (Disabled)</small>}</h3><p>{item.text}</p>
      </li>)}</ol>}
    </div></Panel>}
  </>
}

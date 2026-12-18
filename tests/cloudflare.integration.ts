import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { credentials, signedCookie } from './auth-fixture.ts'
import { localRuntime } from './local-runtime.ts'
import { formFixture, testBranding } from './fixtures.ts'
import { brandingKey, defaultCompany } from '../worker/config.ts'
import { invoiceNumber, invoiceYear } from '../shared/invoice-number.ts'
import { documentSchema } from '../shared/forms.ts'

test('local workerd issues and retrieves PDFs with SQLite Durable Objects and private R2',async t=>{
  const runtime=await localRuntime()
  t.after(()=>runtime.dispose())
  const origin='https://billing.invalid'
  const cookie=await signedCookie((path,options)=>runtime.dispatchFetch(origin+path,options),origin)
  const fetchApi=(path:string,options:RequestInit={},state='authenticated')=>runtime.dispatchFetch(origin+path,{
    ...options,headers:{...(options.body?{'Content-Type':'application/json',Origin:origin}:{}),
      ...(state==='anonymous'?{}:{Cookie:cookie}),...options.headers}
  })
  const send=(path:string,method:string,body:unknown)=>fetchApi(path,{method,body:JSON.stringify(body)})
  const date='2026-04-01'
  const numberFor=(serial:number,day=date)=>invoiceNumber(invoiceYear(day),serial)
  const newAttempt=()=>Date.now()+'-'+randomUUID()
  const issue=(form=formFixture(date),attempt=newAttempt(),number=numberFor(15,form.document_date))=>
    send('/api/invoices/generate','POST',{form,attempt,invoiceNumber:number})
  const estimateNumber='G2C/EST/2627/001'
  const estimatePreview=(form=formFixture(date))=>send('/api/estimates/preview','POST',{form,documentNumber:estimateNumber})
  const estimateSuggestion=async(day=date)=>
    (await (await fetchApi('/api/estimates/next-number?date='+day)).json<{number:string|null}>()).number
  const finalizeEstimate=(form=formFixture(date),attempt=newAttempt(),documentNumber=estimateNumber)=>
    send('/api/estimates/generate','POST',{form,attempt,documentNumber})
  const suggested=async(day=date)=>(await (await fetchApi('/api/invoices/next-number?date='+day)).json<{number:string|null}>()).number
  assert.equal(await suggested(),numberFor(15))
  assert.equal(await suggested(),numberFor(15))
  const archive=await runtime.getR2Bucket('ARCHIVE')
  const config=await runtime.getR2Bucket('CONFIG')
  assert.equal((await fetchApi('/api/dashboard',{},'anonymous')).status,401)
  assert.equal((await fetchApi('/invoices',{redirect:'manual'},'anonymous')).status,302)
  assert.equal((await fetchApi('/api/branding/signature',{},'anonymous')).status,401)
  assert.equal((await issue()).status,422)
  const settings=await send('/api/company-settings','PUT',{company:defaultCompany,...testBranding,revision:null})
  assert.equal(settings.status,200,await settings.clone().text())
  assert.equal((await fetchApi('/api/branding/signature')).headers.get('Cache-Control'),'private, no-store')
  assert.equal((await fetchApi('/api/branding/logo',{},'staff')).status,200)
  await config.put(brandingKey,JSON.stringify({company:defaultCompany,logo:testBranding.logo,signature:null}))
  for(const response of [await issue(),await send('/api/invoices/preview','POST',{form:formFixture(date),invoiceNumber:numberFor(15)}),await estimatePreview()]){
    assert.equal(response.status,422)
    assert.match(await response.text(),/official founder signature/)
  }
  assert.equal((await archive.list()).objects.length,0)
  await config.put(brandingKey,JSON.stringify({company:defaultCompany,...testBranding}))
  const wrongRevision=await send('/api/company-settings','PUT',{company:defaultCompany,revision:null})
  assert.equal(wrongRevision.status,409)
  const review=await send('/api/invoices/generate','POST',{form:{...formFixture(),supply_state:'review'},attempt:newAttempt(),invoiceNumber:numberFor(15)})
  assert.equal(review.status,422)
  assert.match(await review.text(),/separate tax review/)
  const packageForm={...formFixture(date),lines:[{...formFixture(date).lines[0],name:'G2C_Constructions Standard_Plan'}]}
  const allowed=await estimatePreview(packageForm)
  assert.equal(allowed.status,200)
  assert.equal(await suggested(),numberFor(15))
  const estimateWithGstin=await estimatePreview({...formFixture(date),supply_state:'29',recipient:{...formFixture(date).recipient,gstin:' 29aaaaa0000a1zy '}})
  assert.equal(estimateWithGstin.status,200)
  const invalid=await estimatePreview({...formFixture(date),recipient:{...formFixture(date).recipient,gstin:'invalid'}})
  assert.equal(invalid.status,422)
  const pp=await send('/api/invoices/preview','POST',{form:{...formFixture(date),product_name:'Retired field',product_description:'Retired text'},invoiceNumber:numberFor(20)})
  assert.equal(pp.status,200,await pp.clone().text().then(value=>value.slice(0,160)))
  assert.equal(pp.headers.get('Content-Type'),'application/pdf')
  assert.equal(await estimateSuggestion(),estimateNumber)
  const oldFields={...formFixture(date),valid_until:'2020-01-01'}
  const draft=await estimatePreview(oldFields)
  assert.equal(draft.status,200)
  assert.match(draft.headers.get('Content-Disposition')!,/Go2clients_Estimate_G2C-EST-2627-001_Draft/)
  assert.equal(await estimateSuggestion(),estimateNumber)
  for(const invalidNumber of ['','EST-2627-AABBCCDDEEFF','G2C/INV/2627/015','G2C/EST/2728/001','G2C/EST/2627/1000']){
    assert.equal((await finalizeEstimate(formFixture(date),newAttempt(),invalidNumber)).status,422)
  }
  const estimateAttempts=[newAttempt(),newAttempt()]
  const estimateReplies=await Promise.all(estimateAttempts.map(attempt=>finalizeEstimate(packageForm,attempt)))
  assert.deepEqual(estimateReplies.map(reply=>reply.status).sort(),[200,409])
  const finalizedIndex=estimateReplies.findIndex(reply=>reply.ok)
  const estimate=estimateReplies[finalizedIndex]
  assert.match(estimate.headers.get('Content-Disposition')!,/Go2clients_Estimate_G2C-EST-2627-001\.pdf/)
  const estimateBytes=Buffer.from(await estimate.arrayBuffer())
  const estimateConflict=await estimateReplies[1-finalizedIndex].json<{error:string;nextNumber:string}>()
  const retry=await finalizeEstimate(packageForm,estimateAttempts[finalizedIndex])
  assert.equal(retry.status,200,await retry.clone().text().then(value=>value.slice(0,160)))
  assert.deepEqual(Buffer.from(await retry.arrayBuffer()),estimateBytes)
  assert.match(estimateConflict.error,/estimate number has already been used/)
  assert.equal(estimateConflict.nextNumber,'G2C/EST/2627/002')
  assert.equal((await finalizeEstimate(formFixture(date),newAttempt(),estimateConflict.nextNumber)).status,200)
  const higher=await finalizeEstimate(formFixture(date),newAttempt(),'g2c-est-2627-010')
  assert.equal(higher.status,200)
  assert.equal(await estimateSuggestion(),'G2C/EST/2627/011')
  assert.equal(await estimateSuggestion('2027-04-01'),'G2C/EST/2728/001')
  assert.equal((await archive.list()).objects.length,0)
  assert.equal(await suggested(),numberFor(15))
  for(const invalid of ['',numberFor(15)+'0','G2C/INV/2627/!15','G2C/INV/2728/015']){
    const rejected=await issue(formFixture(date),newAttempt(),invalid)
    assert.equal(rejected.status,422)
  }
  const request=newAttempt()
  const form=formFixture(date)
  const competing={...form,recipient:{...form.recipient,name:'Second'}}
  const contenders=[{form,attempt:request},{form:competing,attempt:newAttempt()}]
  const concurrent=await Promise.all(contenders.map(entry=>issue(entry.form,entry.attempt)))
  assert.deepEqual(concurrent.map(reply=>reply.status).sort(),[200,409])
  const conflict=await concurrent.find(reply=>reply.status===409)!.json<{nextNumber:string;error:string}>()
  assert.match(conflict.error,/already exists or is being issued/)
  assert.equal(conflict.nextNumber,numberFor(16))
  const winner=contenders[concurrent.findIndex(reply=>reply.ok)]
  const replies=[concurrent.find(reply=>reply.ok)!,await issue(winner.form,winner.attempt)]
  replies.push(await issue(competing,newAttempt(),' '+numberFor(25).replaceAll('/','-').toLowerCase()+' '))
  assert.equal(await suggested(),numberFor(26))
  for(const result of replies)assert.equal(result.status,200,await result.clone().text().then(value=>value.slice(0,160)))
  const bytes=Buffer.from(await replies[0].arrayBuffer())
  assert.deepEqual(bytes,Buffer.from(await replies[1].arrayBuffer()))
  const numbers=[replies[0],replies[2]].map(result=>/G2C-INV-\d{4}-\d{3}/.exec(result.headers.get('Content-Disposition')!)![0])
  assert.equal(await estimateSuggestion(),'G2C/EST/2627/011')
  assert.deepEqual([...numbers].sort(),['G2C-INV-2627-015','G2C-INV-2627-025'])
  const archived=await fetchApi('/api/invoices/'+numbers[0]+'/download')
  assert.deepEqual(Buffer.from(await archived.arrayBuffer()),bytes)
  assert.equal(archived.headers.get('Cache-Control'),'private, no-store')
  assert.equal((await fetchApi('/api/invoices/'+numbers[0]+'/download',{},'anonymous')).status,401)
  assert.equal((await fetchApi('/api/invoices/config%2Fcompany-settings.json/download')).status,404)
  assert.equal((await issue({...winner.form,notes:'Changed notes'},winner.attempt)).status,409)
  assert.equal((await archive.head('invoices/2026-2027/G2C-INV-2627-025.pdf'))?.customMetadata?.number,numberFor(25))

  for(const mode of ['Fail-before','Fail-after']){
    const retry=Date.now()+'-'+randomUUID()
    const form={...formFixture(date),recipient:{...formFixture(date).recipient,name:mode}}
    const serial=mode==='Fail-before'?26:27
    const number=numberFor(serial)
    assert.equal((await issue(form,retry,number)).status,503)
    const recovered=await issue(form,retry,number)
    assert.equal(recovered.status,200,await recovered.clone().text().then(value=>value.slice(0,160)))
    assert.match(recovered.headers.get('Content-Disposition')!,new RegExp(String(serial).padStart(3,'0')+'\\.pdf'))
  }
  const applied=(await fetchApi('/api/policies')).json() as Promise<{items:{title:string;text:string;enabled:boolean}[];revision:string|null}>
  const policy=await applied
  assert.match(policy.items.find(row=>row.title==='Maintenance & Support')!.text,/plan selected/)
  const changed=await send('/api/policies','PUT',{items:[{title:'Changed',text:'Updated policies apply to new documents.',enabled:true}],revision:policy.revision})
  assert.equal(changed.status,200)
  const edited=await changed.json<{revision:string}>()
  assert.equal((await send('/api/policies','PUT',{restore:true,revision:edited.revision})).status,200)
  assert.deepEqual(Buffer.from(await (await fetchApi('/api/invoices/'+numbers[0]+'/preview')).arrayBuffer()),bytes)

  const otherYear=await issue(formFixture('2023-03-31'),newAttempt(),numberFor(1,'2023-03-31'))
  assert.equal(otherYear.status,200)
  assert.match(otherYear.headers.get('Content-Disposition')!,/2223-001/)
  const exhausted=await issue(formFixture('2023-04-01'))
  assert.equal(exhausted.status,409)
  assert.match(await exhausted.text(),/999/)
  await archive.put('invoices/2020-2021/G2C-INV-2021-001.pdf',bytes,{customMetadata:{number:'G2C/INV/2021/001',customer:'Historic',date:'2020-05-01'}})
  const collision=await issue(formFixture('2020-05-01'),newAttempt(),numberFor(1,'2020-05-01'))
  assert.equal(collision.status,409)
  assert.equal(await suggested('2020-05-01'),numberFor(2,'2020-05-01'))
  assert.deepEqual(Buffer.from(await (await archive.get('invoices/2020-2021/G2C-INV-2021-001.pdf'))!.arrayBuffer()),bytes)

  // Add metadata-only fixtures to force cross-page search and filtering.
  for(let index=10;index<24;index++){
    const code='G2C-INV-2425-'+String(index).padStart(3,'0')
    await archive.put('invoices/2024-2025/'+code+'.pdf',bytes.slice(0,12),{
      customMetadata:{number:code.replaceAll('-','/'),customer:index===23?'Cross page match':'Page Fixture',date:'2025-03-01'}
    })
  }
  const list=await (await fetchApi('/api/invoices?search=cross+page&year=2024&from=2025-03-01&to=2025-03-01')).json<{total:number}>()
  assert.equal(list.total,1)
  const paged=await (await fetchApi('/api/invoices?year=2024&page=2')).json<{total:number;items:unknown[]}>()
  assert.deepEqual([paged.total,paged.items.length],[14,2])
  const dashboard=await (await fetchApi('/api/dashboard')).json<{total:number;recent:unknown[]}>()
  assert.equal(dashboard.total,20)
  assert.equal(dashboard.recent.length,5)
  const retrieved=await archive.list({include:['customMetadata']})
  assert.ok(retrieved.objects.every(object=>Object.keys(object.customMetadata??{}).sort().join(',')==='customer,date,number'))
  assert.deepEqual((await config.list()).objects.map(row=>row.key).sort(),['config/company-settings.json','config/terms-and-conditions.json'])

  const invoiceCase=formFixture(date)
  for(const rate of ['49999.99','50000','50000.01']){
    for(const gstin of ['', '29AAAAA0000A1ZY']){
      const form={...invoiceCase,recipient:{...invoiceCase.recipient,gstin},lines:[{
        ...invoiceCase.lines[0],rate,name:gstin?'Bespoke Support / Phase + 2':'G2C_Constructions Standard_Plan'
      }]}
      const number=await suggested()
      assert.ok(number)
      const issued=await issue(form,newAttempt(),number)
      assert.equal(issued.status,200,await issued.clone().text().then(value=>value.slice(0,160)))
      assert.match(issued.headers.get('Content-Disposition')!,/attachment/)
      const pdf=Buffer.from(await issued.arrayBuffer())
      assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
      const downloaded=await fetchApi('/api/invoices/'+number.replaceAll('/','-')+'/download')
      assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),pdf)
      assert.equal(await suggested(),numberFor(Number(number.slice(-3))+1))
    }
  }

  const legacyNumber=await suggested()
  assert.ok(legacyNumber)
  const parsed=documentSchema.parse(invoiceCase)
  const legacyForm={...parsed,lines:parsed.lines.map(({name,description,...amounts})=>({name,description,sac:'998314',...amounts}))}
  const legacyAttempt=newAttempt()
  const sha256=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex')
  const ns=await runtime.getDurableObjectNamespace('ISSUANCE')
  const actor=ns.get(ns.idFromName('go2clients-invoices')) as unknown as {
    seedLegacyAttempt(id:string,number:string,fingerprint:string,digest:string):Promise<void>
  }
  const legacyKey='invoices/2026-2027/'+legacyNumber.replaceAll('/','-')+'.pdf'
  await archive.put(legacyKey,bytes)
  await actor.seedLegacyAttempt(legacyAttempt,legacyNumber,sha256(JSON.stringify([credentials.email,legacyForm])),sha256(bytes))
  const recovered=await send('/api/invoices/generate','POST',{form:legacyForm,attempt:legacyAttempt})
  assert.equal(recovered.status,200,await recovered.clone().text().then(value=>value.slice(0,160)))
  assert.deepEqual(Buffer.from(await recovered.arrayBuffer()),bytes)
  assert.deepEqual(Buffer.from(await (await archive.get(legacyKey))!.arrayBuffer()),bytes)
})

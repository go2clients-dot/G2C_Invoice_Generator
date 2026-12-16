import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createCanvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas'
import { unstable_dev } from 'wrangler'
import { testBranding, formFixture } from './fixtures.ts'
import { authVars, signedCookie } from './auth-fixture.ts'
import { defaultCompany } from '../worker/config.ts'

test('Wrangler local restart retains archive bytes, branding, numbering and issuance retry state',async()=>{
  await mkdir('tmp',{recursive:true})
  await mkdir('tmp/pdfs',{recursive:true})
  Object.assign(globalThis,{DOMMatrix,ImageData,Path2D})
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
  const state=await mkdtemp(resolve('tmp','restart-state-'))
  const run=(enableLocal=true,vars=authVars)=>unstable_dev('worker/local.ts',{
    config:'wrangler.local.jsonc',local:true,ip:'127.0.0.1',port:0,persistTo:state,
    vars:enableLocal?{...vars,LOCAL_BILLING_MODE:'wrangler-loopback'}:{},
    logLevel:'error',experimental:{forceLocal:true,disableExperimentalWarning:true,
      disableDevRegistry:true,showInteractiveDevSession:false}
  })
  let server=await run()
  const origin=()=>'http://127.0.0.1:'+server.port
  let cookie=''
  const request=(path:string,method='GET',body?:unknown)=>fetch('http://127.0.0.1:'+server.port+path,{
    method,redirect:'error',headers:{Cookie:cookie,...(body?{'Content-Type':'application/json',Origin:origin()}:{})},body:body?JSON.stringify(body):undefined
  })
  const payload={form:formFixture('2026-04-01'),attempt:Date.now()+'-'+randomUUID(),invoiceNumber:'G2C/INV/2627/015'}
  const suggestion=async()=>(await (await request('/api/invoices/next-number?date='+payload.form.document_date)).json()).number
  const generate='/api/invoices/generate'
  const estimateSuggestion=async()=>(await (await request('/api/estimates/next-number?date='+payload.form.document_date)).json()).number
  const estimatePayload={form:payload.form,attempt:Date.now()+'-'+randomUUID(),documentNumber:'G2C/EST/2627/001'}
  try{
    assert.equal((await request('/api/session')).status,401)
    cookie=await signedCookie(async(path,options)=>{
      const result=await fetch(origin()+path,options)
      assert.match(result.headers.get('Set-Cookie')!,/^billing_session=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200$/)
      return result
    },origin())
    assert.equal((await request('/api/session')).status,200)
    const missing=await request('/api/local/samples/invoice/standard')
    assert.equal(missing.status,422)
    const updated=await request('/api/company-settings','PUT',{company:defaultCompany,...testBranding,revision:null})
    assert.equal(updated.status,200)
    assert.equal(await suggestion(),'G2C/INV/2627/015')
    assert.equal(await estimateSuggestion(),'G2C/EST/2627/001')
    for(const kind of ['invoice','estimate']){
      for(const variant of (kind==='invoice'?['standard','long','andhra-pradesh']:['standard','long'])){
        const sample=await request('/api/local/samples/'+kind+'/'+variant)
        assert.equal(sample.status,200,await sample.clone().text().then(text=>text.slice(0,140)))
        const file=Buffer.from(await sample.arrayBuffer())
        assert.equal(file.subarray(0,5).toString(),'%PDF-')
        assert.match(sample.headers.get('Content-Disposition')??'',/Go2clients_Sample_/)
        const pdf=await getDocument({data:new Uint8Array(file),isEvalSupported:false}).promise
        const pages=await Promise.all(Array.from({length:pdf.numPages},(_,index)=>pdf.getPage(index+1)))
        const texts=await Promise.all(pages.map(async page=>(await page.getTextContent()).items.map(item=>'str'in item?item.str:'').join(' ')))
        const termsIndex=texts.findIndex(text=>text.includes('Terms & Conditions'))
        assert.ok(variant==='long'?termsIndex>1:termsIndex===1,kind+' '+variant+' terms start on page '+(termsIndex+1))
        assert.ok(texts.slice(0,termsIndex).every(text=>text.includes('TEST DOCUMENT')))
        const billed=texts.slice(0,termsIndex).join(' ')
        assert.match(texts[0],/Fictional Review Customer/)
        if(kind==='estimate'){
          const reference=/G2C\/EST\/\d{4}\/90[12]/.exec(billed)?.[0]
          assert.ok(reference && texts[termsIndex].includes(reference))
        }
        assert.doesNotMatch(billed,/PRODUCT INFORMATION/)
        assert.doesNotMatch(billed,/\bSAC\b|Estimated Remaining Payment/i)
        assert.equal(billed.match(/\+91 90000 00000/g)?.length,1)
        assert.doesNotMatch(billed,/\+91\s+\+91/)
        assert.doesNotMatch(billed,/Delivery address|Shipping address|GST treatment|HSN|Due date|Billing Unit|GST-inclusive/i)
        assert.doesNotMatch(billed,/Valid until|invoice date|estimate date/i)
        assert.doesNotMatch(billed,/Place of supply|reverse charge/i)
        assert.doesNotMatch(billed,/Required advance|Actual amount received|Reverse charge No/i)
        if(variant==='standard'){
          assert.match(billed,/CGST \(9%\)/)
          assert.doesNotMatch(billed,/29AAAAA0000A1ZY|IGST/)
        }else if(variant==='andhra-pradesh'){
          assert.match(billed,/IGST \(18%\)/)
          assert.doesNotMatch(billed,/CGST|SGST/)
        }else{
          assert.match(billed,/GSTIN\s+29AAAAA0000A1ZY/)
          assert.match(billed,/IGST \(18%\)/)
          assert.match(billed,/Discount/)
          assert.match(billed,/₹\s*3,00,000(?![.\d])/)
          assert.match(billed,/₹\s*12,500\.50/)
          assert.doesNotMatch(billed,/CGST|SGST/)
          if(kind==='invoice')assert.match(billed,/Advance Amount Received\s+₹\s*11,800\.00/)
        }
        if(kind==='estimate'){
          assert.match(billed,/Grand Total\s+₹\s*[\d,.]+\s+Amount in Words:/)
          assert.doesNotMatch(billed,/Advance Amount Received|Balance Payable/)
        }
        const signedPages=texts.filter(text=>text.includes('Founder, Go2clients'))
        assert.equal(signedPages.length,1)
        assert.match(signedPages[0],/For Go2clients/)
        assert.match(billed,/Amount in Words:/)
        assert.doesNotMatch(signedPages[0],/Authorised Signatory/)
        assert.match(texts.slice(termsIndex).join(' ').replace(/\s+/g,' '),/initial support duration will depend on the plan selected/)
        const review=pages[termsIndex-1]
        const viewport=review.getViewport({scale:1.2})
        const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
        await review.render({canvas:canvas as unknown as HTMLCanvasElement,viewport}).promise
        await writeFile('tmp/pdfs/local-'+kind+'-'+variant+'-test.png',canvas.toBuffer('image/png'))
        if(variant==='long'){
          const first=pages[0]
          const view=first.getViewport({scale:1.2})
          const firstCanvas=createCanvas(Math.ceil(view.width),Math.ceil(view.height))
          await first.render({canvas:firstCanvas as unknown as HTMLCanvasElement,viewport:view}).promise
          await writeFile('tmp/pdfs/local-'+kind+'-large-prices-test.png',firstCanvas.toBuffer('image/png'))
        }
        const termsPage=pages[termsIndex]
        const termsView=termsPage.getViewport({scale:1.2})
        const termsCanvas=createCanvas(Math.ceil(termsView.width),Math.ceil(termsView.height))
        await termsPage.render({canvas:termsCanvas as unknown as HTMLCanvasElement,viewport:termsView}).promise
        await writeFile('tmp/pdfs/local-'+kind+'-'+variant+'-terms-test.png',termsCanvas.toBuffer('image/png'))
        await pdf.destroy()
      }
    }
    assert.equal((await (await request('/api/dashboard')).json()).total,0)
    assert.equal(await suggestion(),'G2C/INV/2627/015')
    assert.equal(await estimateSuggestion(),'G2C/EST/2627/001')
    const estimate=await request('/api/estimates/generate','POST',estimatePayload)
    assert.equal(estimate.status,200,await estimate.clone().text().then(text=>text.slice(0,140)))
    const finalizedEstimate=Buffer.from(await estimate.arrayBuffer())
    assert.equal(await estimateSuggestion(),'G2C/EST/2627/002')
    assert.equal(await suggestion(),'G2C/INV/2627/015')
    const issued=await request(generate,'POST',payload)
    assert.equal(issued.status,200)
    const id=/G2C-INV-\d{4}-015/.exec(issued.headers.get('Content-Disposition')??'')?.[0]
    assert.ok(id)
    const original=Buffer.from(await issued.arrayBuffer())
    await server.stop()
    server=await run()
    assert.equal(await estimateSuggestion(),'G2C/EST/2627/002')
    const retryEstimate=await request('/api/estimates/generate','POST',estimatePayload)
    assert.equal(retryEstimate.status,200,await retryEstimate.clone().text().then(text=>text.slice(0,140)))
    assert.deepEqual(Buffer.from(await retryEstimate.arrayBuffer()),finalizedEstimate)
    const persisted=await request('/api/invoices/'+id+'/download')
    assert.equal(persisted.status,200)
    assert.deepEqual(Buffer.from(await persisted.arrayBuffer()),original)
    const retried=await request(generate,'POST',payload)
    assert.deepEqual(Buffer.from(await retried.arrayBuffer()),original)
    assert.equal((await (await request('/api/dashboard')).json()).total,1)
    const search=await (await request('/api/invoices?search=Test%20Customer')).json()
    assert.equal(search.items[0].id,id)
    assert.equal(await suggestion(),'G2C/INV/2627/016')
    const next=await request(generate,'POST',{...payload,attempt:Date.now()+'-'+randomUUID(),invoiceNumber:'G2C/INV/2627/016'})
    assert.equal(next.status,200)
    assert.match(next.headers.get('Content-Disposition')??'',/-016\.pdf/)
    await server.stop()
    server=await run(true,{...authVars,SESSION_SECRET:'ed'.repeat(32)})
    assert.equal((await request('/api/session')).status,401)
    assert.equal((await (await request('/api/auth/session')).json()).authenticated,false)
    cookie=await signedCookie((path,options)=>fetch(origin()+path,options),origin())
    assert.equal((await request('/api/session')).status,200)
    assert.equal(await suggestion(),'G2C/INV/2627/017')
    assert.equal(await estimateSuggestion(),'G2C/EST/2627/002')
    await server.stop()
    server=await run(false)
    assert.equal((await request('/api/session')).status,403)
  }finally{
    await server.stop()
  }
})

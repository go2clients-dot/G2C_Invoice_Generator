import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { createCanvas, Canvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas'
import { renderDocument } from '../shared/pdf.ts'
import { calculate, filename, states } from '../shared/domain.ts'
import { fixture, lineFixture } from './fixtures.ts'

Object.assign(globalThis,{DOMMatrix,ImageData,Path2D})
const {getDocument,OPS}=await import('pdfjs-dist/legacy/build/pdf.mjs')
const target=new URL('../tmp/pdfs/',import.meta.url)
const asText=async (page:Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>['promise']>['getPage']>>) =>
  (await page.getTextContent()).items.map(item=>'str'in item?item.str:'').join(' ')
const renderPage=async (page:Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>['promise']>['getPage']>>,name:string)=>{
  const viewport=page.getViewport({scale:1.35})
  const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
  await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport}).promise
  await writeFile(new URL(name+'.png',target),(canvas as Canvas).toBuffer('image/png'))
}
import policies from '../shared/default-policies.json'
const image=(color:string)=>{
  const canvas=createCanvas(140,55)
  const context=canvas.getContext('2d')
  context.fillStyle=color;context.fillRect(5,5,120,40)
  return new Uint8Array(canvas.toBuffer('image/png'))
}
const assets={logo:image('#ffff54'),signature:image('#163ad0')}

test('real A4 PDF has selectable rupees, dedicated terms, and signed and draft modes',async()=>{
  await mkdir(target,{recursive:true})
  for(const kind of ['invoice','estimate'] as const){
    const data=fixture(kind)
    data.terms=policies
    const bytes=await renderDocument(data,assets)
    const pdf=await getDocument({data:bytes.slice(),isEvalSupported:false}).promise
    assert.equal(pdf.numPages,2,kind+' with standard policies')
    const opening=await pdf.getPage(1)
    const terms=await pdf.getPage(2)
    assert.ok(Math.abs(opening.getViewport({scale:1}).width-595.28)<.01)
    const first=await asText(opening)
    assert.match(first,kind==='invoice'?/TAX INVOICE/:/ESTIMATE/)
    assert.match(first,kind==='invoice'?/G2C\/INV\/2627\/001/:/G2C\/EST\/2627\/001/)
    assert.match(await asText(terms),kind==='invoice'?/G2C\/INV\/2627\/001/:/G2C\/EST\/2627\/001/)
    assert.match(first,/33EMWPK2841B2Z1/)
    assert.match(first,/\+91 93637 11811/)
    assert.match(first,/Tamil Nadu/)
    assert.match(first,/\+91 99999 99999/)
    assert.doesNotMatch(first,/PRODUCT INFORMATION/)
    assert.match(first,/Website Design and\s+Development/)
    assert.doesNotMatch(first,/\b(?:SAC|HSN)\b|998314/)
    assert.doesNotMatch(first,/Customer GSTIN|Delivery address|Shipping address|GST treatment|HSN/i)
    assert.match(first,/₹\s*23,600\.00/)
    assert.match(first,/Founder, Go2clients/)
    assert.doesNotMatch(first,/Authorised Signatory/)
    assert.equal(first.match(/Founder, Go2clients/g)?.length,1)
    assert.doesNotMatch(first,/Terms & Conditions/)
    const heading=(await terms.getTextContent()).items.filter(item=>'str'in item && item.str==='Terms & Conditions')
    assert.equal(heading.length,1)
    const title=heading[0]
    assert.ok('transform'in title && title.transform[4]===40 && title.transform[0]===11)
    const allTerms=(await Promise.all(Array.from({length:pdf.numPages-1},(_,index)=>pdf.getPage(index+2).then(asText)))).join(' ')
    const clauses=allTerms.replace(/\s+/g,' ')
    policies.forEach((policy,index)=>{
      assert.ok(clauses.includes(String(index+1).padStart(2,'0')+'. '+policy.text),policy.title)
      assert.ok(!clauses.includes(policy.title),policy.title)
    })
    assert.match(first,/Amount in Words:\s*Rupees Twenty-Three Thousand Six Hundred Only\./)
    assert.equal(first.match(/Amount in Words:/g)?.length,1)
    const customer=first.slice(first.indexOf('BILL TO'),first.indexOf('Service Description'))
    assert.doesNotMatch(customer,/GSTIN|Place of supply|Reverse charge/i)
    assert.doesNotMatch(first,/Place of supply/i)
    assert.match(first,/15\/12\/2026/)
    assert.doesNotMatch(first,/Invoice date|Estimate date|Valid until/i)
    assert.doesNotMatch(first,/Required advance|Actual amount received|Reverse charge\s+No/i)
    const footer=(await opening.getTextContent()).items.find(item=>'str'in item && item.str==='Tax payable under reverse charge: No')
    if(kind==='invoice'){
      assert.match(first,/Advance Amount Received/)
      assert.ok(footer && 'transform'in footer && footer.transform[5]<40)
    }else assert.equal(footer,undefined)
    assert.equal((await opening.getOperatorList()).fnArray.filter(fn=>fn===OPS.paintImageXObject).length,2)
    assert.match(allTerms.replace(/\s+/g,' '),/initial support duration will depend on the plan selected/)
    assert.doesNotMatch(first,/Due date|Billing Unit|GST-inclusive/i)
    if(kind==='estimate'){
      assert.doesNotMatch(first,/Amount received|Estimated Remaining Payment|Balance Payable/i)
      assert.match(first,/Grand Total\s+₹\s*23,600\.00\s+Amount in Words:/)
    }else assert.doesNotMatch(first,/Valid until/i)
    assert.match(filename(kind,data.number),/^Go2clients_(Invoice_G2C-INV|Estimate_G2C-EST)-2627-001\.pdf$/)
    await renderPage(opening,kind+'-billing')
    await renderPage(terms,kind+'-terms')
    await pdf.destroy()
  }
})

test('long billing and policy content paginate without truncation or missing table headers',async()=>{
  const data=fixture()
  data.details.recipient.name=('Long Test Customer Name ').repeat(8)
  data.details.recipient.address=('Long address for the customer billing office and attention line. ').repeat(25)
  data.details.notes=''
  data.details.description=''
  const marker='FINAL SERVICE DESCRIPTION'
  data.lines=[...Array.from({length:40},(_,index)=>({...lineFixture,description:'Line '+(index+1)+'. Detailed product task and client handover information.'})),
    {...lineFixture,description:'Very long uninterrupted description sections and special details. '.repeat(145)+marker}]
  data.totals=calculate(data.lines,data.details,data.company.gstin)
  data.terms=[
    {title:'Internal heading',enabled:true,text:'Custom wording (verbatim): work starts on written acceptance.'},
    {title:'Disabled heading',enabled:false,text:'Disabled sentence must stay out of the PDF.'},
    {title:'Long policy',enabled:true,text:'Policy details are included here for the client. '.repeat(380)+'FINAL POLICY TEXT'},
    {title:'Final heading',enabled:true,text:'This clause follows the long clause.'}
  ]
  const pdf=await getDocument({data:await renderDocument(data,assets)}).promise
  const pages=await Promise.all(Array.from({length:pdf.numPages},(_,index)=>pdf.getPage(index+1)))
  const texts=await Promise.all(pages.map(asText))
  const termsIndex=texts.findIndex(value=>value.includes('Terms & Conditions'))
  assert.ok(termsIndex>2)
  assert.match(texts[termsIndex-1],/For Go2clients.*Founder, Go2clients/)
  assert.equal((await pages[termsIndex-1].getOperatorList()).fnArray.filter(fn=>fn===OPS.paintImageXObject).length,2)
  assert.ok(termsIndex<texts.length-1)
  assert.ok(texts.slice(0,termsIndex).filter(value=>value.includes('Service Description')).length>=3)
  assert.match(texts.slice(0,termsIndex).join(' ').replace(/\s+/g,' '),new RegExp(marker))
  const clauses=texts.slice(termsIndex).join(' ').replace(/\s+/g,' ')
  assert.match(clauses,/01\. Custom wording \(verbatim\): work starts on written acceptance\./)
  assert.match(clauses,/02\. Policy details/)
  assert.match(clauses,/FINAL POLICY TEXT 03\. This clause follows the long clause\./)
  assert.doesNotMatch(clauses,/Internal heading|Disabled sentence|Final heading/)
  assert.ok(texts.every(value=>value.trim().length>40))
  for(const [page,name] of [[pages[1],'continuation'],[pages[termsIndex],'long-terms']] as const)await renderPage(page,name)
  await pdf.destroy()
})
test('signed invoice review omits tax particulars while official interstate PDFs retain them',async()=>{
  const data=fixture()
  data.number='G2C/INV/2627/020'
  for(const supply_state of ['33','37','29','32']){
    data.details.supply_state=supply_state
    data.totals=calculate(data.lines,data.details,data.company.gstin)
    const review=await getDocument({data:await renderDocument(data,assets,'review')}).promise
    const billing=await review.getPage(1)
    const text=await asText(billing)
    assert.match(text,/DRAFT \/ REVIEW ONLY/)
    assert.match(text,/G2C\/INV\/2627\/020/)
    assert.match(text,/For Go2clients.*Founder, Go2clients/)
    assert.equal((await billing.getOperatorList()).fnArray.filter(fn=>fn===OPS.paintImageXObject).length,2)
    assert.doesNotMatch(text,/Place of supply|reverse charge|\bSAC\b/i)
    assert.match(text,supply_state==='33'?/CGST \(9%\).*SGST \(9%\)/:/IGST \(18%\)/)
    assert.match(await asText(await review.getPage(2)),/G2C\/INV\/2627\/020/)
    await review.destroy()
  }
  const official=await getDocument({data:await renderDocument(data,assets)}).promise
  const issued=await asText(await official.getPage(1))
  assert.ok(issued.includes('Place of supply  '+states['32']+' (32)') || /Place of supply\s+Kerala \(32\)/.test(issued))
  assert.match(issued,/Tax payable under reverse charge: No/)
  assert.doesNotMatch(issued,/DRAFT/)
  await official.destroy()
})
test('an estimate ends at the GST-inclusive Grand Total and does not calculate a payment',async()=>{
  const data=fixture('estimate')
  data.details.recipient.phone='(90000) 00000'
  data.lines=[{...lineFixture,name:'G2C_Constructions Standard_Plan',rate:'400000'}]
  data.totals=calculate(data.lines,data.details,data.company.gstin)
  const pdf=await getDocument({data:await renderDocument(data,assets)}).promise
  const billing=await asText(await pdf.getPage(1))
  assert.match(billing,/\+91 90000 00000/)
  assert.match(billing,/Grand Total\s+₹\s*4,72,000\.00\s+Amount in Words:\s*Rupees Four Lakh Seventy-Two Thousand Only\./)
  assert.match(billing,/G2C_Constructions\s+Standard_Plan/)
  assert.doesNotMatch(billing,/2,36,000|estimated remaining payment|balance payable|\b(?:SAC|HSN)\b/i)
  await pdf.destroy()
  const invoice=await getDocument({data:await renderDocument({...data,kind:'invoice'},assets)}).promise
  const issued=await asText(await invoice.getPage(1))
  assert.match(issued,/G2C_Constructions\s+Standard_Plan/)
  assert.doesNotMatch(issued,/\b(?:SAC|HSN)\b|998314/)
  await invoice.destroy()
})

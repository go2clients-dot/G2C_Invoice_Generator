import { PDFDocument, rgb } from 'pdf-lib'
import type { PDFImage, PDFFont, PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { fontData } from './pdf-fonts.ts'
import { amountWords, decimal, displayDate, money, standardGstRate, states, summary, tableMoney } from './domain.ts'
import { normalizePhone } from './phone.ts'
import { officialServiceCode } from './services.ts'
import type { Snapshot } from './domain.ts'

const A4: [number,number] = [595.28,841.89]
const margin = 40
const width = A4[0]-2*margin
const bottom = 779
const signatureSpace = 86
const ink = rgb(.063,.063,.063)
const muted = rgb(.36,.36,.41)
const purple = rgb(.35,.13,.71)
const yellow = rgb(1,1,.33)
const white = rgb(1,1,1)
const pale = rgb(.96,.94,1)
const line = rgb(.90,.90,.93)
const columns = [28,185,43,69,75,35,80.28]
const descriptionWidth = columns[1]-10
const monetaryColumns = new Set([3,4,6])
const labels = ['S.No.','Service Description','Quantity','Rate','Taxable','GST','Amount']
type AssetBytes = { logo?: Uint8Array; signature?: Uint8Array }

export class SignatureImageError extends Error {}

export async function renderDocument(data: Snapshot, assets: AssetBytes, layout: 'official'|'review'|'sample' = 'official') {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const [regular, bold, extended] = await Promise.all(fontData.map(base64 =>
    pdf.embedFont(Uint8Array.from(atob(base64), char => char.charCodeAt(0)), {subset:true})))
  const basicChars = new Set(regular.getCharacterSet())
  const extraChars = new Set(extended.getCharacterSet())
  const logo = assets.logo && await pdf.embedPng(assets.logo)
  const signatureBytes = assets.signature
  if (!signatureBytes) throw new SignatureImageError()
  const signature = await pdf.embedPng(signatureBytes).catch(() => { throw new SignatureImageError() })
  const officialInvoice = data.kind === 'invoice' && layout === 'official'
  const title = data.kind === 'invoice' ? 'TAX INVOICE' : 'ESTIMATE'
  const reference = data.number ?? 'Draft'
  const billingPageSet = new Set<PDFPage>()
  let page: PDFPage
  let y = margin
  pdf.setTitle(title + ' ' + reference)
  pdf.setAuthor(data.company.name)
  pdf.setCreator('Go2clients Billing')
  const documentDate=new Date(data.document_date+'T00:00:00Z')
  pdf.setCreationDate(documentDate)
  pdf.setModificationDate(documentDate)

  function chunks(value: string, font: PDFFont) {
    const runs: { text:string; font:PDFFont }[] = []
    for (const char of value) {
      const point = char.codePointAt(0)!
      const use = basicChars.has(point) ? font : extraChars.has(point) ? extended : font
      const glyph = basicChars.has(point) || extraChars.has(point) ? char : '□'
      const safe = basicChars.has(glyph.codePointAt(0)!) || extraChars.has(glyph.codePointAt(0)!) ? glyph : '?'
      const last = runs.at(-1)
      if (last?.font === use) last.text += safe
      else runs.push({text:safe,font:use})
    }
    return runs
  }
  function measure(value: string, size: number, font: PDFFont) {
    return chunks(value,font).reduce((total,part) => total + part.font.widthOfTextAtSize(part.text,size),0)
  }
  function textAt(value: string, x: number, top: number, size = 10, font = regular, color = ink) {
    for (const part of chunks(value,font)) {
      page.drawText(part.text,{x,y:A4[1]-top-size,size,font:part.font,color})
      x += part.font.widthOfTextAtSize(part.text,size)
    }
  }
  function right(value: string, edge: number, top: number, size = 10, font = regular, color = ink) {
    textAt(value,edge-measure(value,size,font),top,size,font,color)
  }
  function rect(x: number, top: number, w: number, h: number, color = line) {
    page.drawRectangle({x,y:A4[1]-top-h,width:w,height:h,color})
  }
  function drawImage(img: PDFImage, x: number, top: number, maxW: number, maxH: number, scale = 1, centered = false) {
    const fit = Math.min(maxW/img.width,maxH/img.height)
    const original = img.scale(fit)
    const size = img.scale(fit*scale)
    const left = centered ? x-size.width/2 : x
    page.drawImage(img,{x:left,y:A4[1]-top-(original.height+size.height)/2,...size})
  }
  function wrapped(value: string, max: number, size = 10, font = regular, firstWidth = max) {
    const result: string[] = []
    const available = () => result.length ? max : firstWidth
    for (const paragraph of value.replace(/\r/g,'').split('\n')) {
      let current = ''
      for (const token of paragraph.match(/\s*\S+|\s+$/g) ?? []) {
        const word = token.trimStart()
        const candidate = current ? current + token : word
        if (measure(candidate,size,font) <= available()) { current = candidate; continue }
        if (current) result.push(current)
        current = ''
        for (const char of word) {
          if (current && measure(current+char,size,font)>available()) { result.push(current); current = '' }
          current += char
        }
      }
      result.push(current)
    }
    return result
  }
  function newPage(section: 'billing'|'terms', opening = false) {
    page = pdf.addPage(A4)
    if (section === 'billing') billingPageSet.add(page)
    y = margin
    if (logo) drawImage(logo,margin,y,132,35)
    else textAt(data.company.name,margin,y+8,14,bold)
    if (section === 'billing') right(title,A4[0]-margin,y+1,21,bold)
    right(reference,A4[0]-margin,y+(section==='terms'?12:30),10,bold,purple)
    y += 49
    rect(margin,y,width,2,purple)
    rect(margin,y,44,2,yellow)
    y += 16
    if (section === 'billing' && layout !== 'official') {
      const status = layout === 'sample' ? 'TEST DOCUMENT / SAMPLE ONLY — NOT FOR ISSUE' : data.kind==='estimate' ? 'DRAFT ESTIMATE / REVIEW ONLY' : 'DRAFT / REVIEW ONLY — NOT A TAX INVOICE'
      rect(margin,y,width,21,yellow)
      textAt(status,margin+7,y+5,9,bold)
      y += 29
    }
    if (section === 'terms') {
      paragraph('Terms & Conditions','terms',11,bold)
      if (!opening) paragraph('Continued','terms',9,regular,muted)
      y += 13
    }
    if (!opening && section === 'billing') {
      textAt('Billing details continued',margin,y,9,regular,muted)
      y += 18
    }
  }
  function paragraph(value: string, section: 'billing'|'terms', size = 10, font = regular, color = ink, reserveAfter = 0) {
    const leading = size + (section === 'terms' ? 3 : 5)
    const rows = wrapped(value,width,size,font)
    rows.forEach((row,index) => {
      const reserve = index === rows.length-1 ? reserveAfter : 0
      if (y+leading+reserve>bottom) newPage(section)
      textAt(row,margin,y,size,font,color)
      y += leading
    })
  }
  function tableHeader() {
    rect(margin,y,width,23,ink)
    let x = margin
    columns.forEach((w,i) => {
      if (monetaryColumns.has(i)) right(labels[i],x+w-5,y+7,8,bold,white)
      else textAt(labels[i],x+5,y+7,8,bold,white)
      x += w
    })
    y += 23
  }
  newPage('billing',true)
  const companyInfo = [
    ...wrapped(data.company.name,270,11,bold), ...wrapped(data.company.address,270,9),
    'Phone  ' + normalizePhone(data.company.phone), 'GSTIN  ' + data.company.gstin
  ]
  const first = y
  companyInfo.forEach((row,i) => {textAt(row,margin,y,i ? 9 : 11,i ? regular : bold); y += 14})
  right(displayDate(data.document_date),A4[0]-margin,first,9,regular,muted)
  y += 12
  rect(margin,y,width,1,line); y += 12
  const recipient = data.details.recipient
  paragraph('BILL TO', 'billing',9,bold,purple)
  paragraph(recipient.name,'billing',12,bold)
  if (recipient.business) paragraph(recipient.business,'billing')
  paragraph(recipient.address,'billing')
  paragraph(normalizePhone(recipient.phone),'billing')
  if (recipient.gstin) paragraph('GSTIN  ' + recipient.gstin,'billing')
  y += 12
  if (y+52>bottom) newPage('billing')
  tableHeader()
  data.lines.forEach((item,index) => {
    const amounts = data.totals.lines[index]
    const nameLines = wrapped(item.name,descriptionWidth,9,bold)
    const classification = officialInvoice ? ['SAC '+officialServiceCode(item.name)] : []
    const parts = [
      [String(index+1)], [...nameLines, ...classification, ...(item.description ? wrapped(item.description,descriptionWidth,9) : []), ...(amounts.discount ? ['Discount '+tableMoney(amounts.discount)] : [])],
      wrapped(item.quantity,columns[2]-10,8),
      [tableMoney(Number(decimal(item.rate)))], [tableMoney(amounts.taxable)],
      [standardGstRate+'%'], [tableMoney(amounts.total)]
    ]
    let shown = 0
    const rows = Math.max(...parts.map(part => part.length))
    const nameRows = nameLines.length
    if (rows <= 14 && y+10+rows*12>bottom) { newPage('billing'); tableHeader() }
    while (shown < rows) {
      if (y+24>bottom) { newPage('billing'); tableHeader() }
      const capacity = Math.floor((bottom-y-10)/12)
      const remaining = rows - shown
      const count = capacity > 1 && remaining === capacity + 1 ? capacity - 1 : Math.min(remaining,capacity)
      const height = 10+count*12
      if (index%2===0) rect(margin,y,width,height,rgb(.975,.975,.985))
      rect(margin,y+height-1,width,.55)
      let x = margin
      parts.forEach((part,cell) => {
        for (let indexInRow=0; indexInRow<count; indexInRow++) {
          const value = cell===0 && indexInRow===0 ? String(index+1) : part[shown+indexInRow] ?? ''
          const top = y+5+indexInRow*12
          if (monetaryColumns.has(cell)) {
            const font = cell===6 ? bold : regular
            const measured = measure(value,8,font)
            const size = measured>columns[cell]-10 ? 8*(columns[cell]-10)/measured : 8
            right(value,x+columns[cell]-5,top,size,font)
          }
          else textAt(value,x+5,top,cell===1 ? 9 : 8,cell===1 && shown+indexInRow<nameRows ? bold : regular)
        }
        x += columns[cell]
      })
      shown += count
      y += height
    }
  })
  const figures = summary(data.totals,data.kind,data.received)
  const summaryHeight = figures.length*17+12
  if (y+summaryHeight>bottom) newPage('billing')
  y += 12
  for (const row of figures) {
    const x = A4[0]-margin-292
    if (row.tone) rect(x,y,292,17,row.tone === 'yellow' ? yellow : pale)
    textAt(row.label,x+7,y+3,9,row.tone ? bold : regular)
    right(money(row.value),A4[0]-margin-7,y+3,9,row.tone ? bold : regular)
    y += 17
  }
  y += 9
  const supply = data.details.supply_state
  if (officialInvoice && supply !== data.company.gstin.slice(0,2)) {
    paragraph('Place of supply  '+states[supply]+' ('+supply+')','billing',8,regular,muted)
    y += 4
  }
  const wordsLabel = 'Amount in Words:'
  const labelWidth = measure(wordsLabel,9,bold)+measure(' ',9,regular)
  const wordsLines = wrapped(amountWords(data.totals.total),width,9,regular,width-labelWidth)
  const signatureReserve = signatureSpace
  const wordsReserve = data.kind === 'invoice' && !data.details.notes ? signatureReserve : 0
  if (y+wordsLines.length*14+wordsReserve>bottom) newPage('billing')
  wordsLines.forEach((row,index) => {
    if (index===0) textAt(wordsLabel,margin,y,9,bold)
    textAt(row,margin+(index===0?labelWidth:0),y,9)
    y += 14
  })
  if (data.kind === 'estimate') paragraph('This document is an estimate and does not constitute a tax invoice.',
    'billing',9,regular,muted,data.details.notes ? 0 : signatureReserve)
  if (data.details.notes) {
    const noteRows = wrapped(data.details.notes,width)
    const notesStartSpace = 8+14+15+(noteRows.length === 1 ? signatureReserve : 0)
    if (y+notesStartSpace>bottom) newPage('billing')
    y += 8
    paragraph('NOTES','billing',9,bold,purple)
    paragraph(data.details.notes,'billing',10,regular,ink,signatureReserve)
  }
  {
    y = Math.max(y+12,bottom-80)
    const center = A4[0]-margin-125/2
    textAt('For Go2clients',center-measure('For Go2clients',10,bold)/2,y,10,bold)
    drawImage(signature,center,y+15,125,42,.85,true)
    textAt('Founder, Go2clients',center-measure('Founder, Go2clients',9,regular)/2,y+62,9,regular,muted)
    if (officialInvoice) right('Tax payable under reverse charge: No',A4[0]-margin,802,8,regular,muted)
  }
  newPage('terms',true)
  const clauseIndent = 28
  const clauseSize = 10
  const clauseLeading = 13
  const emptyTermsSpace = bottom-y-16
  data.terms.filter(policy=>policy.enabled).forEach((policy,index) => {
    const rows = wrapped(policy.text,width-clauseIndent,clauseSize)
    const height = rows.length*clauseLeading
    if ((height<=emptyTermsSpace && y+height>bottom) || y+Math.min(2,rows.length)*clauseLeading>bottom) {
      newPage('terms')
    }
    rows.forEach((row,lineIndex) => {
      if (y+clauseLeading>bottom) newPage('terms')
      if (lineIndex===0) textAt(String(index+1).padStart(2,'0')+'.',margin,y,clauseSize,bold)
      textAt(row,margin+clauseIndent,y,clauseSize)
      y += clauseLeading
    })
    y += 7
  })
  pdf.getPages().forEach((p,index,array) => {
    page = p
    rect(margin,794,width,.7)
    if (billingPageSet.has(p)) textAt('Thank you for your business!',margin,802,8,bold)
    else textAt(reference,margin,802,8,bold)
    textAt(data.company.name+'  |  '+normalizePhone(data.company.phone),margin,816,8,regular,muted)
    right((index+1)+' / '+array.length,A4[0]-margin,816,8,regular,muted)
  })
  return pdf.save()
}

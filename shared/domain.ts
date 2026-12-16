export type Kind = 'invoice' | 'estimate'
export type Policy = { title: string; text: string; enabled: boolean }
export type Company = { name: string; address: string; gstin: string; phone: string }
export type Recipient = { name: string; business: string; address: string; phone: string; gstin?: string }
export type ArchiveEntry = { id: string; number: string; customer: string; date: string }
export type Identity = { email: string }
export type Line = {
  name: string; description: string; quantity: string
  rate: string; discount: string; discount_mode: 'fixed' | 'percent'
}
export type Details = {
  notes: string; supply_state: string
  recipient: Recipient
}
export type LineAmounts = {
  gross: number; discount: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number; total: number
}
export type Totals = LineAmounts & { lines: LineAmounts[] }
export type Snapshot = {
  number: string | null; document_date: string
  details: Details; lines: Line[]; totals: Totals; terms: Policy[]
  company: Company; received?: number
  kind:Kind
}
export const states: Record<string, string> = {
  '01':'Jammu and Kashmir','02':'Himachal Pradesh','03':'Punjab','04':'Chandigarh','05':'Uttarakhand',
  '06':'Haryana','07':'Delhi','08':'Rajasthan','09':'Uttar Pradesh','10':'Bihar','11':'Sikkim',
  '12':'Arunachal Pradesh','13':'Nagaland','14':'Manipur','15':'Mizoram','16':'Tripura','17':'Meghalaya',
  '18':'Assam','19':'West Bengal','20':'Jharkhand','21':'Odisha','22':'Chhattisgarh','23':'Madhya Pradesh',
  '24':'Gujarat','25':'Daman and Diu (legacy)','26':'Dadra and Nagar Haveli and Daman and Diu','27':'Maharashtra',
  '28':'Andhra Pradesh (legacy)','29':'Karnataka','30':'Goa','31':'Lakshadweep','32':'Kerala','33':'Tamil Nadu',
  '34':'Puducherry','35':'Andaman and Nicobar Islands','36':'Telangana','37':'Andhra Pradesh','38':'Ladakh',
  '97':'Other territory'
}

export const standardGstRate = 18
export const taxReviewMessage = 'Exports, SEZ supplies, exempt services, reverse charge and other special cases require separate tax review.'
export const isDomesticSupplyState = (state: string) =>
  Object.hasOwn(states,state) && !['25','28','97'].includes(state)

export const blankLine = (): Line => ({
  name:'', description:'', quantity:'1', rate:'', discount:'', discount_mode:'fixed'
})
const isoDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit' })
export const today = () => isoDate.format(new Date())
export const displayDate = (day: string) => day.slice(0, 10).split('-').reverse().join('/')
const inr = new Intl.NumberFormat('en-IN', { style:'currency', currency:'INR', minimumFractionDigits:2 })
export const money = (paise: number) => inr.format(paise / 100)
export const tableMoney = (paise: number) => paise % 100 === 0 ? money(paise).slice(0,-3) : money(paise)
export const labelFor = (kind: Kind) => kind === 'invoice' ? 'Invoice' : 'Estimate'
export function validGstin(value: string) {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  if (!/^(0[1-9]|[12][0-9]|3[0-8]|97)[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) return false
  const total = [...value.slice(0,14)].reduce((sum, char, index) => {
    const product = alphabet.indexOf(char) * (1 + index % 2)
    return sum + Math.floor(product / 36) + product % 36
  }, 0)
  return value[14] === alphabet[(36 - total % 36) % 36]
}
export function decimal(value: string, places = 2, digits = 9): bigint {
  if (!new RegExp('^[0-9]{1,' + digits + '}(\\.[0-9]{1,' + places + '})?$').test(value)) {
    throw new Error('Enter valid nonnegative amounts and decimal quantities.')
  }
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole + fraction.padEnd(places, '0'))
}
const round = (value: bigint, divisor: bigint) => (value + divisor / 2n) / divisor
const emptyAmounts = () => ({ gross:0, discount:0, taxable:0, cgst:0, sgst:0, igst:0, tax:0, total:0 })
export function calculate(lines: Line[], details: Pick<Details,'supply_state'>, gstin: string): Totals {
  const supplierState = gstin.slice(0,2)
  if (!isDomesticSupplyState(details.supply_state)) throw new Error(taxReviewMessage)
  if (supplierState !== '33') throw new Error('This billing workflow uses a Tamil Nadu supplier GSTIN. Check Company Settings or seek separate tax review.')
  const intra = supplierState === details.supply_state
  const rate = BigInt(standardGstRate * 100)
  const all: Totals = { ...emptyAmounts(), lines:[] }
  for (const line of lines) {
    const quantity = decimal(line.quantity,3,7)
    const discountEntry = decimal(line.discount || '0',2,11)
    if (!quantity || (line.discount_mode === 'percent' && discountEntry > 10000n)) {
      throw new Error('Enter a positive quantity and a discount percentage of at most 100%.')
    }
    const gross = round(quantity * decimal(line.rate || '0'), 1000n)
    const discount = line.discount_mode === 'percent' ? round(gross * discountEntry, 10000n) : discountEntry
    if (discount > gross) throw new Error('A line discount cannot exceed the line amount.')
    const taxable = gross - discount
    const tax = round(taxable * rate, 10000n)
    const cgst = intra ? round(tax,2n) : 0n
    const values = { gross:Number(gross), discount:Number(discount), taxable:Number(taxable),
      cgst:Number(cgst), sgst:intra ? Number(tax - cgst) : 0, igst:intra ? 0 : Number(tax), tax:Number(tax), total:Number(taxable + tax) }
    all.lines.push(values)
    for (const key of Object.keys(values) as (keyof LineAmounts)[]) all[key] += values[key]
    if (all.gross > 900000000000000 || all.total > 900000000000000) throw new Error('Document amount exceeds the supported limit.')
  }
  return all
}
const small = ['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen']
const tens = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety']
function words(n: number): string {
  if (n < 20) return small[n]
  if (n < 100) return tens[Math.floor(n/10)] + (n%10 ? '-' + small[n%10] : '')
  const scales = [[10000000,'Crore'],[100000,'Lakh'],[1000,'Thousand'],[100,'Hundred']] as const
  const [scale, name] = scales.find(([size]) => n >= size)!
  return words(Math.floor(n/scale)) + ' ' + name + (n%scale ? ' ' + words(n%scale) : '')
}
export function amountWords(paise: number) {
  return 'Rupees ' + words(Math.floor(paise/100)) + (paise%100 ? ' and ' + words(paise%100) + ' Paise' : '') + ' Only.'
}
export function filename(kind: Kind, reference?: string | null) {
  return 'Go2clients_' + labelFor(kind) + '_' + (reference || 'Draft').replaceAll('/', '-') + '.pdf'
}
export function financialYear(date: string) {
  const year = Number(date.slice(0,4))
  return Number(date.slice(5,7)) < 4 ? year - 1 : year
}
export function yearCode(year: number) {
  return String(year).slice(-2) + String(year+1).slice(-2)
}
export function summary(totals: Totals, kind: Kind, received = 0) {
  return [
    { label:'Subtotal', value:totals.gross },
    ...(totals.discount ? [{ label:'Discount', value:-totals.discount }] : []),
    { label:'Taxable Amount', value:totals.taxable },
    ...(totals.cgst || totals.sgst ? [
      { label:'CGST (' + standardGstRate/2 + '%)', value:totals.cgst },
      { label:'SGST (' + standardGstRate/2 + '%)', value:totals.sgst }
    ] : []),
    ...(totals.igst ? [{ label:'IGST (' + standardGstRate + '%)', value:totals.igst }] : []),
    { label:'Total GST', value:totals.tax },
    { label:'Grand Total', value:totals.total, tone:'yellow' },
    ...(kind === 'invoice' ? [
      { label:'Advance Amount Received', value:received }, { label:'Balance Payable', value:totals.total-received, tone:'purple' }
    ] : [])
  ]
}

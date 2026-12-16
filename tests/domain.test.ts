import assert from 'node:assert/strict'
import { test } from 'node:test'
import { amountWords, blankLine, calculate, financialYear, money, summary, tableMoney, validGstin } from '../shared/domain.ts'
import { parseInvoiceNumber } from '../shared/invoice-number.ts'
import { documentAmounts, documentSchema } from '../shared/forms.ts'
import { formFixture } from './fixtures.ts'

const supplied='33EMWPK2841B2Z1'
const intra={supply_state:'33'} as const
test('GST checksum preserves the supplied identity',()=>{
  assert.equal(validGstin(supplied),true)
  assert.equal(validGstin(supplied.slice(0,-1)+'2'),false)
})
test('calculates 18% split GST and interstate GST',()=>{
  const services=[{...blankLine(),rate:'20000'}]
  const local=calculate(services,intra,supplied)
  assert.deepEqual([local.cgst,local.sgst,local.igst,local.total],[180000,180000,0,2360000])
  const interstate=calculate(services,{...intra,supply_state:'29'},supplied)
  assert.deepEqual([interstate.cgst,interstate.sgst,interstate.igst,interstate.total],[0,0,360000,2360000])
  assert.throws(()=>calculate(services,{supply_state:'review'},supplied),/separate tax review/)
  assert.throws(()=>calculate(services,{supply_state:'97'},supplied),/separate tax review/)
})
test('calculates GST-exclusive fractional quantities and both discount types',()=>{
  const total=calculate([
    {...blankLine(),quantity:'1.125',rate:'1180.00',discount:'10',discount_mode:'percent'},
    {...blankLine(),quantity:'1.5',rate:'10.03',discount:'2.00'},
    {...blankLine(),rate:'0.00'}
  ],intra,supplied)
  assert.deepEqual([total.gross,total.discount,total.taxable,total.cgst,total.sgst,total.total],
    [134255,13475,120780,10871,10870,142521])
  assert.throws(()=>calculate([{...blankLine(),discount:'0.01'}],intra,supplied),/discount/)
  assert.throws(()=>calculate([{...blankLine(),quantity:'0'}],intra,supplied),/quantity/i)
})
test('rounds narrow splits, calculates the financial year, and formats Indian rupees',()=>{
  const totals=calculate([{...blankLine(),rate:'0.03'}],intra,supplied)
  assert.deepEqual([totals.cgst,totals.sgst,totals.total],[1,0,4])
  assert.equal(calculate([blankLine()],intra,supplied).total,0)
  assert.equal(amountWords(2360000),'Rupees Twenty-Three Thousand Six Hundred Only.')
  assert.equal(amountWords(1020304056),'Rupees One Crore Two Lakh Three Thousand Forty and Fifty-Six Paise Only.')
  assert.equal(money(12500000),'₹1,25,000.00')
  assert.equal(financialYear('2027-03-31'),2026)
  assert.equal(financialYear('2027-04-01'),2027)
})
test('PDF table money removes only zero paise',()=>{
  const expected=['₹0','₹1,000','₹25,000','₹1,00,000','₹3,00,000','₹10,00,000','₹1,00,00,000','₹12,500.50','₹999.99']
  const paise=[0,100000,2500000,10000000,30000000,100000000,1000000000,1250050,99999]
  assert.deepEqual(paise.map(tableMoney),expected)
})
test('payment summary uses the entered advance in paise and hides the calculated advance',()=>{
  const form={...formFixture(),lines:[{...formFixture().lines[0],rate:'400000'}],received:'200000'}
  const {totals,received}=documentAmounts(form,'invoice',supplied)
  assert.deepEqual([totals.gross,totals.cgst,totals.sgst,totals.tax,totals.total],
    [40000000,3600000,3600000,7200000,47200000])
  const estimateRows=summary(totals,'estimate')
  assert.deepEqual(estimateRows.at(-1),{label:'Grand Total',value:47200000,tone:'yellow'})
  assert.equal(estimateRows.length,6)
  assert.equal(amountWords(estimateRows.at(-1)!.value),'Rupees Four Lakh Seventy-Two Thousand Only.')
  const rows=summary(totals,'invoice',received)
  assert.deepEqual(rows.slice(-2),[
    {label:'Advance Amount Received',value:20000000},
    {label:'Balance Payable',value:27200000,tone:'purple'}
  ])
  assert.ok([...rows,...summary(totals,'estimate')].every(row=>!/required advance/i.test(row.label)))
  const paise=documentAmounts({...form,received:'200000.53'},'invoice',supplied)
  assert.equal(summary(paise.totals,'invoice',paise.received).at(-1)?.value,27199947)
  assert.equal(documentAmounts({...form,received:'0'},'invoice',supplied).received,0)
  assert.throws(()=>documentAmounts({...form,received:'472000.01'},'invoice',supplied),/Advance Amount Received cannot exceed/)
  assert.match(documentSchema.safeParse({...form,received:'-0.01'}).error!.issues[0].message,/nonnegative Advance Amount Received/)
})
test('invoice numbers normalize permitted separators and validate the document financial year',()=>{
  assert.deepEqual(parseInvoiceNumber(' g2c-inv-2627-025 ','2027-03-31'),
    {number:'G2C/INV/2627/025',year:2026,serial:25})
  assert.throws(()=>parseInvoiceNumber('G2C/INV/2627/025','2027-04-01'),/financial year/)
  assert.throws(()=>parseInvoiceNumber('G2C/INV/2627/0025','2026-12-15'),/16 characters/)
  assert.throws(()=>parseInvoiceNumber('G2C/INV/2627/.25','2026-12-15'),/format/)
  assert.throws(()=>parseInvoiceNumber('G2C/INV/2627/000','2026-12-15'),/format/)
})

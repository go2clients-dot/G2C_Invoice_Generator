import assert from 'node:assert/strict'
import { test } from 'node:test'
import { companySchema, documentAmounts, documentSchema } from '../shared/forms.ts'
import { normalizePhone, validPhone } from '../shared/phone.ts'
import { officialServiceCode } from '../shared/services.ts'
import { defaultCompany } from '../worker/config.ts'
import { formFixture } from './fixtures.ts'

test('customer GSTIN is optional and any supplied GSTIN is normalized and checked',()=>{
  const form=formFixture()
  assert.ok(documentSchema.safeParse({...form,recipient:{...form.recipient,gstin:undefined}}).success)
  assert.ok(documentSchema.safeParse({...form,recipient:{...form.recipient,gstin:'   '}}).success)
  const valid=documentSchema.parse({...form,recipient:{...form.recipient,gstin:' 29aaaaa0000a1zy '}})
  assert.equal(valid.recipient.gstin,'29AAAAA0000A1ZY')
  assert.equal(documentSchema.safeParse({...form,recipient:{...form.recipient,gstin:'29AAAAA0000A1ZX'}}).success,false)
  assert.equal(companySchema.safeParse({...defaultCompany,gstin:''}).success,false)
  assert.equal(companySchema.parse(defaultCompany).gstin,'33EMWPK2841B2Z1')
})

test('domestic forms reject obsolete overrides and route exceptional cases to review',()=>{
  const form=formFixture()
  assert.ok(documentSchema.safeParse(form).success)
  assert.ok(!documentSchema.safeParse({...form,supply_state:'review'}).success)
  assert.ok(!documentSchema.safeParse({...form,treatment:'reverse'}).success)
  assert.ok(!documentSchema.safeParse({...form,delivery_address:'An obsolete address'}).success)
  assert.ok(!documentSchema.safeParse({...form,lines:[{...form.lines[0],gst:'0'}]}).success)
  const large={...form,lines:[{...form.lines[0],rate:'50000'}]}
  assert.throws(()=>documentAmounts(large,'invoice',defaultCompany.gstin,true),/recipient address particulars/)
  assert.equal(documentAmounts(large,'estimate',defaultCompany.gstin,true).totals.total,5900000)
  assert.equal(documentAmounts({...large,recipient:{...form.recipient,gstin:'29AAAAA0000A1ZY'}},'invoice',defaultCompany.gstin,true).totals.total,5900000)
})

test('verified service classifications are required only for official issuance',()=>{
  const form=formFixture()
  assert.equal(officialServiceCode(' web Application Development '),'998314')
  assert.equal(officialServiceCode('IT Technical Support'),'998313')
  assert.equal(officialServiceCode('Web and Cloud Hosting'),'998315')
  assert.ok(!documentSchema.safeParse({...form,lines:[{...form.lines[0],sac:'998319'}]}).success)
  const unclassified={...form,lines:[{...form.lines[0],name:'Software Subscriptions'}]}
  assert.ok(documentSchema.safeParse(unclassified).success)
  assert.equal(documentAmounts(unclassified,'estimate',defaultCompany.gstin,true).totals.total,2360000)
  assert.equal(documentAmounts(unclassified,'invoice',defaultCompany.gstin).totals.total,2360000)
  assert.throws(()=>documentAmounts(unclassified,'invoice',defaultCompany.gstin,true),/Separate tax review.*Software Subscriptions/)
  assert.equal(documentAmounts(form,'invoice',defaultCompany.gstin,true).received,1180000)
})
test('document forms require a valid issue date and exclude retired fields',()=>{
  const invoice=formFixture()
  assert.ok(documentSchema.safeParse(invoice).success)
  assert.ok(!documentSchema.safeParse({...invoice,document_date:'2026-02-30'}).success)
  assert.ok(!documentSchema.safeParse({...invoice,valid_until:'2026-12-31'}).success)
  assert.ok(!documentSchema.safeParse({...invoice,end_date:invoice.document_date}).success)
  assert.ok(!documentSchema.safeParse({...invoice,lines:[{...invoice.lines[0],unit:'Hour'}]}).success)
  assert.ok(!documentSchema.safeParse({...invoice,lines:[{...invoice.lines[0],rate:''}]}).success)
  assert.ok(!documentSchema.safeParse({...invoice,lines:[{...invoice.lines[0],inclusive:true}]}).success)
})
test('Indian mobile normalization is idempotent and preserves other phone formats',()=>{
  for(const input of ['9363711811','93637 11811','+919363711811','+91 93637 11811',
    '919363711811','93637-11811',' (93637) 11811 ']){
    const normalized=normalizePhone(input)
    assert.equal(normalized,'+91 93637 11811')
    assert.equal(normalizePhone(normalized),normalized)
    assert.equal(validPhone(input),true)
    const form=formFixture()
    assert.equal(documentSchema.parse({...form,recipient:{...form.recipient,phone:input}}).recipient.phone,normalized)
  }
  for(const input of ['+1 415 555 2671','+44 (20) 7946 0958','0044 20 7946 0958','044-2345-6789','+91 44 2345 6789']){
    assert.equal(normalizePhone(input),input)
    assert.equal(validPhone(input),true)
  }
  for(const input of ['','+91','+91 +91 93637 11811','+91919363711811','93637','93637-AB811','(93637 11811']){
    assert.equal(normalizePhone(input),input)
    assert.equal(validPhone(input),false)
  }
  assert.equal(companySchema.parse({...defaultCompany,phone:'93637-11811'}).phone,defaultCompany.phone)
})


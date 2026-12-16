// GST Council Scheme of Classification and explanatory notes for 998313–998315.
const serviceCodes:ReadonlyMap<string,string>=new Map([
  ['Website Design','998314'],
  ['Website Design and Development','998314'],
  ['E-commerce Website Development','998314'],
  ['Web Application Development','998314'],
  ['Mobile Application Development','998314'],
  ['Custom Software Development','998314'],
  ['API Development','998314'],
  ['IT Consulting','998313'],
  ['IT Technical Support','998313'],
  ['Web and Cloud Hosting','998315']
])
export const serviceNames=[...serviceCodes.keys()]
const codesByName=new Map([...serviceCodes].map(([name,code])=>[name.toLowerCase(),code]))

export function officialServiceCode(name:string){
  const code=codesByName.get(name.trim().toLowerCase())
  if(!code)throw new Error('Separate tax review is required for “'+name+'” before issuing an official invoice.')
  return code
}


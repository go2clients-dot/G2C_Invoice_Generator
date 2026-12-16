const phoneSyntax=/^\+?(?:[0-9 -]|\([0-9]+(?:[ -][0-9]+)*\))+$/
const separators=/[ ()-]/g
const mobile=/^[6-9]\d{9}$/

export function normalizePhone(input:string){
  const value=input.trim()
  if(!phoneSyntax.test(value))return value
  const compact=value.replace(separators,'')
  const national=/^\+?91[6-9]\d{9}$/.test(compact)?compact.slice(-10):compact
  if(!mobile.test(national))return value
  return '+91 '+national.slice(0,5)+' '+national.slice(5)
}

export function validPhone(input:string){
  const value=input.trim()
  if(value.length>24 || !phoneSyntax.test(value))return false
  const compact=value.replace(separators,'')
  if(compact.startsWith('+91'))return /^\+910?[1-9]\d{9}$/.test(compact)
  if(compact.startsWith('+') || compact.startsWith('00'))return /^(?:\+|00)[1-9]\d{6,14}$/.test(compact)
  return /^(?:\d{7,10}|0\d{10})$/.test(compact) || /^91[6-9]\d{9}$/.test(compact)
}

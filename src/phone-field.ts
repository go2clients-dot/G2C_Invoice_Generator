import type { ClipboardEvent, FocusEvent } from 'react'
import type { UseFormRegisterReturn } from 'react-hook-form'
import { normalizePhone, validPhone } from '../shared/phone.ts'

export function phoneFieldProps(field:UseFormRegisterReturn,update:(value:string)=>void){
  return {
    ...field,type:'tel',autoComplete:'tel',
    onBlur(event:FocusEvent<HTMLInputElement>){
      const value=event.currentTarget.value
      const normalized=normalizePhone(value)
      if(normalized!==value)update(normalized)
      void field.onBlur(event)
    },
    onPaste(event:ClipboardEvent<HTMLInputElement>){
      const input=event.currentTarget
      if(input.value && (input.selectionStart!==0 || input.selectionEnd!==input.value.length))return
      const pasted=event.clipboardData?.getData('text')??''
      const normalized=normalizePhone(pasted)
      if(normalized===pasted || !validPhone(normalized))return
      event.preventDefault()
      update(normalized)
    }
  }
}

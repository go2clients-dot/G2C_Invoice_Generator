import { blankLine, financialYear, today } from '../shared/domain.ts'
import { documentNumber } from '../shared/invoice-number.ts'
import type { Kind } from '../shared/domain.ts'
import type { DocumentForm } from '../shared/forms.ts'
import type { Env } from './config.ts'
import { makePdf, prepareDocument, validateForm } from './documents.ts'
import { HttpError, pdfResponse, respondError } from './http.ts'

function sampleForm(kind:Kind,long:boolean,andhra:boolean):DocumentForm{
  const date=today()
  const first={...blankLine(),name:'Website design',description:'Fictional website design.',
    rate:long?'300000':'20000'}
  const details='Demonstration content only. This fictional service description covers design review, accessibility checks, editorial handover and local browser compatibility. '
  const additional=Array.from({length:12},(_,index)=>({
    ...first,name:'Demonstration service '+(index+1),description:details.repeat(index===0?8:3),
    rate:index===0?'12500.50':'3500',quantity:'1.5',discount:'10',discount_mode:'percent' as const
  }))
  return {
    recipient:{name:'Fictional Review Customer',business:long?'Example Studio (Fictional)':'',phone:long?'+91 90000 00000':andhra?'919000000000':'90000-00000',gstin:long?'29AAAAA0000A1ZY':'',
      address:long
        ?'Fictional address for review\n'+('Sample Wing, Example Campus, Demonstration Road, Fictional District, Karnataka. ').repeat(14)
        :andhra?'Fictional address for review, Andhra Pradesh':'Fictional address for review, Tamil Nadu'},
    document_date:date,
    notes:'Local test only. No payment due.',
    supply_state:andhra?'37':long?'29':'33',received:kind==='invoice'?(long?'11800':'10000.50'):'0',lines:long?[first,...additional]:[first]
  }
}

export async function localSample(request:Request,env:Env){
  const match=/^\/api\/local\/samples\/(invoice|estimate)\/(standard|long|andhra-pradesh)$/.exec(new URL(request.url).pathname)
  if(request.method!=='GET' || !match)return respondError(new HttpError(404,'Sample not found.'))
  const kind:Kind=match[1]==='invoice'?'invoice':'estimate'
  const long=match[2]==='long'
  const andhra=match[2]==='andhra-pradesh'
  if(andhra && kind!=='invoice')return respondError(new HttpError(404,'Sample not found.'))
  const label=kind==='invoice'?'Invoice':'Estimate'
  try{
    const prepared=await prepareDocument(env,validateForm(sampleForm(kind,long,andhra),kind),kind,kind==='estimate')
    const pdf=await makePdf(prepared,documentNumber(kind,financialYear(prepared.snapshot.document_date),andhra?903:long?902:901),'sample')
    return pdfResponse(pdf,'Go2clients_Sample_'+label+(andhra?'_Andhra_Pradesh':long?'_Long':'')+'.pdf')
  }catch(error){return respondError(error)}
}

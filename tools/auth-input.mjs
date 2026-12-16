import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { stdin, stdout } from 'node:process'
import { join } from 'node:path'
import { homedir } from 'node:os'

const configBase=process.platform==='win32'?(process.env.LOCALAPPDATA??join(homedir(),'AppData','Local')):
  (process.env.XDG_CONFIG_HOME??join(homedir(),'.config'))
export const authFile=join(configBase,'Go2clients','Billing','.dev.vars')

export async function ask(label,hidden=false){
  if(!stdin.isTTY||!stdout.isTTY)throw new Error('Run this command in an interactive terminal.')
  const output=new Writable({write(chunk,encoding,done){
    if(hidden)done()
    else stdout.write(chunk,encoding,done)
  }})
  const input=createInterface({input:stdin,output,terminal:true})
  const controller=new AbortController()
  input.once('SIGINT',()=>controller.abort())
  if(hidden)stdout.write(label)
  try{return await input.question(hidden?'':label,{signal:controller.signal})}
  finally{
    input.close()
    if(hidden)stdout.write('\n')
  }
}

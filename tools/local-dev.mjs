import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { authFile } from './auth-input.mjs'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const logs=new URL('../tmp/',import.meta.url)
await mkdir(logs,{recursive:true})
const child=spawn(process.execPath,[
  'node_modules/wrangler/bin/wrangler.js','dev','--local','--config','wrangler.local.jsonc',
  '--var','LOCAL_BILLING_MODE:wrangler-loopback','--ip','127.0.0.1','--port','8787','--persist-to','.wrangler/state',
  ...(existsSync(authFile)?['--env-file',authFile]:[])
],{cwd:root,stdio:'inherit',env:{
  ...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_LOG_PATH:fileURLToPath(new URL('wrangler-dev.log',logs))
}})
child.on('error',error=>{console.error(error.message);process.exitCode=1})
child.on('exit',(code,signal)=>{process.exitCode=code??(signal==='SIGINT'?130:1)})
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal))

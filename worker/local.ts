import { serve } from './index.ts'
import type { Env } from './config.ts'
export { InvoiceIssuance, BillingAuth } from './index.ts'

type LocalEnv=Env & {LOCAL_BILLING_MODE?:string}
export default {
  fetch(request:Request,env:LocalEnv){
    const url=new URL(request.url)
    if(env.LOCAL_BILLING_MODE!=='wrangler-loopback' || url.protocol!=='http:' ||
      (url.hostname!=='localhost' && url.hostname!=='127.0.0.1')){
      return new Response('Loopback development only.',{status:403})
    }
    return serve(request,env,true)
  }
} satisfies ExportedHandler<LocalEnv>

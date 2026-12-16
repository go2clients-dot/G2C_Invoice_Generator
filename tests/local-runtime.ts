import { build } from 'esbuild'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'

import { authVars } from './auth-fixture.ts'

export async function localRuntime(auth:Record<string,string>=authVars){
  const {outputFiles}=await build({entryPoints:['tests/cloudflare-entry.ts'],bundle:true,write:false,platform:'browser',format:'esm',
    external:['cloudflare:workers','node:*'],conditions:['workerd','worker','browser'],target:'es2022'})
  return new Miniflare(convertV4MiniflareOptions({
    compatibilityDate:'2026-12-15',modules:true,script:outputFiles[0].text,
    durableObjects:{ISSUANCE:{className:'InvoiceIssuance',useSQLite:true},AUTH:{className:'BillingAuth',useSQLite:true}},
    r2Buckets:['ARCHIVE','CONFIG'],bindings:{...auth,INVOICE_SEQUENCE_FLOORS:'{"2023":999}'}
  }))
}

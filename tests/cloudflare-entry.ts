import { default as production } from '../worker/index.ts'
import { BillingAuth as RealAuth } from '../worker/auth.ts'
import { InvoiceIssuance as RealIssuance } from '../worker/issuance.ts'
import type { Env } from '../worker/config.ts'

export class InvoiceIssuance extends RealIssuance {
  seedLegacyAttempt(id:string,number:string,fingerprint:string,digest:string){
    this.ctx.storage.sql.exec('INSERT INTO attempts VALUES (?,?,?,?,?)',id,fingerprint,number,JSON.stringify([digest]),Date.now()+60_000)
  }

  constructor(ctx:DurableObjectState,env:Env){
    super(ctx,{...env,ARCHIVE:new Proxy(env.ARCHIVE,{
      get(target,property){
        if(property==='put')return async (key:string,bytes:ArrayBuffer,options:R2PutOptions)=>{
          // Test one R2 outage before write and one lost response after commit.
          const mode=options.customMetadata?.customer
          if(mode==='Fail-before' || mode==='Fail-after'){
            const keyName='test-'+key
            if(!await ctx.storage.get(keyName)){
              await ctx.storage.put(keyName,true)
              if(mode==='Fail-after')await target.put(key,bytes,options)
              throw new Error('Injected test storage outage.')
            }
          }
          return target.put(key,bytes,options)
        }
        const value=Reflect.get(target,property)
        return typeof value==='function'?value.bind(target):value
      }
    })})
  }
}

export class BillingAuth extends RealAuth {
  private offset=0
  protected override now(){return Date.now()+this.offset}
  advanceTime(ms:number){this.offset+=ms}
  runCleanup(){return this.alarm()}
  authCounts(){
    return ['sessions','login_limits'].map(table=>this.ctx.storage.sql.exec<{total:number}>('SELECT COUNT(*) AS total FROM '+table).one().total)
  }
}
export default production

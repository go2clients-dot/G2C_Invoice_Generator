import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pbkdf2Sync } from 'node:crypto'
import { pbkdf2 } from '@noble/hashes/pbkdf2.js'
import { sha256 } from '@noble/hashes/sha2.js'

test('portable PBKDF2 matches existing 600,000-iteration credentials including Unicode and long passwords',()=>{
  const salt=Buffer.from('91'.repeat(32),'hex')
  for(const password of ['Existing production format fixture','தமிழ் 🔐 café','x'.repeat(1024)]){
    const expected=pbkdf2Sync(password,salt,600_000,32,'sha256')
    const actual=pbkdf2(sha256,Buffer.from(password,'utf8'),salt,{c:600_000,dkLen:32})
    assert.deepEqual(Buffer.from(actual),expected)
  }
})

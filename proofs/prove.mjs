// One Reclaim proof of one request through Reclaim's hosted attestor, with a timeout and retries (an attempt can
// stall at the attestor). `secretHeaders` (an API key) go only in the hidden part of the request.
import { setCryptoImplementation } from '@reclaimprotocol/tls'
import { webcryptoCrypto } from '@reclaimprotocol/tls/webcrypto'
import { generatePrivateKey } from 'viem/accounts'

// The attestor client reads LOG_LEVEL when it loads, so it is loaded after this.
process.env.LOG_LEVEL ??= 'warn'
const { createClaimOnAttestor } = await import('@reclaimprotocol/attestor-core')
setCryptoImplementation(webcryptoCrypto)

const ATTESTOR = 'wss://attestor.reclaimprotocol.org:444/ws'

export async function prove(params, secretHeaders = {}, { timeoutMs = 90_000, tries = 2, log = () => {} } = {}) {
  let last
  for (let i = 1; i <= tries; i++) {
    let timer
    try {
      const res = await Promise.race([
        createClaimOnAttestor({
          name: 'http',
          params,
          secretParams: { headers: Object.keys(secretHeaders).length ? secretHeaders : { 'sec-fetch-dest': 'empty' } },
          ownerPrivateKey: generatePrivateKey(), // a throwaway key: the proof's owner means nothing here
          client: { url: ATTESTOR },
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`attestor timed out after ${timeoutMs / 1000}s`)), timeoutMs)
        }),
      ])
      if (res.error) throw new Error(res.error.message ?? String(res.error))
      return res
    } catch (e) {
      last = e
      log(`proof attempt ${i}/${tries} failed: ${e.message}`)
    } finally {
      clearTimeout(timer)
    }
  }
  throw last
}

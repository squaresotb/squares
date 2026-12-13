// Sends calls from a plain wallet on Base with the network fee paid from the wallet's own USDC, so it needs no ETH.
// The wallet becomes a simple smart account in place (EIP-7702), a bundler carries the call (ERC-4337, EntryPoint
// 0.8), and Circle's paymaster pays the fee and takes USDC for it, plus 10%, under a permit signed here.
//
// Try it:  SQUARES_KEY=<private key> node usdc-gas.mjs     sends 0.01 USDC from the wallet to itself
import { createPublicClient, encodePacked, erc20Abi, getContract, hexToBigInt, http, maxUint256, parseAbi } from 'viem'
import { createBundlerClient, toSimple7702SmartAccount } from 'viem/account-abstraction'
import { privateKeyToAccount } from 'viem/accounts'
import { base } from 'viem/chains'

export const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const PAYMASTER = '0x0578cFB241215b77442a541325d6A4E6dFE700Ec' // Circle Paymaster for EntryPoint 0.8
const BUNDLER = 'https://public.pimlico.io/v2/8453/rpc' // no key; 20 requests a minute
// The most USDC the paymaster may take for one call.
const FEE_CAP = 2_000_000n

const permitAbi = parseAbi(['function nonces(address owner) view returns (uint256)', 'function version() view returns (string)'])

export async function sendCalls(key, calls, { rpc = 'https://base-rpc.publicnode.com', log = () => {} } = {}) {
  const client = createPublicClient({ chain: base, transport: http(rpc) })
  const owner = privateKeyToAccount(key)
  const account = await toSimple7702SmartAccount({ client, owner })
  const usdc = getContract({ client, address: USDC, abi: [...erc20Abi, ...permitAbi] })

  const paymaster = {
    async getPaymasterData() {
      const signature = await owner.signTypedData({
        domain: { name: await usdc.read.name(), version: await usdc.read.version(), chainId: base.id, verifyingContract: USDC },
        types: {
          Permit: [
            { name: 'owner', type: 'address' },
            { name: 'spender', type: 'address' },
            { name: 'value', type: 'uint256' },
            { name: 'nonce', type: 'uint256' },
            { name: 'deadline', type: 'uint256' },
          ],
        },
        primaryType: 'Permit',
        message: { owner: owner.address, spender: PAYMASTER, value: FEE_CAP, nonce: await usdc.read.nonces([owner.address]), deadline: maxUint256 },
      })
      return {
        paymaster: PAYMASTER,
        paymasterData: encodePacked(['uint8', 'address', 'uint256', 'bytes'], [0, USDC, FEE_CAP, signature]),
        paymasterVerificationGasLimit: 200000n,
        paymasterPostOpGasLimit: 35000n,
        isFinal: true,
      }
    },
  }
  const bundler = createBundlerClient({
    account,
    client,
    paymaster,
    userOperation: {
      estimateFeesPerGas: async ({ bundlerClient }) => {
        const { standard } = await bundlerClient.request({ method: 'pimlico_getUserOperationGasPrice' })
        return { maxFeePerGas: hexToBigInt(standard.maxFeePerGas), maxPriorityFeePerGas: hexToBigInt(standard.maxPriorityFeePerGas) }
      },
    },
    transport: http(BUNDLER),
  })
  // The wallet's standing as a smart account is set with the first call and kept after it.
  const authorization = await owner.signAuthorization({
    chainId: base.id,
    nonce: await client.getTransactionCount({ address: owner.address }),
    contractAddress: account.authorization.address,
  })
  const before = await usdc.read.balanceOf([owner.address])
  const hash = await bundler.sendUserOperation({ account, calls, authorization })
  log(`sent ${hash}`)
  const { receipt, success, reason } = await bundler.waitForUserOperationReceipt({ hash, timeout: 120_000 })
  const after = await usdc.read.balanceOf([owner.address])
  return { success, reason, receipt, usdcSpent: before - after }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const key = process.env.SQUARES_KEY
  const me = privateKeyToAccount(key).address
  const r = await sendCalls(key, [{ to: USDC, abi: erc20Abi, functionName: 'transfer', args: [me, 10000n] }], { log: console.log })
  console.log(`${r.success ? 'OK' : `FAILED ${r.reason ?? ''}`} in ${r.receipt.transactionHash}: gas used ${r.receipt.gasUsed}, USDC spent ${Number(r.usdcSpent) / 1e6}`)
}

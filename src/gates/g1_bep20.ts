import { parseAbi } from 'viem';
import { RpcManager } from '../rpc/client.js';
import { GateResult } from '../types/gates.js';

const BEP20_VIEW_ABI = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
]);

export interface G1Bep20Result extends GateResult {
  tokenInfo?: {
    name: string;
    symbol: string;
    decimals: number;
    totalSupply?: string;
  };
}

export async function checkBEP20OnChain(
  rpcManager: RpcManager,
  address: `0x${string}`
): Promise<G1Bep20Result> {
  const checkedAt = new Date().toISOString();
  const client = rpcManager.getClient();

  try {
    // Execute all 5 BEP20 view queries in a single Multicall3 roundtrip
    const results = await client.multicall({
      contracts: [
        { address, abi: BEP20_VIEW_ABI, functionName: 'symbol' },
        { address, abi: BEP20_VIEW_ABI, functionName: 'decimals' },
        { address, abi: BEP20_VIEW_ABI, functionName: 'name' },
        { address, abi: BEP20_VIEW_ABI, functionName: 'totalSupply' },
        { address, abi: BEP20_VIEW_ABI, functionName: 'balanceOf', args: ['0x0000000000000000000000000000000000000000'] },
      ],
      allowFailure: true,
    });

    const [symbolRes, decimalsRes, nameRes, totalSupplyRes, balanceRes] = results;

    // A valid BEP20 contract MUST succeed on symbol() and decimals()
    if (symbolRes.status !== 'success' || decimalsRes.status !== 'success') {
      return {
        gate: 'G1_BEP20',
        passed: false,
        message: 'Contract is not a BEP20 token (symbol/decimals multicall failed)',
        details: {
          symbolError: symbolRes.status === 'failure' ? String(symbolRes.error) : null,
          decimalsError: decimalsRes.status === 'failure' ? String(decimalsRes.error) : null,
        },
        checkedAt,
      };
    }

    const symbol = String(symbolRes.result).trim();
    const decimals = Number(decimalsRes.result);

    if (symbol.length === 0 || isNaN(decimals) || decimals < 0 || decimals > 36) {
      return {
        gate: 'G1_BEP20',
        passed: false,
        message: `Invalid BEP20 metadata returned: symbol='${symbol}', decimals=${decimals}`,
        details: { symbol, decimals },
        checkedAt,
      };
    }

    const name = nameRes.status === 'success' ? String(nameRes.result) : symbol;
    const totalSupply =
      totalSupplyRes.status === 'success' ? (totalSupplyRes.result as bigint).toString() : undefined;

    return {
      gate: 'G1_BEP20',
      passed: true,
      message: `BEP20 confirmed on-chain via Multicall3: ${name} (${symbol}), decimals: ${decimals}`,
      details: {
        name,
        symbol,
        decimals,
        totalSupply,
        hasBalanceOf: balanceRes.status === 'success',
      },
      tokenInfo: {
        name,
        symbol,
        decimals,
        totalSupply,
      },
      checkedAt,
    };
  } catch (err: any) {
    return {
      gate: 'G1_BEP20',
      passed: false,
      message: `Multicall3 RPC error validating BEP20: ${err.message}`,
      error: err.message,
      details: {},
      checkedAt,
    };
  }
}

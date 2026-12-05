import { getAddress, isAddress, parseAbi } from 'viem';
import { RpcManager } from '../rpc/client.js';
import { ConfidenceLevel, GateResult } from '../types/gates.js';

export interface G2RegistryResult extends GateResult {
  confidence: ConfidenceLevel;
  evidence: string[];
  matchedAddress?: `0x${string}`;
  resolvedProxy?: `0x${string}`;
  foundInBytecode: boolean;
  foundInGetter: boolean;
}

const COMMON_REGISTRY_GETTERS = [
  'function registry() view returns (address)',
  'function agentRegistry() view returns (address)',
  'function agentIdRegistry() view returns (address)',
  'function spaceIdRegistry() view returns (address)',
  'function agentId() view returns (address)',
];

const EIP1967_IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc' as const;

export async function checkRegistryOnChain(
  rpcManager: RpcManager,
  address: `0x${string}`,
  targetRegistry: `0x${string}`,
  bytecode?: string
): Promise<G2RegistryResult> {
  const checkedAt = new Date().toISOString();
  const canonicalTarget = getAddress(targetRegistry);
  const bareTarget = canonicalTarget.toLowerCase().slice(2);

  const evidence: string[] = [];
  let foundInBytecode = false;
  let foundInGetter = false;
  let resolvedProxy: `0x${string}` | undefined;

  // 1. Scan Bytecode for hardcoded target address
  let code = bytecode;
  if (!code) {
    code = await rpcManager.getBytecode(address);
  }

  if (code && code.toLowerCase().includes(bareTarget)) {
    foundInBytecode = true;
    evidence.push(`Target registry address ${canonicalTarget} found in contract bytecode.`);
  }

  // 2. Query On-Chain Getters
  const client = rpcManager.getClient();
  for (const getterSignature of COMMON_REGISTRY_GETTERS) {
    try {
      const parsedGetterAbi = parseAbi([getterSignature]);
      const fnName = getterSignature.split(' ')[1].split('(')[0];
      const res = await client.readContract({
        address,
        abi: parsedGetterAbi,
        functionName: fnName,
      });

      if (res && typeof res === 'string' && isAddress(res)) {
        if (getAddress(res) === canonicalTarget) {
          foundInGetter = true;
          evidence.push(`On-chain view call ${fnName}() returned canonical registry ${canonicalTarget}.`);
          break;
        }
      }
    } catch {
      // Continue next getter
    }
  }

  // 3. Check EIP-1967 Proxy Implementation Slot
  try {
    const storageValue = await rpcManager.getStorageAt(address, EIP1967_IMPL_SLOT);
    if (storageValue && storageValue !== '0x' && !/^0x0+$/.test(storageValue)) {
      const rawImpl = '0x' + storageValue.slice(-40);
      if (isAddress(rawImpl) && rawImpl !== '0x0000000000000000000000000000000000000000') {
        resolvedProxy = getAddress(rawImpl) as `0x${string}`;
        evidence.push(`Detected EIP-1967 proxy with implementation at ${resolvedProxy}.`);

        // Check implementation bytecode & getters
        const implCode = await rpcManager.getBytecode(resolvedProxy);
        if (implCode && implCode.toLowerCase().includes(bareTarget)) {
          foundInBytecode = true;
          evidence.push(`Target registry address ${canonicalTarget} found in proxy implementation bytecode.`);
        }
      }
    }
  } catch {
    // Ignore proxy storage read error
  }

  const passed = foundInBytecode || foundInGetter;
  const confidence: ConfidenceLevel = (foundInBytecode && foundInGetter) ? 'HIGH' : passed ? 'MEDIUM' : 'NONE';

  const message = passed
    ? `AgentIdRegistry detected on-chain [${confidence}]: ${evidence.join(' | ')}`
    : `No reference to target registry ${canonicalTarget} found in bytecode or getters.`;

  return {
    gate: 'G2_REGISTRY',
    passed,
    confidence,
    message,
    evidence,
    matchedAddress: passed ? canonicalTarget : undefined,
    resolvedProxy,
    foundInBytecode,
    foundInGetter,
    details: {
      foundInBytecode,
      foundInGetter,
      resolvedProxy,
      evidence,
    },
    checkedAt,
  };
}

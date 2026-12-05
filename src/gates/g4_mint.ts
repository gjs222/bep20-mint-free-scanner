import { formatEther, parseAbi } from 'viem';
import * as parser from '@solidity-parser/parser';
import { RpcManager } from '../rpc/client.js';
import { GateResult, MintFunctionInfo } from '../types/gates.js';

const MINT_NAME_PATTERNS = [
  'mint',
  'mintfree',
  'freemint',
  'publicmint',
  'claim',
  'claimfree',
  'safemint',
  'mintto',
];

const RESTRICTED_MODIFIERS = [
  'onlyowner',
  'onlyrole',
  'onlyminter',
  'onlyadmin',
  'isowner',
  'requireowner',
];

const PRICE_VIEW_GETTERS = [
  'function mintPrice() view returns (uint256)',
  'function price() view returns (uint256)',
  'function cost() view returns (uint256)',
  'function fee() view returns (uint256)',
];

export interface G4Result extends GateResult {
  mintFunctions: MintFunctionInfo[];
  selectedFunction?: MintFunctionInfo;
}

export async function checkMintFunctions(
  rpcManager: RpcManager,
  address: `0x${string}`,
  abiJson: string,
  sourceCode: string
): Promise<G4Result> {
  const checkedAt = new Date().toISOString();

  let abi: any[];
  try {
    abi = JSON.parse(abiJson);
  } catch (err: any) {
    return {
      gate: 'G4_MINT',
      passed: false,
      message: 'Failed to parse ABI JSON for mint functions',
      error: err.message,
      details: {},
      mintFunctions: [],
      checkedAt,
    };
  }

  // 1. Inspect AST for function modifiers in source code
  const fnModifierMap = new Map<string, string[]>();
  try {
    const ast = parser.parse(sourceCode, { tolerant: true });
    parser.visit(ast, {
      FunctionDefinition(node: any) {
        if (node.name) {
          const modifiers = (node.modifiers || []).map((m: any) => m.name.toLowerCase());
          fnModifierMap.set(node.name.toLowerCase(), modifiers);
        }
      },
    });
  } catch {
    // Regex fallback for modifiers
    const fnRegex = /function\s+([a-zA-Z0-9_]+)\s*\([^)]*\)\s*([^{]*)\{/gi;
    let match;
    while ((match = fnRegex.exec(sourceCode)) !== null) {
      const name = match[1].toLowerCase();
      const mods = match[2].toLowerCase();
      const foundMods: string[] = [];
      for (const mod of RESTRICTED_MODIFIERS) {
        if (mods.includes(mod)) foundMods.push(mod);
      }
      fnModifierMap.set(name, foundMods);
    }
  }

  // 2. Query potential price from contract
  let detectedPriceWei: bigint | undefined;
  const client = rpcManager.getClient();
  for (const getter of PRICE_VIEW_GETTERS) {
    try {
      const parsedAbi = parseAbi([getter]);
      const fnName = getter.split(' ')[1].split('(')[0];
      const res = await client.readContract({
        address,
        abi: parsedAbi,
        functionName: fnName,
      });
      if (typeof res === 'bigint') {
        detectedPriceWei = res;
        break;
      }
    } catch {
      // Continue next getter
    }
  }

  // 3. Scan ABI functions matching mint/claim patterns
  const candidateFunctions: MintFunctionInfo[] = [];

  for (const item of abi) {
    if (item.type !== 'function') continue;
    const lowerName = item.name.toLowerCase();

    // Must match one of mint patterns
    const matchesPattern = MINT_NAME_PATTERNS.some((pattern) => lowerName.includes(pattern));
    if (!matchesPattern) continue;

    // View/pure functions are not mint functions
    if (item.stateMutability === 'view' || item.stateMutability === 'pure') continue;

    const modifiers = fnModifierMap.get(lowerName) || [];
    const isRestricted = modifiers.some((mod) =>
      RESTRICTED_MODIFIERS.some((r) => mod.includes(r))
    );

    const inputs = (item.inputs || []).map((input: any) => ({
      name: input.name,
      type: input.type,
    }));

    const isPayable = item.stateMutability === 'payable';
    const isFree = !isPayable || detectedPriceWei === 0n || detectedPriceWei === undefined;

    const signature = `${item.name}(${inputs.map((i: any) => i.type).join(',')})`;

    candidateFunctions.push({
      name: item.name,
      signature,
      stateMutability: item.stateMutability,
      isPayable,
      isFree,
      priceWei: detectedPriceWei != null ? detectedPriceWei.toString() : undefined,
      priceBnb: detectedPriceWei != null ? formatEther(detectedPriceWei) : '0',
      inputs,
      isRestricted,
      restrictions: modifiers,
    });
  }

  // Filter for public (unrestricted) functions
  const publicMintFns = candidateFunctions.filter((fn) => !fn.isRestricted);

  if (candidateFunctions.length === 0) {
    return {
      gate: 'G4_MINT',
      passed: false,
      message: 'No mint or claim functions found in contract ABI',
      details: { foundAny: false },
      mintFunctions: [],
      checkedAt,
    };
  }

  if (publicMintFns.length === 0) {
    return {
      gate: 'G4_MINT',
      passed: false,
      message: `Mint functions detected but all are restricted (e.g. onlyOwner/onlyRole): ${candidateFunctions
        .map((f) => f.signature)
        .join(', ')}`,
      details: {
        restrictedFunctions: candidateFunctions.map((f) => ({
          sig: f.signature,
          restrictions: f.restrictions,
        })),
      },
      mintFunctions: candidateFunctions,
      checkedAt,
    };
  }

  // Prioritize freeMint / mintFree / claim / mint
  const prioritized = [...publicMintFns].sort((a, b) => {
    if (a.isFree && !b.isFree) return -1;
    if (!a.isFree && b.isFree) return 1;
    // Prefer functions with fewer required parameters
    return a.inputs.length - b.inputs.length;
  });

  const selectedFunction = prioritized[0];

  return {
    gate: 'G4_MINT',
    passed: true,
    message: `Public mint function found: ${selectedFunction.signature} (free: ${selectedFunction.isFree})`,
    details: {
      selectedFunction: selectedFunction.signature,
      isFree: selectedFunction.isFree,
      priceBnb: selectedFunction.priceBnb,
      totalMintFns: candidateFunctions.length,
      publicCount: publicMintFns.length,
    },
    mintFunctions: candidateFunctions,
    selectedFunction,
    checkedAt,
  };
}

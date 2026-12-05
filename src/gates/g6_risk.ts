import { parseAbi, getAddress } from 'viem';
import { RpcManager } from '../rpc/client.js';
import { GateResult, RiskAssessment, RiskFlag } from '../types/gates.js';

const PANCAKE_FACTORY_V2 = '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73' as const;
const WBNB_BSC = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c' as const;

const OWNER_VIEW_ABI = parseAbi([
  'function owner() view returns (address)',
  'function getOwner() view returns (address)',
]);

const PANCAKE_FACTORY_ABI = parseAbi([
  'function getPair(address tokenA, address tokenB) view returns (address pair)',
]);

export interface G6Result extends GateResult {
  assessment: RiskAssessment;
}

export async function assessRisk(
  rpcManager: RpcManager,
  address: `0x${string}`,
  sourceCode: string,
  abiJson: string,
  isProxy: boolean,
  hasCap: boolean,
  hasOwnerMint: boolean
): Promise<G6Result> {
  const checkedAt = new Date().toISOString();
  const flags: RiskFlag[] = [];
  const warnings: string[] = [];
  let totalScore = 0;

  const client = rpcManager.getClient();
  const lowerSource = sourceCode.toLowerCase();

  let abi: any[] = [];
  try {
    abi = JSON.parse(abiJson);
  } catch {
    abi = [];
  }
  const fnNames = abi
    .filter((i) => i.type === 'function')
    .map((i) => (i.name || '').toLowerCase());

  // 1. Owner can mint without cap (+25)
  const uncappedOwnerMint = hasOwnerMint && !hasCap;
  flags.push({
    flag: 'OWNER_MINT_UNCAPPED',
    score: 25,
    description: 'Owner can mint unlimited tokens without supply cap',
    detected: uncappedOwnerMint,
  });
  if (uncappedOwnerMint) {
    totalScore += 25;
    warnings.push('Owner possesses uncapped mint authority.');
  }

  // 2. Owner can pause transfer or blacklist (+20)
  const blacklistFns = ['blacklist', 'setblacklist', 'freezaccount', 'freeze', 'pause'];
  const hasBlacklist = fnNames.some((f) => blacklistFns.some((b) => f.includes(b)));
  flags.push({
    flag: 'PAUSABLE_OR_BLACKLIST',
    score: 20,
    description: 'Contract contains pause, freeze or blacklist capabilities',
    detected: hasBlacklist,
  });
  if (hasBlacklist) {
    totalScore += 20;
    warnings.push('Contract features pause or blacklist mechanism.');
  }

  // 3. Fee/tax can be changed by owner (+15)
  const feeFns = ['setfee', 'settax', 'updatetax', 'setbuyfee', 'setsellfee'];
  const hasAdjustableTax = fnNames.some((f) => feeFns.some((b) => f.includes(b)));
  flags.push({
    flag: 'ADJUSTABLE_FEE',
    score: 15,
    description: 'Owner can modify buy/sell taxes or transfer fees',
    detected: hasAdjustableTax,
  });
  if (hasAdjustableTax) {
    totalScore += 15;
    warnings.push('Owner can adjust token transaction taxes.');
  }

  // 4. Ownership not renounced (+10)
  let ownershipActive = false;
  try {
    const ownerRes = await client.readContract({
      address,
      abi: OWNER_VIEW_ABI,
      functionName: 'owner',
    });
    if (
      ownerRes &&
      typeof ownerRes === 'string' &&
      ownerRes !== '0x0000000000000000000000000000000000000000' &&
      ownerRes.toLowerCase() !== '0x000000000000000000000000000000000000dead'
    ) {
      ownershipActive = true;
    }
  } catch {
    // try getOwner
    try {
      const getOwnerRes = await client.readContract({
        address,
        abi: OWNER_VIEW_ABI,
        functionName: 'getOwner',
      });
      if (
        getOwnerRes &&
        typeof getOwnerRes === 'string' &&
        getOwnerRes !== '0x0000000000000000000000000000000000000000' &&
        getOwnerRes.toLowerCase() !== '0x000000000000000000000000000000000000dead'
      ) {
        ownershipActive = true;
      }
    } catch {
      // Ownership functions absent
    }
  }

  flags.push({
    flag: 'OWNERSHIP_NOT_RENOUNCED',
    score: 10,
    description: 'Contract owner is active and not renounced',
    detected: ownershipActive,
  });
  if (ownershipActive) {
    totalScore += 10;
    warnings.push('Contract ownership is not renounced.');
  }

  // 5. Proxy upgradeable (+15)
  flags.push({
    flag: 'UPGRADEABLE_PROXY',
    score: 15,
    description: 'Contract is behind an upgradeable proxy pattern',
    detected: isProxy,
  });
  if (isProxy) {
    totalScore += 15;
    warnings.push('Contract logic is upgradeable via proxy.');
  }

  // 6. selfdestruct / delegatecall (+20)
  const hasDangerousOpcodes =
    lowerSource.includes('selfdestruct') ||
    lowerSource.includes('delegatecall');
  flags.push({
    flag: 'DANGEROUS_OPCODES',
    score: 20,
    description: 'Source code contains selfdestruct or delegatecall instructions',
    detected: hasDangerousOpcodes,
  });
  if (hasDangerousOpcodes) {
    totalScore += 20;
    warnings.push('Source code contains selfdestruct or delegatecall.');
  }

  // 7. PancakeSwap LP pair check (+10)
  let noLp = false;
  try {
    const pair = await client.readContract({
      address: PANCAKE_FACTORY_V2,
      abi: PANCAKE_FACTORY_ABI,
      functionName: 'getPair',
      args: [address, WBNB_BSC],
    });
    if (!pair || pair === '0x0000000000000000000000000000000000000000') {
      noLp = true;
    }
  } catch {
    // Factory call failed, ignore
  }

  flags.push({
    flag: 'NO_PANCAKE_LP',
    score: 10,
    description: 'No PancakeSwap V2 WBNB liquidity pair created yet',
    detected: noLp,
  });
  if (noLp) {
    totalScore += 10;
    warnings.push('No PancakeSwap liquidity pool created yet.');
  }

  // Cap total score at 100
  const finalScore = Math.min(totalScore, 100);

  const assessment: RiskAssessment = {
    totalScore: finalScore,
    flags,
    warnings,
  };

  return {
    gate: 'G6_RISK',
    passed: true, // Risk gate does not auto-drop according to plan, only scores
    message: `Risk score: ${finalScore}/100 (${warnings.length} risk flags detected)`,
    details: {
      totalScore: finalScore,
      detectedFlags: flags.filter((f) => f.detected).map((f) => f.flag),
      warnings,
    },
    assessment,
    checkedAt,
  };
}

import { encodeFunctionData, parseAbi, decodeErrorResult } from 'viem';
import { RpcManager } from '../rpc/client.js';
import { GateResult, MintFunctionInfo, MintSimulationResult } from '../types/gates.js';

const STATE_VIEW_ABI = parseAbi([
  'function paused() view returns (bool)',
  'function maxSupply() view returns (uint256)',
  'function cap() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function maxPerWallet() view returns (uint256)',
  'function minted(address) view returns (uint256)',
]);

function buildCallArgs(fn: MintFunctionInfo, sender: `0x${string}`): any[] {
  if (fn.inputs.length === 0) {
    return [];
  }

  const args: any[] = [];
  for (const input of fn.inputs) {
    const type = input.type.toLowerCase();
    if (type === 'address') {
      args.push(sender);
    } else if (type.startsWith('uint')) {
      // 1 token or 1 unit
      args.push(1n);
    } else if (type === 'bool') {
      args.push(true);
    } else if (type === 'bytes') {
      args.push('0x');
    } else if (type === 'string') {
      args.push('');
    } else {
      args.push(0n);
    }
  }
  return args;
}

export interface G5Result extends GateResult {
  simulation: MintSimulationResult;
}

export async function simulateMint(
  rpcManager: RpcManager,
  address: `0x${string}`,
  mintFn: MintFunctionInfo,
  registeredWallet: `0x${string}`,
  unregisteredWallet: `0x${string}`,
  abiJson: string
): Promise<G5Result> {
  const checkedAt = new Date().toISOString();
  const client = rpcManager.getClient();

  let abi: any[];
  try {
    abi = JSON.parse(abiJson);
  } catch {
    abi = [];
  }

  // 1. Query contract auxiliary state (paused, caps, supply)
  let isPaused = false;
  let totalSupply: string | undefined;
  let maxSupply: string | undefined;
  let perWalletCap: string | undefined;

  try {
    const [pausedRes, capRes, maxSupplyRes, totalRes, walletCapRes] = await Promise.allSettled([
      client.readContract({ address, abi: STATE_VIEW_ABI, functionName: 'paused' }),
      client.readContract({ address, abi: STATE_VIEW_ABI, functionName: 'cap' }),
      client.readContract({ address, abi: STATE_VIEW_ABI, functionName: 'maxSupply' }),
      client.readContract({ address, abi: STATE_VIEW_ABI, functionName: 'totalSupply' }),
      client.readContract({ address, abi: STATE_VIEW_ABI, functionName: 'maxPerWallet' }),
    ]);

    if (pausedRes.status === 'fulfilled') isPaused = Boolean(pausedRes.value);
    if (totalRes.status === 'fulfilled') totalSupply = (totalRes.value as bigint).toString();
    if (capRes.status === 'fulfilled') maxSupply = (capRes.value as bigint).toString();
    else if (maxSupplyRes.status === 'fulfilled') maxSupply = (maxSupplyRes.value as bigint).toString();
    if (walletCapRes.status === 'fulfilled') perWalletCap = (walletCapRes.value as bigint).toString();
  } catch {
    // Non-fatal state query
  }

  // 2. Prepare calldata
  const fnAbiItem = abi.find((item: any) => item.type === 'function' && item.name === mintFn.name);
  if (!fnAbiItem) {
    return {
      gate: 'G5_SIMULATION',
      passed: false,
      message: `Mint function ${mintFn.name} not found in ABI`,
      details: {},
      simulation: {
        callable: false,
        registeredWalletPassed: false,
        unregisteredWalletPassed: false,
        gatingConfirmed: false,
        isPaused,
        totalSupply,
        maxSupply,
      },
      checkedAt,
    };
  }

  const regArgs = buildCallArgs(mintFn, registeredWallet);
  const unregArgs = buildCallArgs(mintFn, unregisteredWallet);

  let regCallData: `0x${string}`;
  let unregCallData: `0x${string}`;

  try {
    regCallData = encodeFunctionData({
      abi: [fnAbiItem],
      functionName: mintFn.name,
      args: regArgs,
    });
    unregCallData = encodeFunctionData({
      abi: [fnAbiItem],
      functionName: mintFn.name,
      args: unregArgs,
    });
  } catch (err: any) {
    return {
      gate: 'G5_SIMULATION',
      passed: false,
      message: `Failed to encode calldata for ${mintFn.name}: ${err.message}`,
      error: err.message,
      details: {},
      simulation: {
        callable: false,
        registeredWalletPassed: false,
        unregisteredWalletPassed: false,
        gatingConfirmed: false,
        isPaused,
        totalSupply,
        maxSupply,
      },
      checkedAt,
    };
  }

  // 3. Execute eth_call simulation for both wallets
  let registeredSuccess = false;
  let unregisteredSuccess = false;
  let revertReason: string | undefined;
  let estimatedGas: string | undefined;

  // A. Simulation with registered wallet
  try {
    const value = mintFn.isPayable && mintFn.priceWei ? BigInt(mintFn.priceWei) : 0n;
    await client.call({
      to: address,
      account: registeredWallet,
      data: regCallData,
      value,
    });
    registeredSuccess = true;

    // Estimate gas if simulation succeeded
    try {
      const gasEst = await client.estimateGas({
        to: address,
        account: registeredWallet,
        data: regCallData,
        value,
      });
      estimatedGas = gasEst.toString();
    } catch {
      // Non-fatal gas estimate
    }
  } catch (err: any) {
    registeredSuccess = false;
    revertReason = err.shortMessage || err.message;
  }

  // B. Simulation with control (unregistered) wallet
  try {
    const value = mintFn.isPayable && mintFn.priceWei ? BigInt(mintFn.priceWei) : 0n;
    await client.call({
      to: address,
      account: unregisteredWallet,
      data: unregCallData,
      value,
    });
    unregisteredSuccess = true;
  } catch (err: any) {
    unregisteredSuccess = false;
  }

  // 4. Analyze results
  const gatingConfirmed = registeredSuccess && !unregisteredSuccess;
  const callable = registeredSuccess;

  const simulation: MintSimulationResult = {
    callable,
    registeredWalletPassed: registeredSuccess,
    unregisteredWalletPassed: unregisteredSuccess,
    gatingConfirmed,
    revertReason: !registeredSuccess ? revertReason : undefined,
    estimatedGas,
    isPaused,
    totalSupply,
    maxSupply,
    perWalletCap,
  };

  let message: string;
  if (gatingConfirmed) {
    message = `Mint simulation SUCCESS: Callable by Agent ID holder, rejected for control wallet (Gating verified). Est Gas: ${estimatedGas || 'unknown'}`;
  } else if (registeredSuccess && unregisteredSuccess) {
    message = 'Mint simulation SUCCESS for both wallets (Warning: No Agent ID gating detected at call-time).';
  } else {
    message = `Mint simulation INACTIVE/REVERTED: ${revertReason || 'Reverted during execution'}.`;
  }

  return {
    gate: 'G5_SIMULATION',
    passed: callable,
    message,
    details: {
      registeredSuccess,
      unregisteredSuccess,
      gatingConfirmed,
      revertReason,
      estimatedGas,
      isPaused,
      totalSupply,
      maxSupply,
    },
    simulation,
    checkedAt,
  };
}

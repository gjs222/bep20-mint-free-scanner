import { describe, it, expect } from 'vitest';
import { checkBEP20OnChain } from '../src/gates/g1_bep20.js';
import { RpcManager } from '../src/rpc/client.js';

describe('Gate G1: BEP20 On-Chain Compliance Check', () => {
  const rpc = new RpcManager(['https://bsc-rpc.publicnode.com']);

  it('confirms a real BEP20 token on BSC (e.g. USDT 0x55d398326f99059fF775485246999027B3197955)', async () => {
    // USDT on BSC
    const usdtAddress = '0x55d398326f99059fF775485246999027B3197955' as const;
    const result = await checkBEP20OnChain(rpc, usdtAddress);

    expect(result.passed).toBe(true);
    expect(result.tokenInfo?.symbol).toBe('USDT');
    expect(result.tokenInfo?.decimals).toBe(18);
  });

  it('rejects an ERC-721 / Non-BEP20 contract (e.g. SpaceID Registry 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F)', async () => {
    // SpaceID Agent ID Registry is ERC721 (lacks decimals())
    const registryAddress = '0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F' as const;
    const result = await checkBEP20OnChain(rpc, registryAddress);

    expect(result.passed).toBe(false);
    expect(result.message).toContain('not a BEP20 token');
  });
});

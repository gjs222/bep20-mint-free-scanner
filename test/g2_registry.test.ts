import { describe, it, expect } from 'vitest';
import { checkRegistryOnChain } from '../src/gates/g2_registry.js';
import { RpcManager } from '../src/rpc/client.js';

describe('Gate G2: AgentIdRegistry On-Chain Detection', () => {
  const rpc = new RpcManager(['https://bsc-rpc.publicnode.com']);
  const canonicalRegistry = '0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F' as const;

  it('detects registry address present in contract bytecode', async () => {
    // Simulated runtime bytecode containing hardcoded PUSH20 for 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F
    const mockBytecode = '0x60806040527360b9262456de011f7d15a54cdd8c48baaa8b022f600055';
    const result = await checkRegistryOnChain(
      rpc,
      '0x0000000000000000000000000000000000000001',
      canonicalRegistry,
      mockBytecode
    );

    expect(result.passed).toBe(true);
    expect(result.foundInBytecode).toBe(true);
    expect(result.matchedAddress).toBe(canonicalRegistry);
  });

  it('rejects bytecode that does not contain target registry address', async () => {
    const mockBytecode = '0x6080604052731111111111111111111111111111111111111111600055';
    const result = await checkRegistryOnChain(
      rpc,
      '0x0000000000000000000000000000000000000002',
      canonicalRegistry,
      mockBytecode
    );

    expect(result.passed).toBe(false);
    expect(result.foundInBytecode).toBe(false);
  });
});

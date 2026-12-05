import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { checkMintFunctions } from '../src/gates/g4_mint.js';
import { RpcManager } from '../src/rpc/client.js';

describe('Gate G4: Mint / MintFree Function Detection', () => {
  const rpc = new RpcManager(['https://bsc-rpc.publicnode.com']);

  it('identifies public mintFree function as free and unrestricted', async () => {
    const source = fs.readFileSync('fixtures/PositiveAgentIdToken.sol', 'utf8');
    const abiJson = JSON.stringify([
      {
        type: 'function',
        name: 'mintFree',
        stateMutability: 'nonpayable',
        inputs: [],
        outputs: [],
      },
    ]);

    const result = await checkMintFunctions(
      rpc,
      '0x0000000000000000000000000000000000000001',
      abiJson,
      source
    );

    expect(result.passed).toBe(true);
    expect(result.selectedFunction).toBeDefined();
    expect(result.selectedFunction?.name).toBe('mintFree');
    expect(result.selectedFunction?.isFree).toBe(true);
    expect(result.selectedFunction?.isRestricted).toBe(false);
  });

  it('drops contract where mint function is restricted with onlyOwner', async () => {
    const source = fs.readFileSync('fixtures/OwnerOnlyMintToken.sol', 'utf8');
    const abiJson = JSON.stringify([
      {
        type: 'function',
        name: 'mint',
        stateMutability: 'nonpayable',
        inputs: [
          { name: 'to', type: 'address' },
          { name: 'amount', type: 'uint256' },
        ],
        outputs: [],
      },
    ]);

    const result = await checkMintFunctions(
      rpc,
      '0x0000000000000000000000000000000000000002',
      abiJson,
      source
    );

    expect(result.passed).toBe(false);
    expect(result.message).toContain('restricted');
  });
});

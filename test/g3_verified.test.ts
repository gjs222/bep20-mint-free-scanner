import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { checkVerifiedAndAST } from '../src/gates/g3_verified.js';
import { BscScanClient } from '../src/rpc/bscscan.js';

describe('Gate G3: Contract Verification & AST Deep Check', () => {
  const canonicalRegistry = '0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F' as const;

  it('confirms positive token source code with HIGH confidence when used in mint', async () => {
    const source = fs.readFileSync('fixtures/PositiveAgentIdToken.sol', 'utf8');
    const mockExplorer = new BscScanClient('');
    vi.spyOn(mockExplorer, 'getSourceCode').mockResolvedValue({
      contractName: 'PositiveAgentIdToken',
      sourceCode: source,
      files: new Map(),
      abiJson: '[]',
      compilerVersion: '0.8.20',
      constructorArguments: '',
    });

    const result = await checkVerifiedAndAST(
      mockExplorer,
      '0x0000000000000000000000000000000000000001',
      canonicalRegistry,
      'MEDIUM'
    );

    expect(result.passed).toBe(true);
    expect(result.sourceConfirmedConfidence).toBe('HIGH');
    expect(result.usedInMint).toBe(true);
    expect(result.interfaceNames).toContain('IAgentIdRegistry');
  });

  it('fails if contract is not verified on explorer', async () => {
    const mockExplorer = new BscScanClient('');
    vi.spyOn(mockExplorer, 'getSourceCode').mockResolvedValue(null);

    const result = await checkVerifiedAndAST(
      mockExplorer,
      '0x0000000000000000000000000000000000000002',
      canonicalRegistry
    );

    expect(result.passed).toBe(false);
    expect(result.message).toContain('not yet verified');
  });
});

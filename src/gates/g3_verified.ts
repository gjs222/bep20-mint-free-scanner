import * as parser from '@solidity-parser/parser';
import { BscScanClient, VerifiedContractData } from '../rpc/bscscan.js';
import { ConfidenceLevel, GateResult } from '../types/gates.js';

export interface G3VerifiedResult extends GateResult {
  contractData?: VerifiedContractData;
  sourceConfirmedConfidence: ConfidenceLevel;
  interfaceNames: string[];
  usedInMint: boolean;
  evidence: string[];
}

export async function checkVerifiedAndAST(
  bscScanClient: BscScanClient,
  address: `0x${string}`,
  canonicalRegistry: `0x${string}`,
  priorConfidence: ConfidenceLevel = 'MEDIUM'
): Promise<G3VerifiedResult> {
  const checkedAt = new Date().toISOString();
  const bareTarget = canonicalRegistry.toLowerCase().slice(2);

  try {
    const contractData = await bscScanClient.getSourceCode(address);

    if (!contractData || !contractData.sourceCode || contractData.sourceCode.trim() === '') {
      return {
        gate: 'G3_VERIFIED',
        passed: false,
        message: 'Contract source code is not yet verified on explorer',
        sourceConfirmedConfidence: priorConfidence,
        interfaceNames: [],
        usedInMint: false,
        evidence: [],
        details: { verified: false },
        checkedAt,
      };
    }

    const { sourceCode, constructorArguments } = contractData;
    const evidence: string[] = [];
    const matchedInterfaces = new Set<string>();
    let usedInMint = false;
    let sourceAddressFound = false;

    // 1. Check Hardcoded Address in Source Code
    const addressRegex = new RegExp(`0x${bareTarget}\\b`, 'i');
    if (addressRegex.test(sourceCode)) {
      sourceAddressFound = true;
      evidence.push(`Found hardcoded registry address ${canonicalRegistry} in verified source.`);
    }

    // 2. Check Constructor Arguments
    if (constructorArguments) {
      const cleanArgs = constructorArguments.toLowerCase().replace(/^0x/, '');
      if (cleanArgs.includes(bareTarget)) {
        sourceAddressFound = true;
        evidence.push(`Registry address ${canonicalRegistry} confirmed in constructor arguments.`);
      }
    }

    // 3. Inspect AST for interface & mint usage
    const knownInterfaceNames = [
      'IAgentIdRegistry',
      'IAgentID',
      'IAgentRegistry',
      'IAgent',
      'ISpaceID',
      'AgentIdRegistry',
    ];

    try {
      const ast = parser.parse(sourceCode, { tolerant: true });
      parser.visit(ast, {
        ContractDefinition(node: any) {
          if (node.kind === 'interface') {
            for (const pattern of knownInterfaceNames) {
              if (node.name.toLowerCase().includes(pattern.toLowerCase())) {
                matchedInterfaces.add(node.name);
              }
            }
          }
        },
        FunctionCall(node: any) {
          const expr = node.expression;
          if (expr && expr.type === 'MemberAccess') {
            const memberName = expr.memberName;
            if (['balanceOf', 'hasAgentId', 'isRegistered', 'agentIdOf', 'ownerOf'].includes(memberName)) {
              evidence.push(`Registry member call detected in AST: .${memberName}()`);
            }
          }
        },
        FunctionDefinition(node: any) {
          const name = (node.name || '').toLowerCase();
          if (name.includes('mint') || name.includes('claim')) {
            const bodyStr = JSON.stringify(node.body || {});
            if (
              bodyStr.toLowerCase().includes(bareTarget) ||
              bodyStr.toLowerCase().includes('agent') ||
              bodyStr.toLowerCase().includes('registry')
            ) {
              usedInMint = true;
            }
          }
        },
      });
    } catch {
      // Fallback regex
      for (const name of knownInterfaceNames) {
        if (new RegExp(`interface\\s+${name}\\b`, 'i').test(sourceCode)) {
          matchedInterfaces.add(name);
        }
      }
      const mintFnRegex = /function\s+(?:mint|mintFree|claim|freeMint)[^{]*\{([^}]+)\}/gi;
      let match;
      while ((match = mintFnRegex.exec(sourceCode)) !== null) {
        const body = match[1].toLowerCase();
        if (
          body.includes(bareTarget) ||
          body.includes('agent') ||
          body.includes('registry') ||
          body.includes('balanceof(msg.sender)')
        ) {
          usedInMint = true;
          break;
        }
      }
    }

    let finalConfidence: ConfidenceLevel = priorConfidence;
    if (usedInMint && (sourceAddressFound || priorConfidence === 'HIGH' || priorConfidence === 'MEDIUM')) {
      finalConfidence = 'HIGH';
    } else if (sourceAddressFound || priorConfidence === 'HIGH' || priorConfidence === 'MEDIUM') {
      finalConfidence = 'MEDIUM';
    }

    return {
      gate: 'G3_VERIFIED',
      passed: true,
      message: `Verified source code confirmed on explorer: ${contractData.contractName} [${finalConfidence}]`,
      contractData,
      sourceConfirmedConfidence: finalConfidence,
      interfaceNames: Array.from(matchedInterfaces),
      usedInMint,
      evidence,
      details: {
        contractName: contractData.contractName,
        compilerVersion: contractData.compilerVersion,
        finalConfidence,
        usedInMint,
        matchedInterfaces: Array.from(matchedInterfaces),
      },
      checkedAt,
    };
  } catch (err: any) {
    return {
      gate: 'G3_VERIFIED',
      passed: false,
      message: `Failed to query explorer verification: ${err.message}`,
      error: err.message,
      sourceConfirmedConfidence: priorConfidence,
      interfaceNames: [],
      usedInMint: false,
      evidence: [],
      details: {},
      checkedAt,
    };
  }
}

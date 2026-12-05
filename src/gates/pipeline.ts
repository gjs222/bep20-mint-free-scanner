import { getAddress } from 'viem';
import { AppConfig } from '../types/config.js';
import { Candidate, CandidateStatus, DiscoverySource } from '../types/candidate.js';
import { ScreenerDatabase } from '../storage/db.js';
import { RpcManager } from '../rpc/client.js';
import { BscScanClient } from '../rpc/bscscan.js';
import { checkBytecode } from './g0_bytecode.js';
import { checkBEP20OnChain } from './g1_bep20.js';
import { checkRegistryOnChain } from './g2_registry.js';
import { checkVerifiedAndAST } from './g3_verified.js';
import { checkMintFunctions } from './g4_mint.js';
import { simulateMint } from './g5_simulation.js';
import { assessRisk } from './g6_risk.js';

export interface PipelineExecutionResult {
  candidate: Candidate;
  passedGates: string[];
  droppedAt?: string;
  reason?: string;
}

const KNOWN_REGISTRY_GETTER_SELECTORS = [
  '323577d3', // registry()
  'a0e07173', // agentRegistry()
  '51c7ebba', // agentIdRegistry()
];

const EIP1967_SLOT_HEX = '360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

export class ScreeningPipeline {
  private config: AppConfig;
  private db: ScreenerDatabase;
  private rpc: RpcManager;
  private explorer: BscScanClient;

  constructor(config: AppConfig, db: ScreenerDatabase, rpc: RpcManager, explorer: BscScanClient) {
    this.config = config;
    this.db = db;
    this.rpc = rpc;
    this.explorer = explorer;
  }

  public async evaluate(
    targetAddress: `0x${string}`,
    source: DiscoverySource = 'MANUAL',
    createdBlock?: number
  ): Promise<PipelineExecutionResult> {
    const address = getAddress(targetAddress);
    const passedGates: string[] = [];
    const now = new Date().toISOString();

    const candidate: Candidate = {
      address,
      createdAt: now,
      status: 'PENDING',
      lastGate: 'G0_BYTECODE',
      confidence: 'NONE',
      riskScore: 0,
      isVerified: false,
      mintFunctions: [],
      discoverySource: source,
      createdBlock,
    };

    // -------------------------------------------------------------
    // GATE 0: Bytecode Check (eth_getCode)
    // -------------------------------------------------------------
    const bytecode = await this.rpc.getBytecode(address);
    if (!bytecode || bytecode === '0x' || bytecode === '0x0') {
      candidate.status = 'DROPPED';
      candidate.lastGate = 'G0_BYTECODE';
      this.db.saveCandidate(candidate);
      return { candidate, passedGates, droppedAt: 'G0_BYTECODE', reason: 'No bytecode (EOA or selfdestructed)' };
    }

    const g0 = {
      gate: 'G0_BYTECODE' as const,
      passed: true,
      message: `Bytecode verified (${(bytecode.length - 2) / 2} bytes)`,
      details: { bytecodeLength: (bytecode.length - 2) / 2 },
      checkedAt: now,
    };
    this.db.saveGateResult(address, g0);
    passedGates.push('G0_BYTECODE');

    // -------------------------------------------------------------
    // OPTIMIZATION 1: Instant In-Memory Bytecode Pre-Filter (0 ms, 0 RPC calls)
    // If runtime bytecode does NOT contain the target address, any registry
    // getter, or proxy slot, drop immediately before making ANY multicall!
    // -------------------------------------------------------------
    const lowerBytecode = bytecode.toLowerCase();
    const bareRegistryTarget = this.config.registryAddress.toLowerCase().slice(2);

    const hasDirectAddress = lowerBytecode.includes(bareRegistryTarget);
    const hasGetterSelector = KNOWN_REGISTRY_GETTER_SELECTORS.some((sel) => lowerBytecode.includes(sel));
    const isProxy = lowerBytecode.includes(EIP1967_SLOT_HEX);

    if (!hasDirectAddress && !hasGetterSelector && !isProxy) {
      candidate.status = 'DROPPED';
      candidate.lastGate = 'G2_REGISTRY';
      this.db.saveCandidate(candidate);
      return {
        candidate,
        passedGates,
        droppedAt: 'G2_REGISTRY',
        reason: 'Bytecode Pre-Filter: No Agent ID address, registry getter, or proxy detected (0 ms drop).',
      };
    }

    // -------------------------------------------------------------
    // GATE 1: BEP20 On-Chain Compliance via Multicall3 (1 Single Roundtrip)
    // -------------------------------------------------------------
    const g1 = await checkBEP20OnChain(this.rpc, address);
    this.db.saveGateResult(address, g1);

    if (!g1.passed || !g1.tokenInfo) {
      candidate.status = 'DROPPED';
      candidate.lastGate = 'G1_BEP20';
      this.db.saveCandidate(candidate);
      return { candidate, passedGates, droppedAt: 'G1_BEP20', reason: g1.message };
    }

    passedGates.push('G1_BEP20');
    candidate.name = g1.tokenInfo.name;
    candidate.symbol = g1.tokenInfo.symbol;
    candidate.decimals = g1.tokenInfo.decimals;

    // -------------------------------------------------------------
    // GATE 2: AgentIdRegistry On-Chain Detection
    // -------------------------------------------------------------
    const g2 = await checkRegistryOnChain(
      this.rpc,
      address,
      this.config.registryAddress,
      bytecode
    );
    this.db.saveGateResult(address, g2);

    candidate.confidence = g2.confidence;
    candidate.evidence = g2.evidence.join(' | ');

    if (!g2.passed) {
      candidate.status = 'DROPPED';
      candidate.lastGate = 'G2_REGISTRY';
      this.db.saveCandidate(candidate);
      return {
        candidate,
        passedGates,
        droppedAt: 'G2_REGISTRY',
        reason: g2.message,
      };
    }

    passedGates.push('G2_REGISTRY');

    // -------------------------------------------------------------
    // GATE 3: Explorer Contract Verification & AST Deep Check
    // ONLY executed for confirmed BEP20 contracts referencing Agent ID!
    // -------------------------------------------------------------
    const g3 = await checkVerifiedAndAST(
      this.explorer,
      address,
      this.config.registryAddress,
      g2.confidence
    );
    this.db.saveGateResult(address, g3);

    if (!g3.passed || !g3.contractData) {
      candidate.status = 'DROPPED';
      candidate.lastGate = 'G3_VERIFIED';

      // Schedule recheck queue ONLY for contracts that passed Agent ID check
      if (source !== 'MANUAL') {
        const nextDelayMs = (this.config.recheckScheduleMinutes[0] || 1) * 60 * 1000;
        this.db.enqueueRecheck({
          address,
          attempt: 1,
          nextCheckAt: Date.now() + nextDelayMs,
          createdBlock,
          discoverySource: source,
        });
      }

      this.db.saveCandidate(candidate);
      return { candidate, passedGates, droppedAt: 'G3_VERIFIED', reason: g3.message };
    }

    passedGates.push('G3_VERIFIED');
    candidate.isVerified = true;
    candidate.confidence = g3.sourceConfirmedConfidence;
    if (g3.evidence.length > 0) {
      candidate.evidence = [...g2.evidence, ...g3.evidence].join(' | ');
    }

    // Save contract in DB
    this.db.saveContractRecord({
      address,
      name: g3.contractData.contractName,
      verified: true,
      sourceCode: g3.contractData.sourceCode,
      abiJson: g3.contractData.abiJson,
      proxyImplementation: g3.contractData.proxyImplementation,
      constructorArguments: g3.contractData.constructorArguments,
      compilerVersion: g3.contractData.compilerVersion,
      updatedAt: now,
    });

    // Filter by min confidence
    const confidenceOrder = { NONE: 0, LOW: 1, MEDIUM: 2, HIGH: 3 };
    const minRequired = confidenceOrder[this.config.minConfidence];
    const currentConf = confidenceOrder[candidate.confidence];

    if (currentConf < minRequired) {
      candidate.status = 'DROPPED';
      candidate.lastGate = 'G3_VERIFIED';
      this.db.saveCandidate(candidate);
      return {
        candidate,
        passedGates,
        droppedAt: 'G3_VERIFIED',
        reason: `Confidence [${candidate.confidence}] below requirement [${this.config.minConfidence}].`,
      };
    }

    // -------------------------------------------------------------
    // GATE 4: Public Mint / MintFree Functions Detection
    // -------------------------------------------------------------
    const g4 = await checkMintFunctions(
      this.rpc,
      address,
      g3.contractData.abiJson,
      g3.contractData.sourceCode
    );
    this.db.saveGateResult(address, g4);

    candidate.mintFunctions = g4.mintFunctions;
    candidate.selectedMintFunction = g4.selectedFunction;

    if (!g4.passed || !g4.selectedFunction) {
      candidate.status = 'DROPPED';
      candidate.lastGate = 'G4_MINT';
      this.db.saveCandidate(candidate);
      return { candidate, passedGates, droppedAt: 'G4_MINT', reason: g4.message };
    }
    passedGates.push('G4_MINT');

    // -------------------------------------------------------------
    // GATE 5: Mint Simulation
    // -------------------------------------------------------------
    const g5 = await simulateMint(
      this.rpc,
      address,
      g4.selectedFunction,
      this.config.wallets.registered,
      this.config.wallets.unregistered,
      g3.contractData.abiJson
    );
    this.db.saveGateResult(address, g5);
    candidate.simulation = g5.simulation;

    // Save mint info in DB
    this.db.saveMintInfo(address, g4.selectedFunction, g5.simulation);

    if (!g5.passed) {
      candidate.status = 'INACTIVE';
      candidate.lastGate = 'G5_SIMULATION';
    } else {
      candidate.status = 'PASSED';
      candidate.lastGate = 'G5_SIMULATION';
      passedGates.push('G5_SIMULATION');
    }

    // -------------------------------------------------------------
    // GATE 6: Risk Assessment
    // -------------------------------------------------------------
    const hasOwnerMint = g4.mintFunctions.some((f) => f.isRestricted);
    const hasCap = Boolean(g5.simulation?.maxSupply);
    const hasProxyImpl = Boolean(g3.contractData.proxyImplementation || isProxy);

    const g6 = await assessRisk(
      this.rpc,
      address,
      g3.contractData.sourceCode,
      g3.contractData.abiJson,
      hasProxyImpl,
      hasCap,
      hasOwnerMint
    );
    this.db.saveGateResult(address, g6);

    candidate.riskScore = g6.assessment.totalScore;
    passedGates.push('G6_RISK');
    candidate.lastGate = 'G6_RISK';

    // Persist final candidate state
    this.db.saveCandidate(candidate);

    return {
      candidate,
      passedGates,
      reason: candidate.status === 'PASSED' ? 'All criteria met!' : 'Simulation inactive/reverted',
    };
  }
}

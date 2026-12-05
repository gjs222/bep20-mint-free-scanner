import { ConfidenceLevel, GateName, MintFunctionInfo, MintSimulationResult } from './gates.js';

export type CandidateStatus = 'PENDING' | 'PASSED' | 'DROPPED' | 'INACTIVE';
export type DiscoverySource = 'BLOCK_SCAN' | 'REGISTRY_LOG' | 'TRANSFER_LOG' | 'MANUAL';

export interface Candidate {
  address: `0x${string}`;
  name?: string;
  symbol?: string;
  decimals?: number;
  createdBlock?: number;
  createdAt: string;
  status: CandidateStatus;
  lastGate: GateName;
  confidence: ConfidenceLevel;
  riskScore: number;
  isVerified: boolean;
  mintFunctions: MintFunctionInfo[];
  selectedMintFunction?: MintFunctionInfo;
  simulation?: MintSimulationResult;
  discoverySource: DiscoverySource;
  evidence?: string;
}

export interface ContractRecord {
  address: `0x${string}`;
  name?: string;
  verified: boolean;
  sourceCode?: string;
  abiJson?: string;
  proxyImplementation?: `0x${string}`;
  constructorArguments?: string;
  compilerVersion?: string;
  updatedAt: string;
}

export interface RecheckQueueItem {
  address: `0x${string}`;
  attempt: number;
  nextCheckAt: number;
  createdBlock?: number;
  discoverySource: DiscoverySource;
}

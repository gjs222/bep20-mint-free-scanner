export type GateName =
  | 'G0_BYTECODE'
  | 'G1_BEP20'
  | 'G2_REGISTRY'
  | 'G3_VERIFIED'
  | 'G4_MINT'
  | 'G5_SIMULATION'
  | 'G6_RISK';

export type ConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';

export interface GateResult {
  gate: GateName;
  passed: boolean;
  message?: string;
  details: Record<string, any>;
  error?: string;
  checkedAt: string;
}

export interface RiskFlag {
  flag: string;
  score: number;
  description: string;
  detected: boolean;
}

export interface RiskAssessment {
  totalScore: number; // 0 - 100
  flags: RiskFlag[];
  warnings: string[];
}

export interface MintFunctionInfo {
  name: string;
  signature: string;
  stateMutability: 'pure' | 'view' | 'nonpayable' | 'payable';
  isPayable: boolean;
  isFree: boolean;
  priceWei?: string;
  priceBnb?: string;
  inputs: Array<{ name: string; type: string }>;
  isRestricted: boolean;
  restrictions: string[]; // e.g. ["onlyOwner", "onlyRole", "onlyMinter"]
}

export interface MintSimulationResult {
  callable: boolean;
  registeredWalletPassed: boolean;
  unregisteredWalletPassed: boolean;
  gatingConfirmed: boolean;
  revertReason?: string;
  estimatedGas?: string;
  isPaused: boolean;
  totalSupply?: string;
  maxSupply?: string;
  perWalletCap?: string;
  mintedByWallet?: string;
}

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { Candidate, CandidateStatus, ContractRecord, DiscoverySource, RecheckQueueItem } from '../types/candidate.js';
import { GateName, GateResult, MintFunctionInfo, MintSimulationResult } from '../types/gates.js';

export class ScreenerDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initTables();
  }

  private initTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS candidates (
        address TEXT PRIMARY KEY,
        name TEXT,
        symbol TEXT,
        decimals INTEGER,
        created_block INTEGER,
        created_at TEXT,
        status TEXT,
        last_gate TEXT,
        confidence TEXT,
        risk_score INTEGER DEFAULT 0,
        is_verified INTEGER DEFAULT 0,
        discovery_source TEXT,
        evidence TEXT,
        updated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS gate_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        address TEXT,
        gate TEXT,
        passed INTEGER,
        message TEXT,
        detail_json TEXT,
        checked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS contracts (
        address TEXT PRIMARY KEY,
        name TEXT,
        verified INTEGER DEFAULT 0,
        source_code TEXT,
        abi_json TEXT,
        proxy_impl TEXT,
        constructor_args TEXT,
        compiler_version TEXT,
        updated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS mint_info (
        address TEXT PRIMARY KEY,
        fn_name TEXT,
        signature TEXT,
        is_payable INTEGER,
        is_free INTEGER,
        price TEXT,
        max_supply TEXT,
        total_supply TEXT,
        per_wallet_cap TEXT,
        is_active INTEGER,
        updated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS recheck_queue (
        address TEXT PRIMARY KEY,
        attempt INTEGER,
        next_check_at INTEGER,
        created_block INTEGER,
        discovery_source TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_candidates_status ON candidates(status);
      CREATE INDEX IF NOT EXISTS idx_candidates_confidence ON candidates(confidence);
      CREATE INDEX IF NOT EXISTS idx_gate_results_address ON gate_results(address);
    `);
  }

  public saveCandidate(candidate: Candidate): void {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO candidates (
        address, name, symbol, decimals, created_block, created_at, status, last_gate, confidence,
        risk_score, is_verified, discovery_source, evidence, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(address) DO UPDATE SET
        name = COALESCE(excluded.name, candidates.name),
        symbol = COALESCE(excluded.symbol, candidates.symbol),
        decimals = COALESCE(excluded.decimals, candidates.decimals),
        status = excluded.status,
        last_gate = excluded.last_gate,
        confidence = excluded.confidence,
        risk_score = excluded.risk_score,
        is_verified = excluded.is_verified,
        evidence = excluded.evidence,
        updated_at = excluded.updated_at
    `);

    stmt.run(
      candidate.address.toLowerCase(),
      candidate.name ?? null,
      candidate.symbol ?? null,
      candidate.decimals ?? null,
      candidate.createdBlock ?? null,
      candidate.createdAt,
      candidate.status,
      candidate.lastGate,
      candidate.confidence,
      candidate.riskScore,
      candidate.isVerified ? 1 : 0,
      candidate.discoverySource,
      candidate.evidence ?? null,
      now
    );
  }

  public getCandidate(address: string): Candidate | null {
    const stmt = this.db.prepare('SELECT * FROM candidates WHERE address = ?');
    const row = stmt.get(address.toLowerCase()) as Record<string, any> | undefined;
    if (!row) return null;

    const mint = this.getMintInfo(address);

    return {
      address: row.address as `0x${string}`,
      name: row.name ?? undefined,
      symbol: row.symbol ?? undefined,
      decimals: row.decimals != null ? Number(row.decimals) : undefined,
      createdBlock: row.created_block != null ? Number(row.created_block) : undefined,
      createdAt: row.created_at,
      status: row.status as CandidateStatus,
      lastGate: row.last_gate as GateName,
      confidence: row.confidence,
      riskScore: Number(row.risk_score),
      isVerified: Boolean(row.is_verified),
      mintFunctions: [],
      selectedMintFunction: mint?.fn_name
        ? {
            name: mint.fn_name,
            signature: mint.signature,
            stateMutability: mint.is_payable ? 'payable' : 'nonpayable',
            isPayable: Boolean(mint.is_payable),
            isFree: Boolean(mint.is_free),
            priceBnb: mint.price,
            inputs: [],
            isRestricted: false,
            restrictions: [],
          }
        : undefined,
      discoverySource: row.discovery_source as DiscoverySource,
      evidence: row.evidence ?? undefined,
    };
  }

  public listPassedCandidates(): Candidate[] {
    const stmt = this.db.prepare(`
      SELECT * FROM candidates 
      WHERE status IN ('PASSED', 'INACTIVE')
      ORDER BY 
        CASE confidence 
          WHEN 'HIGH' THEN 1 
          WHEN 'MEDIUM' THEN 2 
          WHEN 'LOW' THEN 3 
          ELSE 4 
        END ASC,
        risk_score ASC,
        updated_at DESC
    `);
    const rows = stmt.all() as Record<string, any>[];
    return rows.map((r) => this.getCandidate(r.address)!).filter(Boolean);
  }

  public saveGateResult(address: string, res: GateResult): void {
    const stmt = this.db.prepare(`
      INSERT INTO gate_results (address, gate, passed, message, detail_json, checked_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      address.toLowerCase(),
      res.gate,
      res.passed ? 1 : 0,
      res.message ?? res.error ?? '',
      JSON.stringify(res.details || {}),
      res.checkedAt
    );
  }

  public getGateResults(address: string): GateResult[] {
    const stmt = this.db.prepare(`
      SELECT * FROM gate_results WHERE address = ? ORDER BY id ASC
    `);
    const rows = stmt.all(address.toLowerCase()) as Record<string, any>[];
    return rows.map((r) => ({
      gate: r.gate as GateName,
      passed: Boolean(r.passed),
      message: r.message,
      details: r.detail_json ? JSON.parse(r.detail_json) : {},
      checkedAt: r.checked_at,
    }));
  }

  public saveContractRecord(rec: ContractRecord): void {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO contracts (
        address, name, verified, source_code, abi_json, proxy_impl, constructor_args, compiler_version, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(address) DO UPDATE SET
        name = COALESCE(excluded.name, contracts.name),
        verified = excluded.verified,
        source_code = COALESCE(excluded.source_code, contracts.source_code),
        abi_json = COALESCE(excluded.abi_json, contracts.abi_json),
        proxy_impl = COALESCE(excluded.proxy_impl, contracts.proxy_impl),
        constructor_args = COALESCE(excluded.constructor_args, contracts.constructor_args),
        compiler_version = COALESCE(excluded.compiler_version, contracts.compiler_version),
        updated_at = excluded.updated_at
    `);
    stmt.run(
      rec.address.toLowerCase(),
      rec.name ?? null,
      rec.verified ? 1 : 0,
      rec.sourceCode ?? null,
      rec.abiJson ?? null,
      rec.proxyImplementation ?? null,
      rec.constructorArguments ?? null,
      rec.compilerVersion ?? null,
      now
    );
  }

  public getContractRecord(address: string): ContractRecord | null {
    const stmt = this.db.prepare('SELECT * FROM contracts WHERE address = ?');
    const row = stmt.get(address.toLowerCase()) as Record<string, any> | undefined;
    if (!row) return null;
    return {
      address: row.address as `0x${string}`,
      name: row.name ?? undefined,
      verified: Boolean(row.verified),
      sourceCode: row.source_code ?? undefined,
      abiJson: row.abi_json ?? undefined,
      proxyImplementation: row.proxy_impl as `0x${string}` | undefined,
      constructorArguments: row.constructor_args ?? undefined,
      compilerVersion: row.compiler_version ?? undefined,
      updatedAt: row.updated_at,
    };
  }

  public saveMintInfo(
    address: string,
    fn: MintFunctionInfo,
    sim?: MintSimulationResult
  ): void {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO mint_info (
        address, fn_name, signature, is_payable, is_free, price, max_supply, total_supply, per_wallet_cap, is_active, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(address) DO UPDATE SET
        fn_name = excluded.fn_name,
        signature = excluded.signature,
        is_payable = excluded.is_payable,
        is_free = excluded.is_free,
        price = excluded.price,
        max_supply = excluded.max_supply,
        total_supply = excluded.total_supply,
        per_wallet_cap = excluded.per_wallet_cap,
        is_active = excluded.is_active,
        updated_at = excluded.updated_at
    `);
    stmt.run(
      address.toLowerCase(),
      fn.name,
      fn.signature,
      fn.isPayable ? 1 : 0,
      fn.isFree ? 1 : 0,
      fn.priceBnb ?? '0',
      sim?.maxSupply ?? null,
      sim?.totalSupply ?? null,
      sim?.perWalletCap ?? null,
      sim?.callable ? 1 : 0,
      now
    );
  }

  public getMintInfo(address: string): Record<string, any> | null {
    const stmt = this.db.prepare('SELECT * FROM mint_info WHERE address = ?');
    const row = stmt.get(address.toLowerCase()) as Record<string, any> | undefined;
    return row ?? null;
  }

  public enqueueRecheck(item: RecheckQueueItem): void {
    const stmt = this.db.prepare(`
      INSERT INTO recheck_queue (address, attempt, next_check_at, created_block, discovery_source)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(address) DO UPDATE SET
        attempt = excluded.attempt,
        next_check_at = excluded.next_check_at
    `);
    stmt.run(
      item.address.toLowerCase(),
      item.attempt,
      item.nextCheckAt,
      item.createdBlock ?? null,
      item.discoverySource
    );
  }

  public getDueRechecks(maxItems = 20): RecheckQueueItem[] {
    const now = Date.now();
    const stmt = this.db.prepare(`
      SELECT * FROM recheck_queue WHERE next_check_at <= ? ORDER BY next_check_at ASC LIMIT ?
    `);
    const rows = stmt.all(now, maxItems) as Record<string, any>[];
    return rows.map((r) => ({
      address: r.address as `0x${string}`,
      attempt: Number(r.attempt),
      nextCheckAt: Number(r.next_check_at),
      createdBlock: r.created_block != null ? Number(r.created_block) : undefined,
      discoverySource: r.discovery_source as DiscoverySource,
    }));
  }

  public removeRecheck(address: string): void {
    const stmt = this.db.prepare('DELETE FROM recheck_queue WHERE address = ?');
    stmt.run(address.toLowerCase());
  }

  public close(): void {
    this.db.close();
  }
}

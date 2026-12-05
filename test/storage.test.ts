import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import { ScreenerDatabase } from '../src/storage/db.js';

describe('Storage: ScreenerDatabase', () => {
  const testDbPath = './data/test_screener.db';
  const db = new ScreenerDatabase(testDbPath);

  afterAll(() => {
    db.close();
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
  });

  it('saves and retrieves candidate correctly', () => {
    const address = '0x1111111111111111111111111111111111111111' as const;
    db.saveCandidate({
      address,
      name: 'TestToken',
      symbol: 'TTK',
      decimals: 18,
      createdAt: new Date().toISOString(),
      status: 'PASSED',
      lastGate: 'G6_RISK',
      confidence: 'HIGH',
      riskScore: 15,
      isVerified: true,
      mintFunctions: [],
      discoverySource: 'MANUAL',
      evidence: 'Found canonical address',
    });

    const retrieved = db.getCandidate(address);
    expect(retrieved).toBeDefined();
    expect(retrieved?.name).toBe('TestToken');
    expect(retrieved?.status).toBe('PASSED');
    expect(retrieved?.confidence).toBe('HIGH');
    expect(retrieved?.riskScore).toBe(15);
  });

  it('handles recheck queue lifecycle', () => {
    const address = '0x2222222222222222222222222222222222222222' as const;
    db.enqueueRecheck({
      address,
      attempt: 1,
      nextCheckAt: Date.now() - 1000, // Due immediately
      discoverySource: 'BLOCK_SCAN',
    });

    const due = db.getDueRechecks(5);
    expect(due.some((d) => d.address.toLowerCase() === address.toLowerCase())).toBe(true);

    db.removeRecheck(address);
    const dueAfter = db.getDueRechecks(5);
    expect(dueAfter.some((d) => d.address.toLowerCase() === address.toLowerCase())).toBe(false);
  });
});

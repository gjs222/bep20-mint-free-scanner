import { RpcManager } from '../rpc/client.js';
import { DiscoverySource } from '../types/candidate.js';

export class BlockScanner {
  private rpc: RpcManager;
  private lastScannedBlock: bigint = 0n;
  private maxBatchSize: bigint;

  constructor(rpc: RpcManager, maxBatchSize = 5) {
    this.rpc = rpc;
    this.maxBatchSize = BigInt(maxBatchSize);
  }

  public async scanNewBlocks(
    onCandidate: (address: `0x${string}`, source: DiscoverySource, blockNumber: number) => void
  ): Promise<void> {
    const client = this.rpc.getClient();
    const currentBlock = await client.getBlockNumber();

    if (this.lastScannedBlock === 0n) {
      this.lastScannedBlock = currentBlock - 1n;
    }

    if (currentBlock <= this.lastScannedBlock) {
      return;
    }

    const toBlock =
      currentBlock > this.lastScannedBlock + this.maxBatchSize
        ? this.lastScannedBlock + this.maxBatchSize
        : currentBlock;

    for (let b = this.lastScannedBlock + 1n; b <= toBlock; b++) {
      try {
        const block = await client.getBlock({
          blockNumber: b,
          includeTransactions: true,
        });

        for (const tx of block.transactions) {
          if (typeof tx === 'object' && tx.to === null) {
            // Contract creation transaction!
            try {
              const receipt = await client.getTransactionReceipt({ hash: tx.hash });
              if (receipt.contractAddress) {
                onCandidate(receipt.contractAddress as `0x${string}`, 'BLOCK_SCAN', Number(b));
              }
            } catch {
              // Ignore receipt fetch failure
            }
          }
        }
      } catch {
        // Block query failed, break out of loop to retry next tick
        break;
      }
      this.lastScannedBlock = b;
    }
  }
}

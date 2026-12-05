import { RpcManager } from '../rpc/client.js';
import { DiscoverySource } from '../types/candidate.js';

export class RegistryWatcher {
  private rpc: RpcManager;
  private registryAddress: `0x${string}`;
  private lastScannedBlock: bigint = 0n;

  constructor(rpc: RpcManager, registryAddress: `0x${string}`) {
    this.rpc = rpc;
    this.registryAddress = registryAddress;
  }

  public async pollInteractions(
    onCandidate: (address: `0x${string}`, source: DiscoverySource, blockNumber: number) => void
  ): Promise<void> {
    const client = this.rpc.getClient();
    const currentBlock = await client.getBlockNumber();

    if (this.lastScannedBlock === 0n) {
      this.lastScannedBlock = currentBlock - 5n;
    }

    if (currentBlock <= this.lastScannedBlock) {
      return;
    }

    const fromBlock = this.lastScannedBlock + 1n;
    const toBlock = currentBlock;

    try {
      const logs = await client.getLogs({
        address: this.registryAddress,
        fromBlock,
        toBlock,
      });

      for (const log of logs) {
        // Check transaction receipt / callers
        if (log.transactionHash) {
          try {
            const tx = await client.getTransaction({ hash: log.transactionHash });
            if (tx.to && tx.to.toLowerCase() !== this.registryAddress.toLowerCase()) {
              // The transaction interacted with another contract that touched the registry
              onCandidate(tx.to as `0x${string}`, 'REGISTRY_LOG', Number(log.blockNumber));
            }
          } catch {
            // Transaction query failure, continue
          }
        }
      }
    } catch {
      // Ignore RPC log fetch errors
    }

    this.lastScannedBlock = toBlock;
  }
}

import { RpcManager } from '../rpc/client.js';
import { DiscoverySource } from '../types/candidate.js';

const TRANSFER_EVENT_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef' as const;
const ZERO_ADDRESS_TOPIC = '0x0000000000000000000000000000000000000000000000000000000000000000' as const;

export class MintTransferWatcher {
  private rpc: RpcManager;
  private lastScannedBlock: bigint = 0n;

  constructor(rpc: RpcManager) {
    this.rpc = rpc;
  }

  public async pollMintTransfers(
    onCandidate: (address: `0x${string}`, source: DiscoverySource, blockNumber: number) => void
  ): Promise<void> {
    const client = this.rpc.getClient();
    const currentBlock = await client.getBlockNumber();

    if (this.lastScannedBlock === 0n) {
      this.lastScannedBlock = currentBlock - 2n;
    }

    if (currentBlock <= this.lastScannedBlock) {
      return;
    }

    const fromBlock = this.lastScannedBlock + 1n;
    const toBlock = currentBlock;

    try {
      const logs = await client.getLogs({
        event: {
          type: 'event',
          name: 'Transfer',
          inputs: [
            { type: 'address', indexed: true, name: 'from' },
            { type: 'address', indexed: true, name: 'to' },
            { type: 'uint256', indexed: false, name: 'value' },
          ],
        },
        args: {
          from: '0x0000000000000000000000000000000000000000',
        },
        fromBlock,
        toBlock,
      });

      for (const log of logs) {
        if (log.address) {
          onCandidate(log.address as `0x${string}`, 'TRANSFER_LOG', Number(log.blockNumber));
        }
      }
    } catch {
      // Ignore filter log errors from RPC
    }

    this.lastScannedBlock = toBlock;
  }
}

import { createPublicClient, http, fallback, PublicClient } from 'viem';
import { bsc } from 'viem/chains';

export class RpcManager {
  private client: PublicClient;
  private urls: string[];

  constructor(rpcUrls: string[]) {
    this.urls = rpcUrls.filter(Boolean);
    if (this.urls.length === 0) {
      this.urls = ['https://bsc-rpc.publicnode.com'];
    }

    // Configure fallback transports with retry and timeout
    const transports = this.urls.map((url) =>
      http(url, {
        timeout: 10_000,
        retryCount: 3,
        retryDelay: 1000,
      })
    );

    this.client = createPublicClient({
      chain: bsc,
      transport: fallback(transports, { rank: false }),
      batch: {
        multicall: {
          batchSize: 1024,
          wait: 16,
        },
      },
    });
  }

  public getClient(): PublicClient {
    return this.client;
  }

  public async getBytecode(address: `0x${string}`): Promise<string | undefined> {
    const code = await this.client.getBytecode({ address });
    return code;
  }

  public async getStorageAt(address: `0x${string}`, slot: `0x${string}`): Promise<string | undefined> {
    return await this.client.getStorageAt({
      address,
      slot,
    });
  }

  public async getBlockNumber(): Promise<bigint> {
    return await this.client.getBlockNumber();
  }
}

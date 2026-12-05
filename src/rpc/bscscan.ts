export interface VerifiedContractData {
  contractName: string;
  sourceCode: string;
  files: Map<string, string>;
  abiJson: string;
  compilerVersion: string;
  constructorArguments: string;
  proxyImplementation?: `0x${string}`;
}

export class BscScanClient {
  private apiKey: string;
  private baseUrl: string;
  private chainId: number;
  private lastRequestTime = 0;
  private minIntervalMs = 250; // 4 requests/sec max to stay under 5 req/sec limit

  constructor(apiKey: string, baseUrl = 'https://api.etherscan.io/v2/api', chainId = 56) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.chainId = chainId;
  }

  private async throttle(): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastRequestTime;
    if (elapsed < this.minIntervalMs) {
      await new Promise((resolve) => setTimeout(resolve, this.minIntervalMs - elapsed));
    }
    this.lastRequestTime = Date.now();
  }

  public async getSourceCode(address: string): Promise<VerifiedContractData | null> {
    // 1. Try BscScan / Etherscan v2 if API key is provided
    if (this.apiKey) {
      await this.throttle();

      const url = `${this.baseUrl}?chainid=${this.chainId}&module=contract&action=getsourcecode&address=${address}&apikey=${this.apiKey}`;
      try {
        const response = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: 'application/json',
          },
        });

        if (response.ok) {
          const data = (await response.json()) as any;
          if (data.status === '1' && Array.isArray(data.result) && data.result.length > 0) {
            const item = data.result[0];
            if (item.SourceCode && item.ABI !== 'Contract source code not verified') {
              return this.parseBscScanResponse(item);
            }
          }
        }
      } catch {
        // Fall back to Sourcify
      }
    }

    // 2. Open Verification Fallback via Sourcify (No API Key needed)
    return await this.fetchFromSourcify(address);
  }

  private parseBscScanResponse(item: any): VerifiedContractData {
    const files = new Map<string, string>();
    let fullSource = item.SourceCode;

    let rawSource = item.SourceCode.trim();
    if (rawSource.startsWith('{{') && rawSource.endsWith('}}')) {
      rawSource = rawSource.slice(1, -1);
    }

    if (rawSource.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawSource);
        const sources = parsed.sources || {};
        const parts: string[] = [];
        for (const [filePath, fileObj] of Object.entries<any>(sources)) {
          const content = fileObj.content || '';
          files.set(filePath, content);
          parts.push(`// File: ${filePath}\n${content}`);
        }
        if (parts.length > 0) {
          fullSource = parts.join('\n\n');
        }
      } catch {
        files.set('Contract.sol', fullSource);
      }
    } else {
      files.set('Contract.sol', fullSource);
    }

    let proxyImplementation: `0x${string}` | undefined;
    if (item.Implementation && item.Implementation.startsWith('0x') && item.Implementation.length === 42) {
      proxyImplementation = item.Implementation as `0x${string}`;
    }

    return {
      contractName: item.ContractName || 'UnknownContract',
      sourceCode: fullSource,
      files,
      abiJson: item.ABI,
      compilerVersion: item.CompilerVersion || '',
      constructorArguments: item.ConstructorArguments || '',
      proxyImplementation,
    };
  }

  private async fetchFromSourcify(address: string): Promise<VerifiedContractData | null> {
    try {
      const url = `https://sourcify.dev/server/files/any/${this.chainId}/${address}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
      });

      if (!res.ok) return null;
      const data = (await res.json()) as any;
      if (!data || !Array.isArray(data.files) || data.files.length === 0) {
        return null;
      }

      const files = new Map<string, string>();
      const parts: string[] = [];
      let abiJson = '[]';
      let contractName = 'SourcifyVerified';
      let compilerVersion = '';

      for (const file of data.files) {
        if (file.name === 'metadata.json') {
          try {
            const meta = JSON.parse(file.content);
            if (meta.output?.abi) {
              abiJson = JSON.stringify(meta.output.abi);
            }
            if (meta.compiler?.version) {
              compilerVersion = meta.compiler.version;
            }
            if (meta.settings?.compilationTarget) {
              const target = Object.values(meta.settings.compilationTarget)[0];
              if (target && typeof target === 'string') {
                contractName = target;
              }
            }
          } catch {
            // Ignore metadata parse error
          }
        } else {
          files.set(file.name, file.content);
          parts.push(`// File: ${file.name}\n${file.content}`);
        }
      }

      const sourceCode = parts.join('\n\n');
      return {
        contractName,
        sourceCode,
        files,
        abiJson,
        compilerVersion,
        constructorArguments: '',
      };
    } catch {
      return null;
    }
  }
}

import { ConfidenceLevel } from './gates.js';

export interface AppConfig {
  chainId: number;
  registryAddress: `0x${string}`;
  registryNamePatterns: string[];
  mintFnPatterns: string[];
  requireVerified: boolean;
  requireBep20: boolean;
  minConfidence: ConfidenceLevel;
  recheckScheduleMinutes: number[];
  rpcUrls: string[];
  bscscanApiKey: string;
  bscscanApiUrl: string;
  wallets: {
    registered: `0x${string}`;
    unregistered: `0x${string}`;
  };
  notify: {
    telegramBotToken: string;
    telegramChatId: string;
    discordWebhookUrl: string;
    consoleOutput: boolean;
  };
  discovery: {
    scanBlocks: boolean;
    watchRegistryEvents: boolean;
    watchMintTransfers: boolean;
    pollIntervalMs: number;
    blockBatchSize: number;
  };
  storage: {
    dbPath: string;
  };
}

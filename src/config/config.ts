import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import YAML from 'yaml';
import { z } from 'zod';
import { getAddress, isAddress } from 'viem';
import { AppConfig } from '../types/config.js';

dotenv.config();

const configSchema = z.object({
  chain_id: z.number().default(56),
  registry_address: z.string().refine((val) => isAddress(val), {
    message: 'Invalid registry EVM address',
  }),
  registry_name_patterns: z.array(z.string()).default([
    'IAgentIdRegistry',
    'IAgentID',
    'IAgentRegistry',
    'AgentIdRegistry',
  ]),
  mint_fn_patterns: z.array(z.string()).default([
    'mint',
    'mintFree',
    'freeMint',
    'publicMint',
    'claim',
    'claimFree',
    'safeMint',
    'mintTo',
  ]),
  require_verified: z.boolean().default(true),
  require_bep20: z.boolean().default(true),
  min_confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  recheck_schedule_minutes: z.array(z.number()).default([1, 5, 15, 60]),
  rpc_urls: z.array(z.string()).min(1).default(['https://bsc-rpc.publicnode.com']),
  bscscan_api_key: z.string().default(''),
  bscscan_api_url: z.string().default('https://api.etherscan.io/v2/api'),
  wallets: z.object({
    registered: z.string().default('0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F'),
    unregistered: z.string().default('0x000000000000000000000000000000000000dEaD'),
  }),
  notify: z.object({
    telegram_bot_token: z.string().default(''),
    telegram_chat_id: z.string().default(''),
    discord_webhook_url: z.string().default(''),
    console_output: z.boolean().default(true),
  }),
  discovery: z.object({
    scan_blocks: z.boolean().default(true),
    watch_registry_events: z.boolean().default(true),
    watch_mint_transfers: z.boolean().default(true),
    poll_interval_ms: z.number().default(3000),
    block_batch_size: z.number().default(5),
  }),
  storage: z.object({
    db_path: z.string().default('./data/screener.db'),
  }),
});

function interpolateEnvVars(content: string): string {
  return content.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (_, varName) => {
    return process.env[varName] || '';
  });
}

export function loadConfig(configPath = 'config.yaml'): AppConfig {
  let rawConfig: Record<string, any> = {};

  if (fs.existsSync(configPath)) {
    const fileContent = fs.readFileSync(configPath, 'utf8');
    const interpolated = interpolateEnvVars(fileContent);
    rawConfig = YAML.parse(interpolated) || {};
  }

  // CLI or ENV overrides
  if (process.env.BSC_RPC_URL) {
    rawConfig.rpc_urls = [process.env.BSC_RPC_URL, ...(rawConfig.rpc_urls || [])];
  }
  if (process.env.BSCSCAN_API_KEY) {
    rawConfig.bscscan_api_key = process.env.BSCSCAN_API_KEY;
  }
  if (process.env.TG_TOKEN) {
    rawConfig.notify = { ...(rawConfig.notify || {}), telegram_bot_token: process.env.TG_TOKEN };
  }
  if (process.env.TG_CHAT) {
    rawConfig.notify = { ...(rawConfig.notify || {}), telegram_chat_id: process.env.TG_CHAT };
  }
  if (process.env.DISCORD_WEBHOOK_URL) {
    rawConfig.notify = { ...(rawConfig.notify || {}), discord_webhook_url: process.env.DISCORD_WEBHOOK_URL };
  }

  const parsed = configSchema.parse(rawConfig);

  return {
    chainId: parsed.chain_id,
    registryAddress: getAddress(parsed.registry_address),
    registryNamePatterns: parsed.registry_name_patterns,
    mintFnPatterns: parsed.mint_fn_patterns,
    requireVerified: parsed.require_verified,
    requireBep20: parsed.require_bep20,
    minConfidence: parsed.min_confidence,
    recheckScheduleMinutes: parsed.recheck_schedule_minutes,
    rpcUrls: parsed.rpc_urls,
    bscscanApiKey: parsed.bscscan_api_key,
    bscscanApiUrl: parsed.bscscan_api_url,
    wallets: {
      registered: getAddress(parsed.wallets.registered),
      unregistered: getAddress(parsed.wallets.unregistered),
    },
    notify: {
      telegramBotToken: parsed.notify.telegram_bot_token,
      telegramChatId: parsed.notify.telegram_chat_id,
      discordWebhookUrl: parsed.notify.discord_webhook_url,
      consoleOutput: parsed.notify.console_output,
    },
    discovery: {
      scanBlocks: parsed.discovery.scan_blocks,
      watchRegistryEvents: parsed.discovery.watch_registry_events,
      watchMintTransfers: parsed.discovery.watch_mint_transfers,
      pollIntervalMs: parsed.discovery.poll_interval_ms,
      blockBatchSize: parsed.discovery.block_batch_size,
    },
    storage: {
      dbPath: parsed.storage.db_path,
    },
  };
}

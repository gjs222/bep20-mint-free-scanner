import { Command } from 'commander';
import { isAddress, getAddress } from 'viem';
import { loadConfig } from './config/config.js';
import { ScreenerDatabase } from './storage/db.js';
import { RpcManager } from './rpc/client.js';
import { BscScanClient } from './rpc/bscscan.js';
import { ScreeningPipeline } from './gates/pipeline.js';
import { TelegramNotifier } from './notifier/telegram.js';
import { DiscordNotifier } from './notifier/discord.js';
import { ConsoleReporter } from './notifier/console.js';
import { CandidateQueueManager } from './discovery/queue.js';
import { BlockScanner } from './discovery/blockScanner.js';
import { RegistryWatcher } from './discovery/registryWatcher.js';
import { MintTransferWatcher } from './discovery/mintWatcher.js';

const program = new Command();

program
  .name('bsc-agentid-screener')
  .description('BSC Mint / MintFree Screener (BEP20 + AgentID Registry Gated)')
  .version('1.0.0');

// Helper to initialize context
function initContext(configPath = 'config.yaml') {
  const config = loadConfig(configPath);
  const db = new ScreenerDatabase(config.storage.dbPath);
  const rpc = new RpcManager(config.rpcUrls);
  const explorer = new BscScanClient(
    config.bscscanApiKey,
    config.bscscanApiUrl,
    config.chainId
  );
  const pipeline = new ScreeningPipeline(config, db, rpc, explorer);
  const telegram = new TelegramNotifier(
    config.notify.telegramBotToken,
    config.notify.telegramChatId
  );
  const discord = new DiscordNotifier(config.notify.discordWebhookUrl);
  const queue = new CandidateQueueManager(config, db, pipeline, telegram, discord);

  return { config, db, rpc, explorer, pipeline, telegram, discord, queue };
}

// ----------------------------------------------------------------------
// Command: screen <address>
// ----------------------------------------------------------------------
program
  .command('screen')
  .description('Screen a single BEP20 contract address through gates G0-G6')
  .argument('<address>', 'Contract address to screen')
  .option('-c, --config <path>', 'Path to config.yaml', 'config.yaml')
  .action(async (rawAddress: string, options: { config: string }) => {
    if (!isAddress(rawAddress)) {
      console.error(`Invalid EVM address: ${rawAddress}`);
      process.exit(1);
    }

    const { pipeline } = initContext(options.config);
    const address = getAddress(rawAddress);

    console.log(`Starting screening for contract: ${address}...`);
    const result = await pipeline.evaluate(address, 'MANUAL');
    ConsoleReporter.printEvaluation(result);
  });

// ----------------------------------------------------------------------
// Command: scan
// ----------------------------------------------------------------------
program
  .command('scan')
  .description('Start live scanning for new BSC contracts, registry events, and mints')
  .option('-c, --config <path>', 'Path to config.yaml', 'config.yaml')
  .action(async (options: { config: string }) => {
    const { config, rpc, queue } = initContext(options.config);

    console.log('🚀 Starting BSC AgentID Mint Screener in live mode...');
    console.log(`🎯 Canonical Registry Target: ${config.registryAddress}`);
    console.log(`📡 Connected RPCs: ${config.rpcUrls.join(', ')}`);
    console.log(`⚙️ Minimum Confidence: ${config.minConfidence}`);
    console.log(`💾 Database: ${config.storage.dbPath}\n`);

    const blockScanner = new BlockScanner(rpc, config.discovery.blockBatchSize);
    const registryWatcher = new RegistryWatcher(rpc, config.registryAddress);
    const mintWatcher = new MintTransferWatcher(rpc);

    const onCandidateFound = (address: `0x${string}`, source: any, blockNumber: number) => {
      const enqueued = queue.enqueue(address, source, blockNumber);
      if (enqueued) {
        console.log(`[Discovery] ${source} found new candidate: ${address} (block ${blockNumber})`);
      }
    };

    // Main discovery loop
    const pollInterval = config.discovery.pollIntervalMs;
    setInterval(async () => {
      if (config.discovery.scanBlocks) {
        await blockScanner.scanNewBlocks(onCandidateFound).catch(() => {});
      }
      if (config.discovery.watchRegistryEvents) {
        await registryWatcher.pollInteractions(onCandidateFound).catch(() => {});
      }
      if (config.discovery.watchMintTransfers) {
        await mintWatcher.pollMintTransfers(onCandidateFound).catch(() => {});
      }
    }, pollInterval);

    // Periodic recheck loop for unverified contracts (every 30s)
    setInterval(async () => {
      await queue.processRechecks().catch(() => {});
    }, 30_000);

    // Keep process alive
    await new Promise(() => {});
  });

// ----------------------------------------------------------------------
// Command: recheck
// ----------------------------------------------------------------------
program
  .command('recheck')
  .description('Process scheduled rechecks for newly discovered unverified contracts')
  .option('-c, --config <path>', 'Path to config.yaml', 'config.yaml')
  .action(async (options: { config: string }) => {
    const { queue } = initContext(options.config);
    console.log('Processing unverified recheck queue...');
    await queue.processRechecks();
    console.log('Recheck queue processing completed.');
  });

// ----------------------------------------------------------------------
// Command: report
// ----------------------------------------------------------------------
program
  .command('report')
  .description('Display table of all qualified candidates stored in database')
  .option('-c, --config <path>', 'Path to config.yaml', 'config.yaml')
  .action(async (options: { config: string }) => {
    const { db } = initContext(options.config);
    const passed = db.listPassedCandidates();
    ConsoleReporter.printCandidateTable(passed);
  });

program.parse(process.argv);

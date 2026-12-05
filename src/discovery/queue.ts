import { ScreenerDatabase } from '../storage/db.js';
import { ScreeningPipeline } from '../gates/pipeline.js';
import { TelegramNotifier } from '../notifier/telegram.js';
import { DiscordNotifier } from '../notifier/discord.js';
import { ConsoleReporter } from '../notifier/console.js';
import { AppConfig } from '../types/config.js';
import { Candidate, DiscoverySource } from '../types/candidate.js';

export class CandidateQueueManager {
  private config: AppConfig;
  private db: ScreenerDatabase;
  private pipeline: ScreeningPipeline;
  private telegram: TelegramNotifier;
  private discord: DiscordNotifier;
  private evaluatedAddresses = new Set<string>();
  private activeJobs = 0;
  private maxConcurrency = 2;
  private queue: Array<{
    address: `0x${string}`;
    source: DiscoverySource;
    blockNumber?: number;
  }> = [];

  constructor(
    config: AppConfig,
    db: ScreenerDatabase,
    pipeline: ScreeningPipeline,
    telegram: TelegramNotifier,
    discord: DiscordNotifier
  ) {
    this.config = config;
    this.db = db;
    this.pipeline = pipeline;
    this.telegram = telegram;
    this.discord = discord;
  }

  public enqueue(address: `0x${string}`, source: DiscoverySource, blockNumber?: number): boolean {
    const lower = address.toLowerCase();

    // In-memory deduplication
    if (this.evaluatedAddresses.has(lower)) {
      return false;
    }

    // Check if already in queue
    if (this.queue.some((q) => q.address.toLowerCase() === lower)) {
      return false;
    }

    // Check if previously dropped (EOA, not BEP20, or no Agent ID)
    const existing = this.db.getCandidate(lower);
    if (existing && existing.status === 'DROPPED' && existing.lastGate !== 'G3_VERIFIED') {
      this.evaluatedAddresses.add(lower);
      return false;
    }

    this.queue.push({ address, source, blockNumber });
    this.processNext();
    return true;
  }

  private async processNext(): Promise<void> {
    if (this.activeJobs >= this.maxConcurrency || this.queue.length === 0) {
      return;
    }

    const job = this.queue.shift();
    if (!job) return;

    this.activeJobs++;
    this.evaluatedAddresses.add(job.address.toLowerCase());

    try {
      const existing = this.db.getCandidate(job.address);
      const res = await this.pipeline.evaluate(job.address, job.source, job.blockNumber);

      if (this.config.notify.consoleOutput) {
        ConsoleReporter.printEvaluation(res);
      }

      // Check if newly passed or status changed from INACTIVE to PASSED
      const isStatusChange = existing?.status === 'INACTIVE' && res.candidate.status === 'PASSED';
      const isNewPassed = (!existing || existing.status === 'PENDING') && res.candidate.status === 'PASSED';

      if (isNewPassed || isStatusChange) {
        if (this.telegram.isConfigured()) {
          await this.telegram.notify(res.candidate, isStatusChange);
        }
        if (this.discord.isConfigured()) {
          await this.discord.notify(res.candidate);
        }
      }
    } catch (err: any) {
      console.error(`Error processing address ${job.address}: ${err.message}`);
    } finally {
      this.activeJobs--;
      this.processNext();
    }
  }

  public async processRechecks(): Promise<void> {
    const dueItems = this.db.getDueRechecks(10);
    const schedule = this.config.recheckScheduleMinutes;

    for (const item of dueItems) {
      try {
        const res = await this.pipeline.evaluate(
          item.address,
          item.discoverySource,
          item.createdBlock
        );

        if (res.candidate.isVerified) {
          // Successfully verified! Remove from recheck queue
          this.db.removeRecheck(item.address);
          if (res.candidate.status === 'PASSED') {
            await this.telegram.notify(res.candidate);
            await this.discord.notify(res.candidate);
          }
        } else {
          // Still unverified. Check next attempt
          const nextAttempt = item.attempt + 1;
          if (nextAttempt <= schedule.length) {
            const delayMinutes = schedule[nextAttempt - 1];
            const nextCheckAt = Date.now() + delayMinutes * 60 * 1000;
            this.db.enqueueRecheck({
              ...item,
              attempt: nextAttempt,
              nextCheckAt,
            });
          } else {
            // Reached maximum attempts, remove from queue
            this.db.removeRecheck(item.address);
          }
        }
      } catch (err: any) {
        console.error(`Recheck failed for ${item.address}: ${err.message}`);
      }
    }
  }

  public getQueueLength(): number {
    return this.queue.length;
  }
}

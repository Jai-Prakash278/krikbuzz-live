import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SimulatorConfig } from '../../config/simulator.config';
import { DemoMatchInitializerService } from '../matches/demo-match-initializer.service';
import { DEMO_MATCH_ID } from '../matches/demo-squads.data';
import { DeliveryProcessorService } from './delivery-processor.service';

/**
 * Single-instance automatic cricket simulator scheduler.
 *
 * Scaling note: Distributed leader election is outside the current single-instance
 * free-tier architecture. When running multiple backend replicas in the future,
 * gate scheduler ownership with a leader lock (e.g., PostgreSQL advisory session lock).
 */
@Injectable()
export class SimulatorSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SimulatorSchedulerService.name);
  private intervalHandle: NodeJS.Timeout | null = null;
  private isTickRunning = false;
  private activeTickPromise: Promise<void> | null = null;
  private isShuttingDown = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly demoInitializer: DemoMatchInitializerService,
    private readonly deliveryProcessor: DeliveryProcessorService,
  ) {}

  async onModuleInit(): Promise<void> {
    const simConfig = this.configService.getOrThrow<SimulatorConfig>('simulator');
    if (!simConfig.enabled) {
      this.logger.log('Automatic cricket simulator is disabled');
      return;
    }

    // Ensure demo match exists before starting automatic deliveries
    await this.demoInitializer.ensureInitialized();
    this.start(simConfig.intervalMs);
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    this.stop();
    if (this.activeTickPromise) {
      await this.activeTickPromise;
    }
  }

  start(intervalMs: number): void {
    if (this.intervalHandle) {
      return;
    }

    this.logger.log(
      `Starting automatic simulator for match '${DEMO_MATCH_ID}' every ${intervalMs}ms`,
    );

    this.intervalHandle = setInterval(() => {
      void this.runTick();
    }, intervalMs);
  }

  stop(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
      this.logger.log('Automatic cricket simulator stopped');
    }
  }

  /**
   * Executes one scheduled simulation tick with overlap protection.
   * Safe to invoke directly in deterministic unit tests with fake timers.
   */
  async runTick(): Promise<void> {
    if (this.isTickRunning || this.isShuttingDown) {
      return;
    }

    this.isTickRunning = true;
    this.activeTickPromise = (async () => {
      try {
        await this.deliveryProcessor.processNextDelivery(DEMO_MATCH_ID);
      } catch (error: unknown) {
        this.logger.error(
          `Simulator tick failed for match '${DEMO_MATCH_ID}': ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      } finally {
        this.isTickRunning = false;
        this.activeTickPromise = null;
      }
    })();

    return this.activeTickPromise;
  }

  isRunning(): boolean {
    return this.intervalHandle !== null;
  }
}

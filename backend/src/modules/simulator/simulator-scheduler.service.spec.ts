import { ConfigService } from '@nestjs/config';
import { DemoMatchInitializerService } from '../matches/demo-match-initializer.service';
import { DeliveryProcessorService } from './delivery-processor.service';
import { SimulatorSchedulerService } from './simulator-scheduler.service';

describe('SimulatorSchedulerService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('prevents overlapping ticks and clears interval on destroy', async () => {
    let resolveDelivery!: () => void;
    const pendingDelivery = new Promise<void>((resolve) => {
      resolveDelivery = resolve;
    });

    const processNextDelivery = jest.fn().mockImplementation(() => pendingDelivery);
    const ensureInitialized = jest.fn().mockResolvedValue(undefined);
    const configService = {
      getOrThrow: () => ({ enabled: true, demoInitEnabled: true, intervalMs: 3000 }),
    } as unknown as ConfigService;

    const scheduler = new SimulatorSchedulerService(
      configService,
      { ensureInitialized } as unknown as DemoMatchInitializerService,
      { processNextDelivery } as unknown as DeliveryProcessorService,
    );

    await scheduler.onModuleInit();
    expect(ensureInitialized).toHaveBeenCalledTimes(1);
    expect(scheduler.isRunning()).toBe(true);

    // Trigger first tick, leave it hanging while two more intervals fire
    jest.advanceTimersByTime(3000);
    jest.advanceTimersByTime(3000);
    jest.advanceTimersByTime(3000);
    expect(processNextDelivery).toHaveBeenCalledTimes(1);

    resolveDelivery();
    await scheduler.onModuleDestroy();
    expect(scheduler.isRunning()).toBe(false);
  });

  it('does not start when simulator is disabled (test environment)', async () => {
    const ensureInitialized = jest.fn();
    const processNextDelivery = jest.fn();
    const configService = {
      getOrThrow: () => ({ enabled: false, demoInitEnabled: false, intervalMs: 3000 }),
    } as unknown as ConfigService;

    const scheduler = new SimulatorSchedulerService(
      configService,
      { ensureInitialized } as unknown as DemoMatchInitializerService,
      { processNextDelivery } as unknown as DeliveryProcessorService,
    );

    await scheduler.onModuleInit();
    expect(scheduler.isRunning()).toBe(false);
    expect(ensureInitialized).not.toHaveBeenCalled();
    expect(processNextDelivery).not.toHaveBeenCalled();
  });
});

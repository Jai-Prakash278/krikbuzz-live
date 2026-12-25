import { registerAs } from '@nestjs/config';

export interface SimulatorConfig {
  enabled: boolean;
  demoInitEnabled: boolean;
  intervalMs: number;
}

function parseBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw === '') {
    return defaultValue;
  }
  return raw.toLowerCase() === 'true' || raw === '1';
}

export default registerAs('simulator', (): SimulatorConfig => {
  const isTest = process.env.NODE_ENV === 'test';
  return {
    enabled: parseBool(process.env.SIMULATOR_ENABLED, !isTest),
    demoInitEnabled: parseBool(process.env.DEMO_INIT_ENABLED, !isTest),
    intervalMs: Number(process.env.SIMULATOR_INTERVAL_MS ?? 3000),
  };
});

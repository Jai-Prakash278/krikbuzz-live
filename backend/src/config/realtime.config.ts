import { registerAs } from '@nestjs/config';

export interface RealtimeConfig {
  heartbeatIntervalMs: number;
  maxConnections: number;
  maxPayloadBytes: number;
  maxBufferedBytes: number;
  replayBatchSize: number;
}

export default registerAs('realtime', (): RealtimeConfig => ({
  heartbeatIntervalMs: Number(process.env.WS_HEARTBEAT_INTERVAL_MS ?? 30000),
  maxConnections: Number(process.env.WS_MAX_CONNECTIONS ?? 200),
  maxPayloadBytes: Number(process.env.WS_MAX_PAYLOAD_BYTES ?? 4096),
  maxBufferedBytes: Number(process.env.WS_MAX_BUFFERED_BYTES ?? 1048576),
  replayBatchSize: Number(process.env.WS_REPLAY_BATCH_SIZE ?? 200),
}));

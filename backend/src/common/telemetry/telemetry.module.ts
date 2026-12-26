import { Global, Module } from '@nestjs/common';
import { PerfDiagnosticsService } from './perf-diagnostics.service';

@Global()
@Module({
  providers: [PerfDiagnosticsService],
  exports: [PerfDiagnosticsService],
})
export class TelemetryModule {}

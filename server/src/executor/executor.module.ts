import { Module } from '@nestjs/common';
import { ExecutorService } from './executor.service';
import { TaktExecutorService } from './takt-executor.service';

@Module({
  providers: [ExecutorService, TaktExecutorService],
  exports: [ExecutorService, TaktExecutorService],
})
export class ExecutorModule {}

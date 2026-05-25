import { Module } from '@nestjs/common';
import { ExecutorModule } from '../executor/executor.module';
import { ImplementGateway } from './implement.gateway';
import { ImplementService } from './implement.service';

@Module({
  imports: [ExecutorModule],
  providers: [ImplementGateway, ImplementService],
})
export class ImplementModule {}

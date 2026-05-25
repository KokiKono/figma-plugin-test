import { Module } from '@nestjs/common';
import { ImplementModule } from './implement/implement.module';
import { HealthController } from './health.controller';

@Module({
  imports: [ImplementModule],
  controllers: [HealthController],
})
export class AppModule {}

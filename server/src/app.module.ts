import { Module } from '@nestjs/common';
import { ImplementModule } from './implement/implement.module';
import { HealthController } from './health.controller';
import { DirectoriesController } from './directories/directories.controller';

@Module({
  imports: [ImplementModule],
  controllers: [HealthController, DirectoriesController],
})
export class AppModule {}

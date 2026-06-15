import { Module } from '@nestjs/common';
import { ImplementModule } from './implement/implement.module';
import { HealthController } from './health.controller';
import { DirectoriesController } from './directories/directories.controller';
import { PreviewController } from './preview/preview.controller';

@Module({
  imports: [ImplementModule],
  controllers: [HealthController, DirectoriesController, PreviewController],
})
export class AppModule {}

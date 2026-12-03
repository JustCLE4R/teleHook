import { Module } from '@nestjs/common';
import { TelegramModule } from '../telegram/telegram.module.js';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

@Module({
  imports: [TelegramModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}

import { Controller, Get, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from './prisma/prisma.service';

@SkipThrottle()
@Controller('health')
export class HealthController implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HealthController.name);
  private memTimer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.VITEST === 'true') return;
    this.memTimer = setInterval(() => {
      const m = process.memoryUsage();
      const rssMb = Math.round(m.rss / 1048576);
      if (rssMb >= 420) {
        this.logger.warn(
          `High memory usage detected: rss=${rssMb}MB heapUsed=${Math.round(m.heapUsed / 1048576)}MB heapTotal=${Math.round(m.heapTotal / 1048576)}MB`,
        );
      }
    }, 60_000);
    if (typeof this.memTimer.unref === 'function') {
      this.memTimer.unref();
    }
  }

  onModuleDestroy() {
    if (this.memTimer) {
      clearInterval(this.memTimer);
      this.memTimer = null;
    }
  }

  @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT 1`;
    const m = process.memoryUsage();
    return {
      status: 'ok',
      service: 'tekzow-api',
      timestamp: new Date().toISOString(),
      memory: {
        rssMb: Math.round(m.rss / 1048576),
        heapUsedMb: Math.round(m.heapUsed / 1048576),
        heapTotalMb: Math.round(m.heapTotal / 1048576),
        externalMb: Math.round(m.external / 1048576),
      },
    };
  }
}

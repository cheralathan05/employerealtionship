import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

for (const candidate of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(__dirname, '../../../.env'),
  path.resolve(__dirname, '../../../../.env'),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';

function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('tauri://')
  ) {
    return trimmed;
  }
  const isLocal = trimmed.startsWith('localhost') || trimmed.startsWith('127.0.0.1');
  return `${isLocal ? 'http' : 'https'}://${trimmed}`;
}

async function bootstrap() {
  if (process.env.NODE_ENV === 'production') {
    const missing = ['DATABASE_URL', 'JWT_ACCESS_SECRET'].filter(
      (k) => !process.env[k]?.trim(),
    );
    if (missing.length > 0) {
      Logger.error(
        `Missing required production environment variable(s): ${missing.join(', ')}`,
        'Bootstrap',
      );
      process.exit(1);
    }
  }

  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  const rawOrigins = [
    ...(process.env.CORS_ORIGINS ?? 'http://localhost:3000,http://localhost:1420').split(','),
    process.env.ADMIN_WEB_URL ?? '',
    process.env.RENDER_EXTERNAL_URL ?? '',
    'tauri://localhost',
    'http://tauri.localhost',
    'https://tauri.localhost',
  ];
  const allowedOrigins = Array.from(
    new Set(rawOrigins.map(normalizeOrigin).filter(Boolean)),
  );

  // Enable CORS before body parsing/helmet so OPTIONS preflight requests
  // respond immediately and are cached by browsers for 24h.
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || allowedOrigins.includes(origin) || origin.startsWith('http://localhost:')) {
        callback(null, true);
      } else {
        Logger.warn(`Blocked CORS origin: ${origin} (allowed: ${allowedOrigins.join(', ')})`, 'CORS');
        callback(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Client-Type',
      'X-Device-Credential',
      'X-Device-Id',
      'X-File-Name',
      'X-File-Mime',
      'X-Duration-Seconds',
    ],
    maxAge: 86400,
    optionsSuccessStatus: 204,
  });

  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.use(cookieParser());
  app.use(
    json({
      limit: '2mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(urlencoded({ extended: true, limit: '2mb' }));

  const port = Number(process.env.PORT?.trim() || process.env.API_PORT?.trim() || 4000);
  await app.listen(port, '0.0.0.0');
  Logger.log(`Tekzow API listening on port ${port} (/api)`, 'Bootstrap');
}

bootstrap();

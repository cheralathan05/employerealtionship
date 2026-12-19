import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

for (const candidate of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

import { PrismaClient, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main() {
  const orgName = process.env.ORGANIZATION_NAME ?? 'Tekzow';
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@tekzow.com').trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'TekzowAdmin!2026';
  const adminName = process.env.SEED_ADMIN_NAME ?? 'Tekzow Administrator';

  const organization = await prisma.organization.upsert({
    where: { slug: 'tekzow' },
    update: { name: orgName },
    create: {
      name: orgName,
      slug: 'tekzow',
    },
  });

  await prisma.organizationSettings.upsert({
    where: { organizationId: organization.id },
    update: {},
    create: {
      organizationId: organization.id,
      timezone: process.env.APP_TIMEZONE ?? 'Asia/Kolkata',
      defaultDailyTargetMinutes: Number(process.env.DEFAULT_DAILY_TARGET_MINUTES ?? 480),
      defaultWeeklyTargetMinutes: Number(process.env.DEFAULT_WEEKLY_TARGET_MINUTES ?? 2400),
      idleThresholdSeconds: Number(process.env.DEFAULT_IDLE_THRESHOLD_SECONDS ?? 300),
      activityBucketSeconds: Number(process.env.DEFAULT_ACTIVITY_BUCKET_SECONDS ?? 60),
      heartbeatIntervalSeconds: Number(process.env.DEFAULT_HEARTBEAT_INTERVAL_SECONDS ?? 30),
    },
  });

  const existingAdmin = await prisma.user.findUnique({
    where: { email: adminEmail },
  });

  if (!existingAdmin) {
    const passwordHash = await argon2.hash(adminPassword, {
      type: argon2.argon2id,
      memoryCost: 19456, // OWASP minimum (19 MiB) — prevents OOM spikes on 512 MB Render containers
      timeCost: 3,
      parallelism: 1,
    });

    await prisma.user.create({
      data: {
        organizationId: organization.id,
        email: adminEmail,
        fullName: adminName,
        passwordHash,
        role: UserRole.ADMIN,
        isActive: true,
      },
    });
    console.log(`Seeded initial administrator account: ${adminEmail}`);
  } else {
    console.log(`Administrator account already exists: ${adminEmail}`);
  }
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

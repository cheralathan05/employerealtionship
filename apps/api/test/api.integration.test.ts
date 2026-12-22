import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient, UserRole } from '@prisma/client';
import cookieParser from 'cookie-parser';
import * as crypto from 'crypto';
import * as http from 'http';
import { createRequire } from 'module';
import * as net from 'net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../dist/src/app.module.js';
import { hashPassword } from '../dist/src/common/crypto.js';

const nodeRequire = createRequire(import.meta.url);

/**
 * Minimal local RFC-5321 SMTP capture server for real Nodemailer delivery verification in tests.
 */
function startLocalSmtpCaptureServer() {
  const messages: Array<{ raw: string }> = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let currentMsg = '';
    socket.write('220 tekzow.test ESMTP ready\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            messages.push({ raw: currentMsg });
            currentMsg = '';
            socket.write('250 2.0.0 OK queued\r\n');
          } else {
            currentMsg += line + '\r\n';
          }
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-tekzow.test\r\n250 OK\r\n');
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  return new Promise<{ port: number; messages: Array<{ raw: string }>; close: () => Promise<void> }>(
    (resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as net.AddressInfo;
        resolve({
          port: addr.port,
          messages,
          close: () => new Promise((res) => server.close(() => res())),
        });
      });
    },
  );
}

describe('Tekzow Backend Integration & Security Suite (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let smtpServer: Awaited<ReturnType<typeof startLocalSmtpCaptureServer>>;

  let orgId: string;
  let adminCookie: string[];
  let emp1Id: string;
  let emp1Email = 'ananya@tekzow.com';
  let emp1Password = 'AnanyaPass!2026';
  let emp1Token: string;
  let emp1DeviceId: string;
  let emp1DeviceCred: string;

  let emp2Id: string;
  let emp2Email = 'rohan@tekzow.com';
  let emp2Password = 'RohanPass!2026';
  let emp2Token: string;

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.TEST_DATABASE_URL ??
      'postgresql://postgres@127.0.0.1:5433/tekzow_test?schema=public';
    process.env.JWT_ACCESS_SECRET = 'test_access_secret_at_least_32_characters_long';
    process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_at_least_32_characters_long';

    smtpServer = await startLocalSmtpCaptureServer();
    process.env.EMAIL_PROVIDER = 'smtp';
    process.env.RESEND_API_KEY = '';
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(smtpServer.port);
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = '';
    process.env.SMTP_PASS = '';
    process.env.EMAIL_FROM = 'Tekzow Test <no-reply@tekzow.com>';

    prisma = new PrismaClient();
    await prisma.$connect();

    // Clean test DB tables
    await prisma.chatMessageReceipt.deleteMany();
    await prisma.chatReaction.deleteMany();
    await prisma.chatAttachment.deleteMany();
    await prisma.chatMessage.deleteMany();
    await prisma.chatParticipant.deleteMany();
    await prisma.chatRoom.deleteMany();
    await prisma.scheduleExecutionEvent.deleteMany();
    await prisma.scheduleSlot.deleteMany();
    await prisma.workSchedule.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.sessionCorrection.deleteMany();
    await prisma.synchronizationBatch.deleteMany();
    await prisma.activityEvent.deleteMany();
    await prisma.break.deleteMany();
    await prisma.workSession.deleteMany();
    await prisma.monitoringAcknowledgement.deleteMany();
    await prisma.dailySummary.deleteMany();
    await prisma.device.deleteMany();
    await prisma.ownerProvisioningToken.deleteMany();
    await prisma.invitation.deleteMany();
    await prisma.passwordResetToken.deleteMany();
    await prisma.refreshSession.deleteMany();
    await prisma.user.deleteMany();
    await prisma.employee.deleteMany();
    await prisma.organizationSettings.deleteMany();
    await prisma.organization.deleteMany();

    const org = await prisma.organization.create({
      data: { name: 'Tekzow Test Org', slug: 'tekzow-test' },
    });
    orgId = org.id;
    await prisma.organizationSettings.create({
      data: { organizationId: org.id },
    });

    const adminHash = await hashPassword('AdminPass!2026');
    await prisma.user.create({
      data: {
        organizationId: org.id,
        email: 'admin@tekzow.com',
        fullName: 'Test Admin',
        passwordHash: adminHash,
        role: UserRole.ADMIN,
        isActive: true,
      },
    });

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    await smtpServer?.close();
  });

  it('authenticates administrator with HTTP-only cookies and rejects invalid credentials', async () => {
    const badRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@tekzow.com', password: 'WrongPassword1!' });
    expect(badRes.status).toBe(401);

    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@tekzow.com', password: 'AdminPass!2026', rememberMe: true });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('ADMIN');
    expect(loginRes.body.user.passwordHash).toBeUndefined();

    const rawCookies = loginRes.headers['set-cookie'];
    expect(rawCookies).toBeDefined();
    adminCookie = Array.isArray(rawCookies) ? rawCookies : [rawCookies];
    expect(adminCookie.some((c) => c.startsWith('tekzow_access='))).toBe(true);

    const meRes = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', adminCookie);
    expect(meRes.status).toBe(200);
    expect(meRes.body.email).toBe('admin@tekzow.com');
  });

  it('executes real invitation email delivery, one-time acceptance, and duplicate prevention', async () => {
    // 1. Temporarily clear SMTP_HOST to verify strict unconfigured error
    const prevHost = process.env.SMTP_HOST;
    process.env.SMTP_HOST = '';
    const failInvite = await request(app.getHttpServer())
      .post('/api/invitations')
      .set('Cookie', adminCookie)
      .send({
        fullName: 'Ananya Rao',
        email: emp1Email,
        employeeCode: 'TZ-101',
        department: 'Engineering',
        designation: 'Senior Engineer',
        joiningDate: '2026-12-01',
        dailyTargetMinutes: 480,
        weeklyTargetMinutes: 2400,
      });
    expect(failInvite.status).toBe(503);
    process.env.SMTP_HOST = prevHost;

    // 2. Send real invitation via SMTP
    const inviteRes = await request(app.getHttpServer())
      .post('/api/invitations')
      .set('Cookie', adminCookie)
      .send({
        fullName: 'Ananya Rao',
        email: emp1Email,
        employeeCode: 'TZ-101',
        department: 'Engineering',
        designation: 'Senior Engineer',
        joiningDate: '2026-12-01',
        dailyTargetMinutes: 480,
        weeklyTargetMinutes: 2400,
      });
    expect(inviteRes.status).toBe(201);
    expect(inviteRes.body.tokenHash).toBeUndefined();
    expect(smtpServer.messages.length).toBeGreaterThanOrEqual(1);

    const lastEmailRaw = smtpServer.messages[smtpServer.messages.length - 1].raw
      .replace(/=\r\n/g, '')
      .replace(/=3D/gi, '=');
    const match = lastEmailRaw.match(/token=([a-f0-9]{64})/i);
    expect(match).not.toBeNull();
    const rawToken = match![1];

    // 3. Verify token metadata
    const verifyRes = await request(app.getHttpServer()).get(`/api/invitations/verify?token=${rawToken}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.employeeCode).toBe('TZ-101');

    // 4. Accept invitation and set password
    const acceptRes = await request(app.getHttpServer())
      .post('/api/invitations/accept')
      .send({
        token: rawToken,
        password: emp1Password,
        confirmPassword: emp1Password,
      });
    expect(acceptRes.status).toBe(200);
    emp1Id = acceptRes.body.employee.id;

    // 5. Reusing token must fail (410 Gone)
    const reuseRes = await request(app.getHttpServer())
      .post('/api/invitations/accept')
      .send({
        token: rawToken,
        password: emp1Password,
        confirmPassword: emp1Password,
      });
    expect(reuseRes.status).toBe(410);
  });

  it('registers device, enforces tracking rules, deduplicates offline batches, and recovers open break', async () => {
    // Employee 1 signs in as desktop client
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Client-Type', 'desktop')
      .send({ email: emp1Email, password: emp1Password });
    expect(loginRes.status).toBe(200);
    emp1Token = loginRes.body.accessToken;

    // Register device
    const devRes = await request(app.getHttpServer())
      .post('/api/devices/register')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ deviceName: 'Ananya-Win11-Workstation', platform: 'windows', osVersion: '11.0' });
    expect(devRes.status).toBe(201);
    emp1DeviceId = devRes.body.device.id;
    emp1DeviceCred = devRes.body.deviceCredential;

    // Clock in
    const clockInRes = await request(app.getHttpServer())
      .post('/api/tracking/clock-in')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send({ deviceId: emp1DeviceId, monitoringAcknowledged: true });
    expect(clockInRes.status).toBe(200);
    const sessionId = clockInRes.body.id;

    // Duplicate clock-in blocked
    const dupClockIn = await request(app.getHttpServer())
      .post('/api/tracking/clock-in')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send({ deviceId: emp1DeviceId, monitoringAcknowledged: true });
    expect(dupClockIn.status).toBe(409);

    // Start break + duplicate break blocked + end break
    const brStart = await request(app.getHttpServer())
      .post('/api/tracking/break/start')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send({ sessionId, note: 'Coffee' });
    expect(brStart.status).toBe(200);

    const dupBr = await request(app.getHttpServer())
      .post('/api/tracking/break/start')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send({ sessionId });
    expect(dupBr.status).toBe(409);

    const brEnd = await request(app.getHttpServer())
      .post('/api/tracking/break/end')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send({ sessionId });
    expect(brEnd.status).toBe(200);

    // Submit activity batch twice -> idempotent deduplication
    const batchId = '11111111-1111-4111-8111-111111111111';
    const payload = {
      batches: [
        {
          batchId,
          sessionId,
          recordedAt: new Date().toISOString(),
          bucketSeconds: 60,
          keyboardCount: 145,
          mouseClickCount: 38,
          mouseMovementCount: 410,
          activeSeconds: 50,
          idleSeconds: 10,
          unclassifiedSeconds: 0,
        },
      ],
    };

    const sync1 = await request(app.getHttpServer())
      .post('/api/tracking/activity')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send(payload);
    expect(sync1.status).toBe(200);
    expect(sync1.body.acceptedCount).toBe(1);
    expect(sync1.body.duplicateCount).toBe(0);

    const sync2 = await request(app.getHttpServer())
      .post('/api/tracking/activity')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send(payload);
    expect(sync2.status).toBe(200);
    expect(sync2.body.acceptedCount).toBe(0);
    expect(sync2.body.duplicateCount).toBe(1);

    // Start second break and clock out with open break -> recovery policy closes break & flags session
    await request(app.getHttpServer())
      .post('/api/tracking/break/start')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send({ sessionId, note: 'Unfinished break' });

    const clockOutRes = await request(app.getHttpServer())
      .post('/api/tracking/clock-out')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send({ sessionId });
    expect(clockOutRes.status).toBe(200);
    expect(clockOutRes.body.status).toBe('COMPLETED');
    expect(clockOutRes.body.dataQualityFlags).toContain('OPEN_BREAK_RECOVERED');
    expect(clockOutRes.body.keyboardCount).toBe(145);

    // Verify dashboard overview & CSV/PDF reports reflect real DB record
    const overviewRes = await request(app.getHttpServer())
      .get('/api/dashboard/overview')
      .set('Cookie', adminCookie);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.kpis.totalEmployees).toBe(1);

    const previewRes = await request(app.getHttpServer())
      .get('/api/reports/preview?type=daily')
      .set('Cookie', adminCookie);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.reportId).toMatch(/^RPT-/);
    expect(previewRes.body.executiveSummary.totalEmployees).toBe(1);
    expect(previewRes.body.employeeDetails.length).toBe(1);

    const csvRes = await request(app.getHttpServer())
      .get('/api/reports/export/csv?type=daily')
      .set('Cookie', adminCookie);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('TZ-101');

    const excelRes = await request(app.getHttpServer())
      .get('/api/reports/export/excel?type=daily')
      .set('Cookie', adminCookie);
    expect(excelRes.status).toBe(200);
    expect(excelRes.headers['content-type']).toContain('application/vnd.ms-excel');
    expect(excelRes.text).toContain('<Workbook');
    expect(excelRes.text).toContain('TZ-101');

    const zipRes = await request(app.getHttpServer())
      .get('/api/reports/export/csv?type=daily&bundle=zip')
      .set('Cookie', adminCookie)
      .buffer(true)
      .parse((res, cb) => {
        const data: Buffer[] = [];
        res.on('data', (c: Buffer) => data.push(c));
        res.on('end', () => cb(null, Buffer.concat(data)));
      });
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers['content-type']).toContain('application/zip');
    expect(zipRes.body.subarray(0, 2).toString()).toBe('PK');
    expect(zipRes.body.toString('utf8')).toContain('01-executive-summary.csv');
    expect(zipRes.body.toString('utf8')).toContain('02-employee-summary.csv');

    const pdfRes = await request(app.getHttpServer())
      .get('/api/reports/export/pdf?type=daily')
      .set('Cookie', adminCookie)
      .buffer(true)
      .parse((res, cb) => {
        const data: Buffer[] = [];
        res.on('data', (c: Buffer) => data.push(c));
        res.on('end', () => cb(null, Buffer.concat(data)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['x-report-id']).toMatch(/^RPT-/);
    expect(pdfRes.body.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('enforces strict employee isolation, admin-only RBAC, and revoked device rejection', async () => {
    // Admin creates employee 2 directly
    const emp2Res = await request(app.getHttpServer())
      .post('/api/employees')
      .set('Cookie', adminCookie)
      .send({
        fullName: 'Rohan Mehta',
        email: emp2Email,
        employeeCode: 'TZ-102',
        department: 'Product',
        designation: 'Product Analyst',
        joiningDate: '2026-12-10',
        dailyTargetMinutes: 480,
        weeklyTargetMinutes: 2400,
        initialPassword: emp2Password,
      });
    expect(emp2Res.status).toBe(201);
    emp2Id = emp2Res.body.id;

    const emp2Login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Client-Type', 'desktop')
      .send({ email: emp2Email, password: emp2Password });
    expect(emp2Login.status).toBe(200);
    emp2Token = emp2Login.body.accessToken;

    // Employee 2 cannot access Employee 1's profile, analytics, or attendance
    const crossProfile = await request(app.getHttpServer())
      .get(`/api/employees/${emp1Id}`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(crossProfile.status).toBe(403);

    const crossAnalytics = await request(app.getHttpServer())
      .get(`/api/employees/${emp1Id}/analytics`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(crossAnalytics.status).toBe(403);

    const crossAttendance = await request(app.getHttpServer())
      .get(`/api/attendance/${emp1Id}`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(crossAttendance.status).toBe(403);

    // Employee 2 cannot call admin endpoints
    const adminOverview = await request(app.getHttpServer())
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(adminOverview.status).toBe(403);

    const auditLogs = await request(app.getHttpServer())
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(auditLogs.status).toBe(403);

    // Admin revokes Employee 1's device -> Employee 1 cannot clock in using revoked device
    const revokeRes = await request(app.getHttpServer())
      .post(`/api/devices/${emp1DeviceId}/revoke`)
      .set('Cookie', adminCookie);
    expect(revokeRes.status).toBe(200);

    const clockInRevoked = await request(app.getHttpServer())
      .post('/api/tracking/clock-in')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', emp1DeviceCred)
      .send({ deviceId: emp1DeviceId, monitoringAcknowledged: true });
    expect(clockInRevoked.status).toBe(401);

    // Admin deactivates Employee 2 -> Employee 2 token immediately rejected by JwtAuthGuard
    const deactRes = await request(app.getHttpServer())
      .patch(`/api/employees/${emp2Id}/status`)
      .set('Cookie', adminCookie)
      .send({ status: 'INACTIVE', reason: 'Offboarded' });
    expect(deactRes.status).toBe(200);

    const emp2AfterDeact = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${emp2Token}`);
    expect([401, 403]).toContain(emp2AfterDeact.status);
  });

  it('supports password reset token lifecycle, session corrections, and rejects invalid/SQLi payloads', async () => {
    // Forgot password sends real email
    const forgotRes = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: emp1Email });
    expect(forgotRes.status).toBe(200);

    const lastEmailRaw = smtpServer.messages[smtpServer.messages.length - 1].raw
      .replace(/=\r\n/g, '')
      .replace(/=3D/gi, '=');
    const match = lastEmailRaw.match(/token=([a-f0-9]{64})/i);
    expect(match).not.toBeNull();
    const resetToken = match![1];

    const newPwd = 'AnanyaNew!2026';
    const resetRes = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({ token: resetToken, newPassword: newPwd });
    expect(resetRes.status).toBe(200);

    // Reusing reset token fails
    const resetReuse = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({ token: resetToken, newPassword: 'AnotherPass!2026' });
    expect(resetReuse.status).toBe(400);

    // Login with new password succeeds
    const loginNew = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: emp1Email, password: newPwd });
    expect(loginNew.status).toBe(200);

    // SQLi / invalid UUID in route parameter returns clean 400 instead of 500
    const sqliRes = await request(app.getHttpServer())
      .get("/api/employees/' OR '1'='1")
      .set('Cookie', adminCookie);
    expect(sqliRes.status).toBe(400);

    // Admin session correction requires reason and preserves original timestamps
    const sessionsRes = await request(app.getHttpServer())
      .get(`/api/sessions?employeeId=${emp1Id}`)
      .set('Cookie', adminCookie);
    expect(sessionsRes.status).toBe(200);
    const session = sessionsRes.body.items[0];
    expect(session).toBeDefined();

    const corrRes = await request(app.getHttpServer())
      .post(`/api/sessions/${session.id}/correction`)
      .set('Cookie', adminCookie)
      .send({
        clockInAt: new Date(new Date(session.clockInAt).getTime() - 600_000).toISOString(),
        clockOutAt: session.clockOutAt,
        breakMinutes: 5,
        reason: 'Verified desk start 10 minutes prior to agent sync',
      });
    expect(corrRes.status).toBe(200);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/sessions/${session.id}`)
      .set('Cookie', adminCookie);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.corrections.length).toBe(1);
    expect(detailRes.body.corrections[0].originalClockInAt).toBe(session.clockInAt);

    // Data Quality Center: open break recovery from Test 3 generated an OPEN_BREAK_RECOVERED issue
    await request(app.getHttpServer())
      .post('/api/data-quality/scan')
      .set('Cookie', adminCookie);

    const dqListRes = await request(app.getHttpServer())
      .get('/api/data-quality/issues?status=OPEN')
      .set('Cookie', adminCookie);
    expect(dqListRes.status).toBe(200);
    expect(dqListRes.body.items.length).toBeGreaterThanOrEqual(1);

    const issueId = dqListRes.body.items[0].id;
    const resolveRes = await request(app.getHttpServer())
      .post(`/api/data-quality/issues/${issueId}/resolve`)
      .set('Cookie', adminCookie)
      .send({
        status: 'RESOLVED',
        resolutionNote: 'Reviewed break end timestamp with employee.',
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.status).toBe('RESOLVED');

    // Reports: data-quality and attendance endpoints
    const dqReportRes = await request(app.getHttpServer())
      .get('/api/reports/data-quality')
      .set('Cookie', adminCookie);
    expect(dqReportRes.status).toBe(200);
  });

  it('provides complete employee portal self-service endpoints with strict RBAC and isolation', async () => {
    // Admin tokens cannot call employee-only portal endpoints
    const adminOnEmpDash = await request(app.getHttpServer())
      .get('/api/employee/dashboard')
      .set('Cookie', adminCookie);
    expect(adminOnEmpDash.status).toBe(403);

    // Re-register active workstation before completing onboarding (previous device was revoked in RBAC test)
    const replacementDevRes = await request(app.getHttpServer())
      .post('/api/devices/register')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        deviceName: 'Ananya-Workstation-2',
        platform: 'windows',
        osVersion: 'Windows 11',
        appVersion: '1.0.0',
      });
    expect(replacementDevRes.status).toBe(201);
    const repDevId = replacementDevRes.body.device.id;
    const repDevCred = replacementDevRes.body.deviceCredential;

    // GET /api/devices/me returns employee devices without secret credential
    const myDevicesRes = await request(app.getHttpServer())
      .get('/api/devices/me')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(myDevicesRes.status).toBe(200);
    expect(Array.isArray(myDevicesRes.body)).toBe(true);
    expect(JSON.stringify(myDevicesRes.body)).not.toContain(repDevCred);

    // Onboarding state & completion workflow
    const obRes = await request(app.getHttpServer())
      .get('/api/employee/onboarding')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(obRes.status).toBe(200);
    expect(obRes.body.employee.employeeCode).toBe('TZ-101');

    const ackRes = await request(app.getHttpServer())
      .post('/api/employee/monitoring-acknowledgement')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ version: '1.0' });
    expect(ackRes.status).toBe(200);

    const obCompleteRes = await request(app.getHttpServer())
      .post('/api/employee/onboarding/complete')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(obCompleteRes.status).toBe(200);
    expect(obCompleteRes.body.completed).toBe(true);

    // Permitted phone update vs protected fields rejection (strict schema strips/rejects)
    const patchPhoneRes = await request(app.getHttpServer())
      .patch('/api/employee/me')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ phone: '+91-9876543210' });
    expect(patchPhoneRes.status).toBe(200);
    expect(patchPhoneRes.body.phone).toBe('+91-9876543210');

    // Employee dashboard, attendance, sessions, analytics, privacy, notifications
    const dashRes = await request(app.getHttpServer())
      .get('/api/employee/dashboard')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.employee.phone).toBe('+91-9876543210');

    const attRes = await request(app.getHttpServer())
      .get('/api/employee/attendance')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(attRes.status).toBe(200);
    expect(Array.isArray(attRes.body.days)).toBe(true);

    const sessListRes = await request(app.getHttpServer())
      .get('/api/employee/sessions')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sessListRes.status).toBe(200);
    expect(sessListRes.body.items.length).toBeGreaterThanOrEqual(1);

    const sessDetailRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${sessListRes.body.items[0].id}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sessDetailRes.status).toBe(200);
    expect(sessDetailRes.body.readableRef).toMatch(/^SES-/);
    expect(sessDetailRes.body.calculations).toBeDefined();
    expect(sessDetailRes.body.aggregates).toBeDefined();

    const analyticsRes = await request(app.getHttpServer())
      .get('/api/employee/analytics/daily')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.totals).toBeDefined();

    const privacyRes = await request(app.getHttpServer())
      .get('/api/employee/privacy')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(privacyRes.status).toBe(200);
    expect(privacyRes.body.monitoringAcknowledgedAt).not.toBeNull();

    const notifRes = await request(app.getHttpServer())
      .get('/api/employee/notifications')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(notifRes.status).toBe(200);

    // Employee settings update & persistence
    const settingsRes = await request(app.getHttpServer())
      .patch('/api/employee/settings')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ preferredTheme: 'light', notifyOnCorrectionDecision: false });
    expect(settingsRes.status).toBe(200);
    expect(settingsRes.body.preferredTheme).toBe('light');

    // Support request persistence
    const supportCreateRes = await request(app.getHttpServer())
      .post('/api/employee/support')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        category: 'OFFLINE_SYNC',
        subject: 'Offline batch retry diagnostic test',
        description: 'Testing persistent support request submission from employee portal.',
      });
    expect(supportCreateRes.status).toBe(201);
    expect(supportCreateRes.body.status).toBe('OPEN');

    const supportListRes = await request(app.getHttpServer())
      .get('/api/employee/support')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(supportListRes.status).toBe(200);
    expect(supportListRes.body.requests.length).toBe(1);

    // Additional self-service aliases & employee CSV/JSON report endpoints
    const analyticsDefaultRes = await request(app.getHttpServer())
      .get('/api/employee/analytics?period=weekly')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(analyticsDefaultRes.status).toBe(200);

    const privacyAckAliasRes = await request(app.getHttpServer())
      .post('/api/employee/privacy/acknowledgement')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ version: '1.0' });
    expect(privacyAckAliasRes.status).toBe(200);

    const empReportJsonRes = await request(app.getHttpServer())
      .get('/api/employee/reports')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empReportJsonRes.status).toBe(200);
    expect(Array.isArray(empReportJsonRes.body.days)).toBe(true);
    expect(typeof empReportJsonRes.body.summary.totalNetMinutes).toBe('number');
    expect(typeof empReportJsonRes.body.summary.presentDays).toBe('number');
    expect(typeof empReportJsonRes.body.summary.totalActiveMinutes).toBe('number');
    expect(typeof empReportJsonRes.body.summary.totalIdleMinutes).toBe('number');
    expect(typeof empReportJsonRes.body.summary.totalUnclassifiedMinutes).toBe('number');
    expect(Number.isFinite(empReportJsonRes.body.summary.avgCompletionPct)).toBe(true);
    expect(typeof empReportJsonRes.body.analyticsTotals.keyboardCount).toBe('number');
    expect(typeof empReportJsonRes.body.analyticsTotals.mouseClickCount).toBe('number');
    expect(typeof empReportJsonRes.body.analyticsTotals.scrollCount).toBe('number');

    const empReportCsvRes = await request(app.getHttpServer())
      .get('/api/employee/reports?format=csv')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empReportCsvRes.status).toBe(200);
    expect(empReportCsvRes.headers['content-type']).toContain('text/csv');
    expect(empReportCsvRes.text).toContain('Net Working Minutes');

    // Comprehensive employee report: strictly isolated even if forged employeeId query param is sent
    const empCompRes = await request(app.getHttpServer())
      .get('/api/employee/reports/comprehensive?type=weekly&employeeId=00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empCompRes.status).toBe(200);
    expect(empCompRes.body.scope).toBe('EMPLOYEE');
    expect(empCompRes.body.reportId).toMatch(/^RPT-/);
    expect(empCompRes.body.employeeDetails.length).toBe(1);
    expect(empCompRes.body.filters.employeeId).toBe(empCompRes.body.employeeDetails[0].employeeId);

    const empPreviewRes = await request(app.getHttpServer())
      .get('/api/employee/reports/preview?type=daily')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empPreviewRes.status).toBe(200);
    expect(empPreviewRes.body.scope).toBe('EMPLOYEE');

    const empRichCsvRes = await request(app.getHttpServer())
      .get('/api/employee/reports/export/csv?type=weekly')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empRichCsvRes.status).toBe(200);
    expect(empRichCsvRes.headers['content-type']).toContain('text/csv');
    expect(empRichCsvRes.headers['x-report-id']).toMatch(/^RPT-/);

    const empZipRes = await request(app.getHttpServer())
      .get('/api/employee/reports/export/csv?type=weekly&bundle=zip')
      .set('Authorization', `Bearer ${emp1Token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(empZipRes.status).toBe(200);
    expect(empZipRes.headers['content-type']).toContain('application/zip');
    expect(empZipRes.headers['x-report-id']).toMatch(/^RPT-/);
    expect((empZipRes.body as Buffer).subarray(0, 2).toString('utf8')).toBe('PK');

    const empCorpPdfRes = await request(app.getHttpServer())
      .get('/api/employee/reports/export/pdf?type=weekly')
      .set('Authorization', `Bearer ${emp1Token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(empCorpPdfRes.status).toBe(200);
    expect(empCorpPdfRes.headers['content-type']).toContain('application/pdf');
    expect(empCorpPdfRes.headers['x-report-id']).toMatch(/^RPT-/);
    expect((empCorpPdfRes.body as Buffer).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const empAdminReportBlocked = await request(app.getHttpServer())
      .get('/api/reports/export/pdf?type=weekly')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empAdminReportBlocked.status).toBe(403);

    const currentSessionRes = await request(app.getHttpServer())
      .get('/api/tracking/current-session')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(currentSessionRes.status).toBe(200);
    expect(currentSessionRes.body.status).toBe('NOT_CLOCKED_IN');

    const breaksRes = await request(app.getHttpServer())
      .get('/api/tracking/breaks')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(breaksRes.status).toBe(200);
    expect(Array.isArray(breaksRes.body.breaks)).toBe(true);

    // State machine invalid transition guards:
    // Clock out & breaks fail without an open session; duplicate clock-in fails when session is open
    const noOpenClockOut = await request(app.getHttpServer())
      .post('/api/tracking/clock-out')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({});
    expect([400, 404]).toContain(noOpenClockOut.status);

    const validIn = await request(app.getHttpServer())
      .post('/api/tracking/clock-in')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({ deviceId: repDevId, monitoringAcknowledged: true });
    expect(validIn.status).toBe(200);

    const dupIn = await request(app.getHttpServer())
      .post('/api/tracking/clock-in')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({ deviceId: repDevId, monitoringAcknowledged: true });
    expect([400, 409]).toContain(dupIn.status);

    // Hardware, power, monitor, suspend, clock drift & disclosed app usage ingestion
    const hwBatchRes = await request(app.getHttpServer())
      .post('/api/tracking/activity')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .set('X-Device-Id', repDevId)
      .send({
        batches: [
          {
            batchId: 'cccc1111-2222-4333-8444-555566667777',
            sessionId: validIn.body.id,
            recordedAt: new Date().toISOString(),
            bucketSeconds: 60,
            keyboardCount: 40,
            mouseClickCount: 12,
            mouseMovementCount: 95,
            activeSeconds: 45,
            idleSeconds: 0,
            unclassifiedSeconds: 15,
            isDeviceLocked: false,
            permissionLost: false,
            batteryPercent: 12,
            isCharging: false,
            monitorCount: 2,
            systemUptimeSeconds: 7200,
            isDisplaySleeping: false,
            isSystemSuspended: true,
            clockDriftMs: 22000,
            appUsages: [
              { appName: 'Code.exe', windowTitle: 'Tekzow Workspace', seconds: 45 },
              { appName: 'msedge.exe', seconds: 15 },
            ],
          },
        ],
      });
    expect(hwBatchRes.status).toBe(200);
    expect(hwBatchRes.body.acceptedCount).toBe(1);

    const hwHbRes = await request(app.getHttpServer())
      .post('/api/tracking/heartbeat')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({
        deviceId: repDevId,
        sessionId: validIn.body.id,
        syncPendingCount: 0,
        batteryPercent: 85,
        isCharging: true,
        powerStatus: 'CHARGING',
        monitorCount: 2,
        systemUptimeSeconds: 7230,
        isDisplaySleeping: false,
        isScreenLocked: false,
        clockDriftMs: 0,
        activeAppName: 'Code.exe',
      });
    expect(hwHbRes.status).toBe(200);

    const validOut = await request(app.getHttpServer())
      .post('/api/tracking/clock-out')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({});
    expect(validOut.status).toBe(200);

    // Verify topApps in Analytics, hardware status on Devices, and Data Quality scan alerts
    const analyticsAppsRes = await request(app.getHttpServer())
      .get('/api/employee/analytics/daily')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(analyticsAppsRes.status).toBe(200);
    expect(analyticsAppsRes.body.topApps.some((a: { appName: string }) => a.appName === 'Code.exe')).toBe(
      true,
    );

    const hwDevicesRes = await request(app.getHttpServer())
      .get('/api/employee/devices')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(hwDevicesRes.status).toBe(200);
    expect(hwDevicesRes.body[0].monitorCount).toBe(2);
    expect(hwDevicesRes.body[0].lastActiveApp).toBe('Code.exe');

    await request(app.getHttpServer()).post('/api/data-quality/scan').set('Cookie', adminCookie);
    const dqAfterHw = await request(app.getHttpServer())
      .get('/api/data-quality/issues?status=OPEN')
      .set('Cookie', adminCookie);
    expect(dqAfterHw.status).toBe(200);
    const issueTypes = dqAfterHw.body.items.map((i: { issueType: string }) => i.issueType);
    expect(issueTypes).toContain('SYSTEM_SUSPENDED');
    expect(issueTypes).toContain('LOW_BATTERY');
    expect(issueTypes).toContain('CLIENT_CLOCK_DRIFT');

    // Full hardware telemetry engine endpoints: inventory, telemetry, system-events, capabilities, health, sync-status, admin hardware
    const invRes = await request(app.getHttpServer())
      .post(`/api/devices/${repDevId}/inventory`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({
        hostname: 'TEKZOW-WIN11-LAPTOP',
        manufacturer: 'Dell Inc.',
        model: 'Latitude 5440',
        windowsEdition: 'Windows 11 Pro',
        windowsVersion: '24H2',
        windowsBuild: '26100',
        architecture: 'x86_64',
        cpuManufacturer: 'GenuineIntel',
        cpuModel: '13th Gen Intel Core i7-1365U',
        cpuCores: 10,
        logicalProcessors: 12,
        ramTotalMb: 16384,
        displayCount: 2,
        primaryResolution: '1920x1080',
        refreshRateHz: 60,
        batteryPresent: true,
        networkAdapters: [{ name: 'Wi-Fi', type: 'wireless', status: 'UP' }],
        activeInterface: 'Wi-Fi',
        appVersion: '1.0.0',
        source: 'tauri-native',
      });
    expect(invRes.status).toBe(200);
    expect(invRes.body.manufacturer).toBe('Dell Inc.');

    const telPost = await request(app.getHttpServer())
      .post(`/api/devices/${repDevId}/telemetry`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({
        cpuUsagePct: 24.5,
        ramTotalMb: 16384,
        ramAvailableMb: 8192,
        ramUsedMb: 8192,
        ramUsagePct: 50,
        systemUptimeSeconds: 18400,
        batteryPresent: true,
        batteryPercent: 78,
        isCharging: true,
        acConnected: true,
        powerStatus: 'CHARGING',
        displayCount: 2,
        primaryResolution: '1920x1080',
        refreshRateHz: 60,
        isDisplaySleeping: false,
        isScreenLocked: false,
        networkConnected: true,
        internetReachable: true,
        activeInterface: 'Wi-Fi',
        connectionType: 'wifi',
        backendLatencyMs: 18,
        clockDriftMs: 0,
        activeAppName: 'Code.exe',
        status: 'available',
        source: 'tauri-native',
        collectedAt: new Date().toISOString(),
      });
    expect(telPost.status).toBe(201);

    const sysEvPost = await request(app.getHttpServer())
      .post(`/api/devices/${repDevId}/system-events`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({
        events: [
          {
            eventType: 'SCREEN_LOCK',
            source: 'windows_wts',
            occurredAt: new Date().toISOString(),
          },
          {
            eventType: 'SCREEN_UNLOCK',
            source: 'windows_wts',
            occurredAt: new Date().toISOString(),
          },
        ],
      });
    expect(sysEvPost.status).toBe(200);
    expect(sysEvPost.body.recordedCount).toBe(2);

    const capsPost = await request(app.getHttpServer())
      .post(`/api/devices/${repDevId}/capabilities`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({
        capabilities: [
          {
            capability: 'keyboard',
            status: 'collecting',
            detail: 'Win32 WH_KEYBOARD_LL aggregate count',
            checkedAt: new Date().toISOString(),
          },
          {
            capability: 'battery',
            status: 'available',
            detail: 'GetSystemPowerStatus active',
            checkedAt: new Date().toISOString(),
          },
        ],
      });
    expect(capsPost.status).toBe(200);
    expect(Array.isArray(capsPost.body)).toBe(true);

    const healthRes = await request(app.getHttpServer())
      .get(`/api/devices/${repDevId}/health`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.inventory.model).toBe('Latitude 5440');
    expect(healthRes.body.latestTelemetry.cpuUsagePct).toBe(24.5);

    const actSummaryRes = await request(app.getHttpServer())
      .get('/api/tracking/activity/summary')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(actSummaryRes.status).toBe(200);

    const syncStatusRes = await request(app.getHttpServer())
      .get(`/api/devices/${repDevId}/sync-status`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(syncStatusRes.status).toBe(200);

    // Admin hardware inspection endpoints & RBAC isolation check
    const adminHwRes = await request(app.getHttpServer())
      .get(`/api/admin/employees/${emp1Id}/hardware`)
      .set('Cookie', adminCookie);
    expect(adminHwRes.status).toBe(200);
    expect(adminHwRes.body.devices[0].hardwareInventory.model).toBe('Latitude 5440');

    const adminDevListRes = await request(app.getHttpServer())
      .get('/api/admin/devices')
      .set('Cookie', adminCookie);
    expect(adminDevListRes.status).toBe(200);

    const empOnAdminHw = await request(app.getHttpServer())
      .get(`/api/admin/employees/${emp1Id}/hardware`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empOnAdminHw.status).toBe(403);

    // =========================================================================
    // Session Intelligence: timeline, activity, breaks, device, telemetry, DQ, audit, CSV, 7-page PDF
    // =========================================================================
    const richSessionId = validIn.body.id;

    const overviewRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.sessionId).toBe(richSessionId);
    expect(overviewRes.body.status).toBe('COMPLETED');
    expect(overviewRes.body.aggregates.keyboardCount).toBeGreaterThanOrEqual(40);
    expect(overviewRes.body.calculations.netWorkSeconds).toBeGreaterThanOrEqual(0);

    const timelineAllRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/timeline`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(timelineAllRes.status).toBe(200);
    expect(timelineAllRes.body.totalCount).toBeGreaterThanOrEqual(2);
    expect(timelineAllRes.body.events.some((e: { eventType: string }) => e.eventType === 'CLOCK_IN')).toBe(
      true,
    );

    const timelineAttRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/timeline?category=ATTENDANCE`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(timelineAttRes.status).toBe(200);
    expect(
      timelineAttRes.body.events.every((e: { category: string }) => e.category === 'ATTENDANCE'),
    ).toBe(true);

    const sessActRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/activity`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sessActRes.status).toBe(200);
    expect(sessActRes.body.keyboard.totalCount).toBe(40);
    expect(sessActRes.body.mouse.clickCount).toBe(12);
    expect(sessActRes.body.minuteSeries.length).toBeGreaterThanOrEqual(1);
    expect(sessActRes.body.topApps.some((a: { appName: string }) => a.appName === 'Code.exe')).toBe(true);

    const sessBrkRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/breaks`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sessBrkRes.status).toBe(200);
    expect(Array.isArray(sessBrkRes.body.items)).toBe(true);

    const sessDevRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/device`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sessDevRes.status).toBe(200);
    expect(sessDevRes.body.device.hardwareInventory.model).toBe('Latitude 5440');

    const sessTelRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/telemetry?interval=5m`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sessTelRes.status).toBe(200);
    expect(sessTelRes.body.interval).toBe('5m');
    expect(Array.isArray(sessTelRes.body.samples)).toBe(true);

    const sessDqRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/data-quality`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sessDqRes.status).toBe(200);
    expect(sessDqRes.body.reliabilityState).toBeDefined();

    const sessAuditRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/audit`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sessAuditRes.status).toBe(200);
    expect(Array.isArray(sessAuditRes.body.corrections)).toBe(true);

    const csvActRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/export/activity`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(csvActRes.status).toBe(200);
    expect(csvActRes.headers['content-type']).toContain('text/csv');
    expect(csvActRes.text).toContain('"Keys","Clicks","Scrolls"');

    const csvAttRes = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}/export/attendance`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(csvAttRes.status).toBe(200);
    expect(csvAttRes.headers['content-type']).toContain('text/csv');
    expect(csvAttRes.text).toContain('"Elapsed (s)","Break (s)","Net (s)"');

    // Generate persisted 7-page PDF report
    const pdfCreateRes = await request(app.getHttpServer())
      .post(`/api/employee/sessions/${richSessionId}/reports/pdf`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(pdfCreateRes.status).toBe(201);
    expect(pdfCreateRes.body.status).toBe('READY');
    expect(pdfCreateRes.body.pageCount).toBe(7);
    expect(pdfCreateRes.body.isSnapshot).toBe(false);
    expect(pdfCreateRes.body.byteLength).toBeGreaterThan(2000);

    const reportId = pdfCreateRes.body.id;
    const reportStatusRes = await request(app.getHttpServer())
      .get(`/api/employee/reports/${reportId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(reportStatusRes.status).toBe(200);
    expect(reportStatusRes.body.reportRef).toBe(pdfCreateRes.body.reportRef);

    const pdfDownloadRes = await request(app.getHttpServer())
      .get(`/api/employee/reports/${reportId}/download`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(pdfDownloadRes.status).toBe(200);
    expect(pdfDownloadRes.headers['content-type']).toContain('application/pdf');
    const pdfBuf = pdfDownloadRes.body as Buffer;
    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdfBuf.toString('latin1')).toContain('/Count 7');

    // Ongoing session snapshot PDF support
    const liveInRes = await request(app.getHttpServer())
      .post('/api/tracking/clock-in')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', repDevCred)
      .send({ deviceId: repDevId, monitoringAcknowledged: true });
    expect(liveInRes.status).toBe(200);
    const liveSessionId = liveInRes.body.id;

    const livePdfRes = await request(app.getHttpServer())
      .post(`/api/employee/sessions/${liveSessionId}/reports/pdf`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(livePdfRes.status).toBe(201);
    expect(livePdfRes.body.isSnapshot).toBe(true);
    expect(livePdfRes.body.pageCount).toBe(7);

    // Cross-employee isolation for session intelligence + PDF report (reactivate emp2 cleanly first)
    await request(app.getHttpServer())
      .patch(`/api/employees/${emp2Id}/status`)
      .set('Cookie', adminCookie)
      .send({ status: 'ACTIVE', reason: 'Reactivated for cross-employee isolation verification' });
    const emp2Relogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Client-Type', 'desktop')
      .send({ email: emp2Email, password: emp2Password });
    expect(emp2Relogin.status).toBe(200);
    const activeEmp2Token = emp2Relogin.body.accessToken as string;
    expect(activeEmp2Token).toBeTruthy();

    const crossOverview = await request(app.getHttpServer())
      .get(`/api/employee/sessions/${richSessionId}`)
      .set('Authorization', `Bearer ${activeEmp2Token}`);
    expect([403, 404]).toContain(crossOverview.status);

    const crossPdfDownload = await request(app.getHttpServer())
      .get(`/api/employee/reports/${reportId}/download`)
      .set('Authorization', `Bearer ${activeEmp2Token}`);
    expect([403, 404]).toContain(crossPdfDownload.status);

    // Public Pre-Dashboard Inquiries API -> Zod Validation & PostgreSQL Persistence
    const badInquiry = await request(app.getHttpServer())
      .post('/api/public/inquiries')
      .send({
        fullName: 'A',
        workEmail: 'not-an-email',
        companyName: '',
        teamSize: '10-100',
        topic: 'Walkthrough',
        message: 'short',
      });
    expect(badInquiry.status).toBe(400);

    const validInquiry = await request(app.getHttpServer())
      .post('/api/public/inquiries')
      .send({
        fullName: 'Arjun Nair',
        workEmail: 'arjun.nair@enterprise-example.com',
        companyName: 'Nair Systems Pvt Ltd',
        teamSize: '100-500',
        topic: 'Platform Walkthrough',
        message: 'We are evaluating Tekzow SRS V1.0 across 120 Windows remote laptops.',
      });
    expect(validInquiry.status).toBe(201);
    expect(validInquiry.body.inquiryRef).toMatch(/^INQ-/);
    expect(validInquiry.body.companyName).toBe('Nair Systems Pvt Ltd');

    const dbInquiry = await prisma.publicInquiry.findUnique({
      where: { inquiryRef: validInquiry.body.inquiryRef },
    });
    expect(dbInquiry).not.toBeNull();
    expect(dbInquiry?.workEmail).toBe('arjun.nair@enterprise-example.com');

    const getPublicInquiries = await request(app.getHttpServer()).get('/api/public/inquiries');
    expect(getPublicInquiries.status).toBe(404);
  });

  it('supports Workforce OS: teams, manager scoping, internal note privacy, evaluations, rankings, bonus approvals, SOP versions & goal badges', async () => {
    // 1. Departments, Teams & Reporting Relationship + History
    const deptRes = await request(app.getHttpServer())
      .post('/api/workforce/departments')
      .set('Cookie', adminCookie)
      .send({ name: 'Platform Engineering', code: 'ENG' });
    expect(deptRes.status).toBe(201);

    const teamRes = await request(app.getHttpServer())
      .post('/api/workforce/teams')
      .set('Cookie', adminCookie)
      .send({
        name: 'Core Telemetry',
        departmentId: deptRes.body.id,
        managerEmployeeId: emp2Id,
        objectives: 'Maintain reliable attendance and Windows native telemetry.',
      });
    expect(teamRes.status).toBe(201);

    const relRes = await request(app.getHttpServer())
      .patch(`/api/workforce/employees/${emp1Id}/relationship`)
      .set('Cookie', adminCookie)
      .send({
        reportingManagerId: emp2Id,
        teamId: teamRes.body.id,
        departmentId: deptRes.body.id,
        responsibilities: 'Lead backend architecture & API design',
        reason: 'Q4 engineering team formation',
      });
    expect(relRes.status).toBe(200);
    expect(relRes.body.reportingManagerId).toBe(emp2Id);

    const emp1RelCheck = await request(app.getHttpServer())
      .get('/api/workforce/my-relationship')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(emp1RelCheck.status).toBe(200);
    expect(emp1RelCheck.body.employee.reportingManager.id).toBe(emp2Id);
    expect(emp1RelCheck.body.history.length).toBeGreaterThanOrEqual(1);

    // 2. Create external employee emp3 & promote emp2 to TEAM_MANAGER to test strict manager scope
    const emp3 = await prisma.employee.create({
      data: {
        organizationId: orgId,
        employeeCode: 'TZ-EXT-03',
        fullName: 'External Peer',
        email: 'external3@tekzow.com',
        department: 'Finance',
        designation: 'Analyst',
        joiningDate: new Date('2026-01-10'),
      },
    });
    await prisma.user.update({
      where: { employeeId: emp2Id },
      data: { role: UserRole.TEAM_MANAGER },
    });
    const mgrLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Client-Type', 'desktop')
      .send({ email: emp2Email, password: emp2Password });
    expect(mgrLogin.status).toBe(200);
    const mgrToken = mgrLogin.body.accessToken as string;

    // TEAM_MANAGER emp2 CAN inspect emp1 (in team) but CANNOT access outside emp3
    const allowedRel = await request(app.getHttpServer())
      .get(`/api/workforce/employees/${emp1Id}/relationship`)
      .set('Authorization', `Bearer ${mgrToken}`);
    expect(allowedRel.status).toBe(200);

    const deniedRel = await request(app.getHttpServer())
      .get(`/api/workforce/employees/${emp3.id}/relationship`)
      .set('Authorization', `Bearer ${mgrToken}`);
    expect(deniedRel.status).toBe(403);

    // 3. Employee-Manager Conversations & Requests with Private Internal Notes
    const convoRes = await request(app.getHttpServer())
      .post('/api/workforce/conversations')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        subject: 'Sprint Review Check-in',
        channelType: 'DIRECT_MANAGER',
        initialMessage: 'Ready to review our Q4 platform milestones.',
      });
    expect(convoRes.status).toBe(201);

    const reqRes = await request(app.getHttpServer())
      .post('/api/workforce/requests')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        category: 'SOP_CLARIFICATION',
        priority: 'HIGH',
        subject: 'Clarification on remote break policy',
        description: 'Need confirmation on split lunch break logging across sessions.',
      });
    expect(reqRes.status).toBe(201);
    const requestId = reqRes.body.id;

    // Employee MUST NOT be able to post private internal notes
    const empInternalTry = await request(app.getHttpServer())
      .post(`/api/workforce/requests/${requestId}/internal-notes`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ body: 'Attempted unauthorized note' });
    expect(empInternalTry.status).toBe(403);

    // Admin adds internal note + updates status to IN_PROGRESS
    const admNote = await request(app.getHttpServer())
      .post(`/api/workforce/requests/${requestId}/internal-notes`)
      .set('Cookie', adminCookie)
      .send({ body: 'Private HR alignment check: approved exception applies.' });
    expect(admNote.status).toBe(201);

    await request(app.getHttpServer())
      .patch(`/api/workforce/requests/${requestId}`)
      .set('Cookie', adminCookie)
      .send({ status: 'IN_PROGRESS' });

    // Employee GET /requests MUST NEVER include internalNotes
    const empReqList = await request(app.getHttpServer())
      .get('/api/workforce/requests')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empReqList.status).toBe(200);
    const targetEmpReq = empReqList.body.find((r: any) => r.id === requestId);
    expect(targetEmpReq.status).toBe('IN_PROGRESS');
    expect(targetEmpReq.internalNotes).toBeUndefined();

    // 4. Role-Specific Weighted Performance Framework, Evaluations & Transparent Rankings
    const badFw = await request(app.getHttpServer())
      .post('/api/workforce/performance/frameworks')
      .set('Cookie', adminCookie)
      .send({
        name: 'Invalid Weight Rubric',
        targetRole: 'Engineer',
        dimensions: [{ name: 'Quality', weightPct: 70 }],
      });
    expect(badFw.status).toBe(400);

    const fwRes = await request(app.getHttpServer())
      .post('/api/workforce/performance/frameworks')
      .set('Cookie', adminCookie)
      .send({
        name: 'Senior Backend Rubric',
        targetRole: 'Senior Engineer',
        dimensions: [
          { name: 'Architecture & Code Quality', weightPct: 60 },
          { name: 'Collaboration & Reliability', weightPct: 40 },
        ],
      });
    expect(fwRes.status).toBe(201);
    const dims = fwRes.body.dimensions;

    const evalRes = await request(app.getHttpServer())
      .post('/api/workforce/performance/evaluations')
      .set('Cookie', adminCookie)
      .send({
        employeeId: emp1Id,
        frameworkId: fwRes.body.id,
        periodLabel: 'Q4 2026',
        dimensionScores: [
          { dimensionId: dims[0].id, name: dims[0].name, weightPct: 60, score: 90 },
          { dimensionId: dims[1].id, name: dims[1].name, weightPct: 40, score: 85 },
        ],
        evidenceSummary: 'Delivered zero-downtime Prisma migration & PostgreSQL attendance engine.',
        publishNow: true,
      });
    expect(evalRes.status).toBe(201);
    expect(evalRes.body.overallScore).toBe(88);

    // Rankings preview -> Approve -> Publish -> Employee privacy verified
    const rankRes = await request(app.getHttpServer())
      .post('/api/workforce/rankings')
      .set('Cookie', adminCookie)
      .send({
        name: 'Q4 Quality & Delivery',
        category: 'QUALITY',
        visibility: 'PRIVATE_INDIVIDUAL',
        periodStart: '2026-10-01',
        periodEnd: '2026-12-31',
        minEvaluationsRequired: 1,
      });
    expect(rankRes.status).toBe(201);
    const emp3Entry = rankRes.body.entries.find((e: any) => e.employeeId === emp3.id);
    expect(emp3Entry.isNotYetRated).toBe(true);
    expect(emp3Entry.rankPosition).toBeNull();

    await request(app.getHttpServer())
      .post(`/api/workforce/rankings/${rankRes.body.id}/action`)
      .set('Cookie', adminCookie)
      .send({ action: 'PUBLISH' });

    const empRankings = await request(app.getHttpServer())
      .get('/api/workforce/rankings')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empRankings.status).toBe(200);
    expect(empRankings.body[0].entries.every((e: any) => e.employeeId === emp1Id)).toBe(true);

    // 5. Bonus Financial Safeguards (Budget Limit, Duplicate Guard, Paid PaymentRef)
    const progRes = await request(app.getHttpServer())
      .post('/api/workforce/bonuses/programmes')
      .set('Cookie', adminCookie)
      .send({
        name: 'Q4 Excellence Incentive',
        category: 'PERFORMANCE',
        currency: 'INR',
        budgetLimitCents: 100000,
        evaluationPeriod: 'Q4 2026',
        eligibilityCriteria: 'Completed goal milestones + published evaluation',
      });
    expect(progRes.status).toBe(201);

    const overBudget = await request(app.getHttpServer())
      .post('/api/workforce/bonuses/decisions')
      .set('Cookie', adminCookie)
      .send({
        programmeId: progRes.body.id,
        employeeId: emp1Id,
        amountCents: 200000,
        justification: 'Exceeds budget limit test',
      });
    expect(overBudget.status).toBe(400);

    const validBonus = await request(app.getHttpServer())
      .post('/api/workforce/bonuses/decisions')
      .set('Cookie', adminCookie)
      .send({
        programmeId: progRes.body.id,
        employeeId: emp1Id,
        amountCents: 50000,
        justification: 'Shipped Tekzow Workforce OS v1 cleanly',
      });
    expect(validBonus.status).toBe(201);

    // Duplicate award blocked
    const dupBonus = await request(app.getHttpServer())
      .post('/api/workforce/bonuses/decisions')
      .set('Cookie', adminCookie)
      .send({
        programmeId: progRes.body.id,
        employeeId: emp1Id,
        amountCents: 10000,
        justification: 'Duplicate attempt test',
      });
    expect(dupBonus.status).toBe(409);

    // TEAM_MANAGER cannot approve bonus (ADMIN only)
    const mgrApproveTry = await request(app.getHttpServer())
      .post(`/api/workforce/bonuses/decisions/${validBonus.body.id}/action`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ action: 'APPROVE' });
    expect(mgrApproveTry.status).toBe(403);

    await request(app.getHttpServer())
      .post(`/api/workforce/bonuses/decisions/${validBonus.body.id}/action`)
      .set('Cookie', adminCookie)
      .send({ action: 'APPROVE' });
    await request(app.getHttpServer())
      .post(`/api/workforce/bonuses/decisions/${validBonus.body.id}/action`)
      .set('Cookie', adminCookie)
      .send({ action: 'PUBLISH' });
    const paidBonus = await request(app.getHttpServer())
      .post(`/api/workforce/bonuses/decisions/${validBonus.body.id}/action`)
      .set('Cookie', adminCookie)
      .send({ action: 'MARK_PAID', paymentReference: 'NEFT-TZ-2026-0091' });
    expect(paidBonus.status).toBe(201);
    expect(paidBonus.body.status).toBe('PAID');

    // 6. Versioned SOPs preserving history + Goals Approval & Genuine Badge Award
    const sopRes = await request(app.getHttpServer())
      .post('/api/workforce/sops')
      .set('Cookie', adminCookie)
      .send({
        code: 'SOP-PRIV-01',
        title: 'Zero Content Surveillance Standard',
        category: 'SECURITY',
        instructions: 'Ensure all workstation agents collect only 60s aggregate counts.',
        steps: ['Verify privacy policy disclosure', 'Confirm aggregate bucket sync'],
        assignToEmployeeIds: [emp1Id],
      });
    expect(sopRes.status).toBe(201);

    const ackV1 = await request(app.getHttpServer())
      .post(`/api/workforce/sops/${sopRes.body.id}/acknowledge`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ completedSteps: ['Verify privacy policy disclosure'] });
    expect(ackV1.status).toBe(201);

    const sopV2 = await request(app.getHttpServer())
      .post(`/api/workforce/sops/${sopRes.body.id}/versions`)
      .set('Cookie', adminCookie)
      .send({
        instructions: 'Updated v2: include laptop sleep/lock Unclassified classification rules.',
        steps: ['Confirm privacy rules', 'Confirm Unclassified gap notice'],
        changeSummary: 'Added sleep classification disclosure',
      });
    expect(sopV2.status).toBe(201);
    expect(sopV2.body.currentVersionNum).toBe(2);
    expect(sopV2.body.acknowledgements.some((a: any) => a.versionNum === 1)).toBe(true);

    const goalRes = await request(app.getHttpServer())
      .post('/api/workforce/goals')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Automate Session Integrity Tests',
        description: 'Deliver complete Vitest + Playwright verification suite.',
        successCriteria: 'All CI workflows green',
        requiresApproval: true,
        startDate: '2026-12-01',
        targetDate: '2026-12-31',
        milestones: ['Write API specs', 'Verify E2E'],
      });
    expect(goalRes.status).toBe(201);

    const reviewGoalRes = await request(app.getHttpServer())
      .post(`/api/workforce/goals/${goalRes.body.id}/review`)
      .set('Cookie', adminCookie)
      .send({ decision: 'APPROVE_COMPLETED', managerComment: 'Verified all green tests!' });
    expect(reviewGoalRes.status).toBe(201);
    expect(reviewGoalRes.body.status).toBe('COMPLETED');

    const empBadges = await prisma.achievementBadge.findMany({ where: { employeeId: emp1Id } });
    expect(empBadges.some((b) => b.badgeCode === 'FIRST_GOAL')).toBe(true);

    // 7. Advisory Insights & Employee Overview Summary
    const insightsRes = await request(app.getHttpServer())
      .get('/api/workforce/insights')
      .set('Cookie', adminCookie);
    expect(insightsRes.status).toBe(200);
    expect(Array.isArray(insightsRes.body)).toBe(true);

    const empHomeRes = await request(app.getHttpServer())
      .get('/api/workforce/employee-home')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empHomeRes.status).toBe(200);
    expect(empHomeRes.body.unacknowledgedSopCount).toBeGreaterThanOrEqual(1);
    expect(empHomeRes.body.publishedBonuses.length).toBeGreaterThanOrEqual(1);
    expect(empHomeRes.body.badges.length).toBeGreaterThanOrEqual(1);
  });

  it('enforces Owner/Employee login separation, direct Owner registration, resend/cancel invitations, role-scoped password recovery & session revocation', async () => {
    // 1. Role-separated login rejections
    const empOnOwnerLogin = await request(app.getHttpServer())
      .post('/api/auth/owner/login')
      .send({ email: emp1Email, password: 'AnanyaNew!2026' });
    expect(empOnOwnerLogin.status).toBe(403);
    expect(empOnOwnerLogin.body.message).toContain('registered as an Employee');

    const ownerOnEmpLogin = await request(app.getHttpServer())
      .post('/api/auth/employee/login')
      .send({ email: 'admin@tekzow.com', password: 'AdminPass!2026' });
    expect(ownerOnEmpLogin.status).toBe(403);
    expect(ownerOnEmpLogin.body.message).toContain('registered as an Owner');

    // 2. Direct Owner registration without requiring any provisioning token
    // Prevent Owner registration using existing Employee email
    const collideReg = await request(app.getHttpServer())
      .post('/api/auth/owner/register')
      .send({
        fullName: 'Collision Test',
        organizationName: 'Tekzow',
        email: emp1Email,
        password: 'CoOwnerPass!2026',
        confirmPassword: 'CoOwnerPass!2026',
        acceptTerms: true,
      });
    expect(collideReg.status).toBe(409);

    const coOwnerEmail = 'coowner@tekzow.com';
    const coOwnerPassword = 'CoOwnerPass!2026';
    const ownerRegRes = await request(app.getHttpServer())
      .post('/api/auth/owner/register')
      .send({
        fullName: 'Meera Founder',
        organizationName: 'Tekzow Test Org',
        email: coOwnerEmail,
        password: coOwnerPassword,
        confirmPassword: coOwnerPassword,
        acceptTerms: true,
      });
    expect(ownerRegRes.status).toBe(201);
    expect(ownerRegRes.body.user.role).toBe('ADMIN');
    expect(ownerRegRes.body.user.emailVerifiedAt).toBeTruthy();

    // 4. Prevent Owner email being invited as Employee
    const inviteOwnerRes = await request(app.getHttpServer())
      .post('/api/invitations')
      .set('Cookie', adminCookie)
      .send({
        fullName: 'Owner Collision',
        email: coOwnerEmail,
        employeeCode: 'TZ-991',
        department: 'Ops',
        designation: 'Ops',
        joiningDate: '2026-12-01',
      });
    expect(inviteOwnerRes.status).toBe(409);

    // 5. Invitation resend invalidates old token; cancel blocks activation
    const inv3Res = await request(app.getHttpServer())
      .post('/api/invitations')
      .set('Cookie', adminCookie)
      .send({
        fullName: 'Deepak Verma',
        email: 'deepak@tekzow.com',
        employeeCode: 'TZ-303',
        department: 'QA',
        designation: 'QA Engineer',
        joiningDate: '2026-12-01',
      });
    expect(inv3Res.status).toBe(201);
    expect(inv3Res.body.deliveryStatus).toBe('SENT');
    const emp3Id = inv3Res.body.employeeId as string;
    const mail1 = smtpServer.messages[smtpServer.messages.length - 1].raw
      .replace(/=\r\n/g, '')
      .replace(/=3D/gi, '=');
    expect(mail1).toContain('invited to join Tekzow');
    expect(mail1).toContain('cannot be changed during account activation');
    const oldToken = mail1.match(/token=([a-f0-9]{64})/i)![1];

    const resendRes = await request(app.getHttpServer())
      .post(`/api/employees/${emp3Id}/resend-invitation`)
      .set('Cookie', adminCookie);
    expect(resendRes.status).toBe(200);
    const oldCheck = await request(app.getHttpServer()).get(
      `/api/invitations/validate?token=${oldToken}`,
    );
    expect(oldCheck.status).toBe(404);

    const mail2 = smtpServer.messages[smtpServer.messages.length - 1].raw
      .replace(/=\r\n/g, '')
      .replace(/=3D/gi, '=');
    const newToken = mail2.match(/token=([a-f0-9]{64})/i)![1];

    const cancelRes = await request(app.getHttpServer())
      .post(`/api/employees/${emp3Id}/cancel-invitation`)
      .set('Cookie', adminCookie);
    expect(cancelRes.status).toBe(200);
    const cancelledActivate = await request(app.getHttpServer())
      .post('/api/invitations/activate')
      .send({
        token: newToken,
        password: 'DeepakPass!2026',
        confirmPassword: 'DeepakPass!2026',
      });
    expect(cancelledActivate.status).toBe(410);

    // 6. Role-scoped forgot password (Employee email ignored on OWNER portal; Owner reset revokes sessions & sends change email)
    const msgCountBefore = smtpServer.messages.length;
    const empOnOwnerForgot = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: emp1Email, portalRole: 'OWNER' });
    expect(empOnOwnerForgot.status).toBe(200);
    expect(smtpServer.messages.length).toBe(msgCountBefore);

    const unknownForgot = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: 'doesnotexist@tekzow.com', portalRole: 'EMPLOYEE' });
    expect(unknownForgot.status).toBe(200);
    expect(unknownForgot.body.message).toBe(empOnOwnerForgot.body.message);

    // Owner requests reset -> receives email -> Employee portal rejected on token -> Owner portal succeeds -> sessions revoked & notice emailed
    const ownerForgot = await request(app.getHttpServer())
      .post('/api/auth/forgot-password')
      .send({ email: coOwnerEmail, portalRole: 'OWNER' });
    expect(ownerForgot.status).toBe(200);
    expect(smtpServer.messages.length).toBe(msgCountBefore + 1);
    const resetMail = smtpServer.messages[smtpServer.messages.length - 1].raw
      .replace(/=\r\n/g, '')
      .replace(/=3D/gi, '=');
    const ownerResetToken = resetMail.match(/token=([a-f0-9]{64})/i)![1];

    const wrongPortalReset = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({
        token: ownerResetToken,
        newPassword: 'CoOwnerUpdated!2026',
        portalRole: 'EMPLOYEE',
      });
    expect(wrongPortalReset.status).toBe(403);

    const ownerResetRes = await request(app.getHttpServer())
      .post('/api/auth/reset-password')
      .send({
        token: ownerResetToken,
        newPassword: 'CoOwnerUpdated!2026',
        portalRole: 'OWNER',
      });
    expect(ownerResetRes.status).toBe(200);
    expect(ownerResetRes.body.loginPath).toBe('/admin/login');
    expect(smtpServer.messages.length).toBe(msgCountBefore + 2);

    const oldOwnerLogin = await request(app.getHttpServer())
      .post('/api/auth/owner/login')
      .send({ email: coOwnerEmail, password: coOwnerPassword });
    expect(oldOwnerLogin.status).toBe(401);

    const newOwnerLogin = await request(app.getHttpServer())
      .post('/api/auth/owner/login')
      .send({ email: coOwnerEmail, password: 'CoOwnerUpdated!2026' });
    expect(newOwnerLogin.status).toBe(200);
    const coOwnerCookies = Array.isArray(newOwnerLogin.headers['set-cookie'])
      ? newOwnerLogin.headers['set-cookie']
      : [newOwnerLogin.headers['set-cookie']];

    // 7. Session listing, revocation & onboarding persistence
    const sessList = await request(app.getHttpServer())
      .get('/api/auth/sessions')
      .set('Cookie', coOwnerCookies);
    expect(sessList.status).toBe(200);
    const activeSess = sessList.body.items.find((s: any) => s.isActive);
    expect(activeSess).toBeDefined();

    const sessRevoke = await request(app.getHttpServer())
      .delete(`/api/auth/sessions/${activeSess.id}`)
      .set('Cookie', coOwnerCookies);
    expect(sessRevoke.status).toBe(200);

    const onboardingDone = await request(app.getHttpServer())
      .post('/api/auth/onboarding/complete')
      .set('Cookie', coOwnerCookies);
    expect(onboardingDone.status).toBe(200);
    expect(onboardingDone.body.onboardingCompletedAt).toBeTruthy();
  });

  it('validates Smart Time & Break Scheduler rules and automatically drives task -> break -> resume -> completion transitions in PostgreSQL', async () => {
    // 1. Admin cannot access employee scheduler endpoints (403)
    const adminForbidden = await request(app.getHttpServer())
      .get('/api/employee/scheduler')
      .set('Cookie', adminCookie);
    expect(adminForbidden.status).toBe(403);

    // 2. Reject invalid start/end times and overlapping slots
    const invalidTimes = await request(app.getHttpServer())
      .post('/api/employee/scheduler')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Bad Window',
        recurrence: 'DAILY',
        timezone: 'UTC',
        slots: [{ slotType: 'TASK', title: 'Bad Task', startTime: '11:00', endTime: '10:00' }],
      });
    expect(invalidTimes.status).toBe(400);

    const overlapSlots = await request(app.getHttpServer())
      .post('/api/employee/scheduler')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Overlap Schedule',
        recurrence: 'DAILY',
        timezone: 'UTC',
        slots: [
          { slotType: 'TASK', title: 'Task A', startTime: '09:00', endTime: '12:00' },
          { slotType: 'BREAK', title: 'Lunch Break', startTime: '11:30', endTime: '12:30' },
        ],
      });
    expect(overlapSlots.status).toBe(400);

    // Close any pre-existing open session on emp1 cleanly before automated schedule test
    await prisma.workSession.updateMany({
      where: { employeeId: emp1Id, clockOutAt: null },
      data: { clockOutAt: new Date(), status: 'COMPLETED' },
    });

    // 3. Create valid multi-slot schedule with custom break names & descriptions
    const createRes = await request(app.getHttpServer())
      .post('/api/employee/scheduler')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Automated Focus Day',
        description: 'End-to-end automated shift',
        recurrence: 'DAILY',
        timezone: 'UTC',
        slots: [
          {
            slotType: 'TASK',
            title: 'Morning Sprint',
            description: 'API architecture',
            startTime: '09:00:00',
            endTime: '12:00:00',
          },
          {
            slotType: 'BREAK',
            title: 'Lunch Break',
            description: 'Mid-day meal & walk',
            startTime: '12:00:00',
            endTime: '12:45:00',
          },
          {
            slotType: 'TASK',
            title: 'Afternoon Delivery',
            description: 'Integration QA',
            startTime: '12:45:00',
            endTime: '17:00:00',
          },
        ],
      });
    expect(createRes.status).toBe(201);
    const schedId = createRes.body.id as string;
    expect(createRes.body.slots.length).toBe(3);

    // 4. Reject cross-schedule overlap (409 Conflict)
    const crossOverlap = await request(app.getHttpServer())
      .post('/api/employee/scheduler')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Conflicting Weekly Schedule',
        recurrence: 'WEEKLY',
        daysOfWeek: [1, 4],
        timezone: 'UTC',
        slots: [
          { slotType: 'TASK', title: 'Conflicting Task', startTime: '10:00:00', endTime: '11:00:00' },
        ],
      });
    expect(crossOverlap.status).toBe(409);

    // 5. Isolation: TEAM_MANAGER gets 403 and a separate active EMPLOYEE gets 404 on emp1's schedule
    const peerCreate = await request(app.getHttpServer())
      .post('/api/employees')
      .set('Cookie', adminCookie)
      .send({
        fullName: 'Sched Peer',
        email: 'schedpeer@tekzow.com',
        employeeCode: 'TZ-PEER-99',
        department: 'Engineering',
        designation: 'Engineer',
        joiningDate: '2026-12-01',
        dailyTargetMinutes: 480,
        weeklyTargetMinutes: 2400,
        initialPassword: 'SchedPeer!2026',
      });
    expect(peerCreate.status).toBe(201);
    const peerLoginRes = await request(app.getHttpServer())
      .post('/api/auth/employee/login')
      .set('X-Client-Type', 'desktop')
      .send({ email: 'schedpeer@tekzow.com', password: 'SchedPeer!2026' });
    expect(peerLoginRes.status).toBe(200);
    const crossPause = await request(app.getHttpServer())
      .post(`/api/employee/scheduler/${schedId}/pause`)
      .set('Authorization', `Bearer ${peerLoginRes.body.accessToken}`);
    expect(crossPause.status).toBe(404);

    // 6. Drive automated real-time transitions against PostgreSQL via SchedulerService
    // Reset any session/events auto-started at wall-clock creation time so simulated future timestamps drive cleanly
    await prisma.scheduleExecutionEvent.deleteMany({ where: { scheduleId: schedId } });
    await prisma.break.deleteMany({ where: { session: { employeeId: emp1Id, clockOutAt: null } } });
    await prisma.workSession.deleteMany({ where: { employeeId: emp1Id, clockOutAt: null } });
    await prisma.workSchedule.update({
      where: { id: schedId },
      data: { lastTriggeredDate: null, lastTriggeredState: null, lastTriggeredSlotId: null, activeWorkSessionId: null },
    });

    const { SchedulerService } = nodeRequire('../dist/src/scheduler/scheduler.service.js');
    const schedulerSvc = app.get(SchedulerService, { strict: false });
    const simDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    // 6a. Task 1 start arrives (09:15 UTC) -> auto creates WORKING WorkSession + TASK_STARTED event
    const t1 = await schedulerSvc.syncScheduleById(schedId, new Date(`${simDate}T09:15:00Z`));
    expect(t1?.live.phase).toBe('WORKING');
    let openSess = await prisma.workSession.findFirst({
      where: { employeeId: emp1Id, clockOutAt: null },
      include: { breaks: true },
    });
    expect(openSess?.status).toBe('WORKING');

    // 6b. Break start arrives (12:05 UTC) -> auto transitions session to ON_BREAK + opens Break row
    const t2 = await schedulerSvc.syncScheduleById(schedId, new Date(`${simDate}T12:05:00Z`));
    expect(t2?.live.phase).toBe('ON_BREAK');
    openSess = await prisma.workSession.findFirst({
      where: { employeeId: emp1Id, clockOutAt: null },
      include: { breaks: true },
    });
    expect(openSess?.status).toBe('ON_BREAK');
    expect(openSess?.breaks.some((b) => !b.endedAt && b.note?.includes('Lunch Break'))).toBe(true);

    // 6c. Break ends / Task 2 starts (12:50 UTC) -> auto closes Break row & resumes WORKING
    const t3 = await schedulerSvc.syncScheduleById(schedId, new Date(`${simDate}T12:50:00Z`));
    expect(t3?.live.phase).toBe('WORKING');
    expect(t3?.live.currentSlot?.title).toBe('Afternoon Delivery');
    openSess = await prisma.workSession.findFirst({
      where: { employeeId: emp1Id, clockOutAt: null },
      include: { breaks: true },
    });
    expect(openSess?.status).toBe('WORKING');
    expect(openSess?.breaks.every((b) => b.endedAt !== null)).toBe(true);

    // 6d. Schedule end time reached (17:05 UTC) -> auto closes WorkSession as COMPLETED
    const t4 = await schedulerSvc.syncScheduleById(schedId, new Date(`${simDate}T17:05:00Z`));
    expect(t4?.live.phase).toBe('COMPLETED');
    const openAfterEnd = await prisma.workSession.findFirst({
      where: { employeeId: emp1Id, clockOutAt: null },
    });
    expect(openAfterEnd).toBeNull();

    const events = await prisma.scheduleExecutionEvent.findMany({
      where: { scheduleId: schedId },
      orderBy: { occurredAt: 'asc' },
    });
    const eventTypes = events.map((e) => e.eventType);
    expect(eventTypes).toContain('TASK_STARTED');
    expect(eventTypes).toContain('BREAK_STARTED');
    expect(eventTypes).toContain('BREAK_ENDED');
    expect(eventTypes).toContain('SESSION_COMPLETED');

    // 7. Verify pause / resume / skip-break / stop manual override controls
    const pauseRes = await request(app.getHttpServer())
      .post(`/api/employee/scheduler/${schedId}/pause`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.isPaused).toBe(true);

    const resumeRes = await request(app.getHttpServer())
      .post(`/api/employee/scheduler/${schedId}/resume`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.isPaused).toBe(false);

    const stopRes = await request(app.getHttpServer())
      .post(`/api/employee/scheduler/${schedId}/stop`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.live.phase).toBe('STOPPED_MANUALLY');
  });

  it('10. Real-Time Smart Ranking, Configurable Weights, Factor Breakdown & Admin Activity Matrix', async () => {
    // 1. Employee cannot modify Smart Ranking weights
    const empPatchForbidden = await request(app.getHttpServer())
      .patch('/api/workforce/rankings/config')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        activeWorkWeight: 30,
        taskCompletionWeight: 30,
        taskPerformanceWeight: 15,
        attendanceConsistencyWeight: 15,
        deadlineAdherenceWeight: 5,
        scheduleComplianceWeight: 5,
      });
    expect(empPatchForbidden.status).toBe(403);

    // 2. Reject invalid weight sums (!= 100%)
    const invalidWeights = await request(app.getHttpServer())
      .patch('/api/workforce/rankings/config')
      .set('Cookie', adminCookie)
      .send({
        activeWorkWeight: 50,
        taskCompletionWeight: 25,
        taskPerformanceWeight: 20,
        attendanceConsistencyWeight: 15,
        deadlineAdherenceWeight: 10,
        scheduleComplianceWeight: 5,
      });
    expect(invalidWeights.status).toBe(400);

    // 3. Save valid custom weights summing to 100% + recalculate snapshots
    const validWeights = await request(app.getHttpServer())
      .patch('/api/workforce/rankings/config')
      .set('Cookie', adminCookie)
      .send({
        activeWorkWeight: 30,
        taskCompletionWeight: 25,
        taskPerformanceWeight: 15,
        attendanceConsistencyWeight: 15,
        deadlineAdherenceWeight: 10,
        scheduleComplianceWeight: 5,
        leaderboardVisibility: 'FULL',
      });
    expect(validWeights.status).toBe(200);
    expect(validWeights.body.activeWorkWeight).toBe(30);

    // 4. Verify live DAILY, WEEKLY, and OVERALL rankings for Admin and Employee match consistently
    for (const period of ['daily', 'weekly', 'overall']) {
      const adminBoard = await request(app.getHttpServer())
        .get(`/api/workforce/rankings/live?period=${period}`)
        .set('Cookie', adminCookie);
      expect(adminBoard.status).toBe(200);
      expect(adminBoard.body.leaderboard.length).toBeGreaterThanOrEqual(1);
      expect(adminBoard.body.config.activeWorkWeight).toBe(30);

      const empBoard = await request(app.getHttpServer())
        .get(`/api/workforce/rankings/live?period=${period}`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(empBoard.status).toBe(200);
      expect(empBoard.body.myEntry).toBeTruthy();
      expect(empBoard.body.myEntry.factors).toHaveLength(6);
      expect(empBoard.body.myEntry.reasons.length).toBeGreaterThan(0);

      const adminMatch = adminBoard.body.leaderboard.find(
        (e: { employeeId: string }) => e.employeeId === emp1Id,
      );
      expect(adminMatch.rank).toBe(empBoard.body.myEntry.rank);
      expect(adminMatch.productivityScore).toBe(empBoard.body.myEntry.productivityScore);
    }

    // 5. Verify saved historical SmartRankingSnapshot rows and Admin Activity Matrix
    const recalcRes = await request(app.getHttpServer())
      .post('/api/workforce/rankings/live/recalculate')
      .set('Cookie', adminCookie);
    expect(recalcRes.status).toBe(201);

    const empHistoryBoard = await request(app.getHttpServer())
      .get('/api/workforce/rankings/live?period=daily')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empHistoryBoard.status).toBe(200);
    expect(empHistoryBoard.body.history.length).toBeGreaterThanOrEqual(1);

    const matrixRes = await request(app.getHttpServer())
      .get('/api/workforce/activity-matrix')
      .set('Cookie', adminCookie);
    expect(matrixRes.status).toBe(200);
    expect(matrixRes.body.employees.length).toBeGreaterThanOrEqual(1);
    const empRow = matrixRes.body.employees.find(
      (e: { employeeId: string }) => e.employeeId === emp1Id,
    );
    expect(empRow).toBeTruthy();
    expect(empRow.daily).toBeTruthy();
    expect(empRow.weekly).toBeTruthy();
    expect(empRow.overall).toBeTruthy();
    expect(Array.isArray(empRow.sessionHistory)).toBe(true);
  });

  it('11. Configurable Idle Threshold drives live Active <-> Idle state across Monitoring & Smart Ranking', async () => {
    const devReg = await request(app.getHttpServer())
      .post('/api/devices/register')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ deviceName: 'Threshold-Check-Laptop', platform: 'windows' });
    expect(devReg.status).toBe(201);
    const threshDevId = devReg.body.device.id as string;
    const threshDevCred = devReg.body.deviceCredential as string;

    // Set organization idleThresholdSeconds to 20s
    const setRes = await request(app.getHttpServer())
      .patch('/api/organization/settings')
      .set('Cookie', adminCookie)
      .send({ idleThresholdSeconds: 20 });
    expect(setRes.status).toBe(200);
    expect(setRes.body.idleThresholdSeconds).toBe(20);

    // Clock in employee 1
    const inRes = await request(app.getHttpServer())
      .post('/api/tracking/clock-in')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', threshDevCred)
      .send({ deviceId: threshDevId, monitoringAcknowledged: true });
    expect(inRes.status).toBe(200);
    const sessionId = inRes.body.id as string;

    // 1. Send active heartbeat (secondsSinceLastInput: 4 < 20) -> ACTIVE in /dashboard/live & /rankings/live
    const activeHb = await request(app.getHttpServer())
      .post('/api/tracking/heartbeat')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', threshDevCred)
      .send({
        deviceId: threshDevId,
        sessionId,
        secondsSinceLastInput: 4,
        isIdle: false,
      });
    expect(activeHb.status).toBe(200);

    const liveActive = await request(app.getHttpServer())
      .get('/api/dashboard/live')
      .set('Cookie', adminCookie);
    expect(liveActive.status).toBe(200);
    const empLive1 = liveActive.body.employees.find(
      (e: { employeeId: string }) => e.employeeId === emp1Id,
    );
    expect(empLive1.activeClassification).toBe('ACTIVE');
    expect(empLive1.idleThresholdSeconds).toBe(20);

    // 2. Send idle heartbeat exceeding threshold (secondsSinceLastInput: 35 >= 20) -> transitions immediately to IDLE!
    const idleHb = await request(app.getHttpServer())
      .post('/api/tracking/heartbeat')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', threshDevCred)
      .send({
        deviceId: threshDevId,
        sessionId,
        secondsSinceLastInput: 35,
        isIdle: true,
      });
    expect(idleHb.status).toBe(200);
    expect(idleHb.body.liveStatus).toBe('IDLE');

    const [liveIdle, overviewIdle, rankIdle] = await Promise.all([
      request(app.getHttpServer()).get('/api/dashboard/live').set('Cookie', adminCookie),
      request(app.getHttpServer()).get('/api/dashboard/overview').set('Cookie', adminCookie),
      request(app.getHttpServer()).get('/api/workforce/rankings/live?period=daily').set('Cookie', adminCookie),
    ]);
    const empLive2 = liveIdle.body.employees.find(
      (e: { employeeId: string }) => e.employeeId === emp1Id,
    );
    expect(empLive2.activeClassification).toBe('IDLE');
    expect(empLive2.secondsSinceLastInput).toBeGreaterThanOrEqual(35);
    expect(overviewIdle.body.kpis.currentlyIdle).toBeGreaterThanOrEqual(1);
    const rankRow = rankIdle.body.leaderboard.find(
      (e: { employeeId: string }) => e.employeeId === emp1Id,
    );
    expect(rankRow.currentStatus).toBe('IDLE');

    // Cleanly clock out and restore default 300s threshold
    await request(app.getHttpServer())
      .post('/api/tracking/clock-out')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', threshDevCred)
      .send({ sessionId });

    await request(app.getHttpServer())
      .patch('/api/organization/settings')
      .set('Cookie', adminCookie)
      .send({ idleThresholdSeconds: 300 });
  });

  it('12. Team Management (2-4 members) & Combined Team Productivity Ranking', async () => {
    // Reject creating a team with fewer than 2 members
    const tooFewRes = await request(app.getHttpServer())
      .post('/api/workforce/teams')
      .set('Cookie', adminCookie)
      .send({
        name: 'Solo Team Rejected',
        memberEmployeeIds: [emp1Id],
      });
    expect(tooFewRes.status).toBe(400);

    // Create custom team assigning 2 employees (emp1Id + emp2Id)
    const teamRes = await request(app.getHttpServer())
      .post('/api/workforce/teams')
      .set('Cookie', adminCookie)
      .send({
        name: 'Team Alpha',
        objectives: 'Deliver combined backend & QA throughput.',
        memberEmployeeIds: [emp1Id, emp2Id],
      });
    expect(teamRes.status).toBe(201);
    expect(teamRes.body.name).toBe('Team Alpha');
    expect(teamRes.body.members).toHaveLength(2);
    const teamAlphaId = teamRes.body.id as string;

    // Fetch live rankings for Admin & Employee
    const [adminRankRes, empRankRes] = await Promise.all([
      request(app.getHttpServer()).get('/api/workforce/rankings/live?period=overall').set('Cookie', adminCookie),
      request(app.getHttpServer())
        .get('/api/workforce/rankings/live?period=overall')
        .set('Authorization', `Bearer ${emp1Token}`),
    ]);
    expect(adminRankRes.status).toBe(200);
    expect(empRankRes.status).toBe(200);

    const alphaEntry = adminRankRes.body.teamLeaderboard.find(
      (t: { teamId: string }) => t.teamId === teamAlphaId,
    );
    expect(alphaEntry).toBeTruthy();
    expect(alphaEntry.memberCount).toBe(2);
    expect(alphaEntry.reasons[0]).toContain('Team Alpha combined');

    // Assigned members are NOT listed separately in unassignedLeaderboard
    const unassignedIds = adminRankRes.body.unassignedLeaderboard.map(
      (e: { employeeId: string }) => e.employeeId,
    );
    expect(unassignedIds).not.toContain(emp1Id);
    expect(unassignedIds).not.toContain(emp2Id);

    // Combined active seconds equal exact sum of individual active seconds
    const ind1 = adminRankRes.body.leaderboard.find(
      (e: { employeeId: string }) => e.employeeId === emp1Id,
    );
    const ind2 = adminRankRes.body.leaderboard.find(
      (e: { employeeId: string }) => e.employeeId === emp2Id,
    );
    expect(alphaEntry.combinedActiveSeconds).toBe(
      (ind1?.activeSeconds ?? 0) + (ind2?.activeSeconds ?? 0),
    );
    expect(alphaEntry.combinedIdleSeconds).toBe(
      (ind1?.idleSeconds ?? 0) + (ind2?.idleSeconds ?? 0),
    );

    // Employee Portal preserves individual statistics (`myEntry`) alongside `myTeamEntry`
    expect(empRankRes.body.myEntry).toBeTruthy();
    expect(empRankRes.body.myEntry.employeeId).toBe(emp1Id);
    expect(empRankRes.body.myTeamEntry).toBeTruthy();
    expect(empRankRes.body.myTeamEntry.teamId).toBe(teamAlphaId);

    // Rename & verify team member PATCH endpoint
    const renameRes = await request(app.getHttpServer())
      .patch(`/api/workforce/teams/${teamAlphaId}/members`)
      .set('Cookie', adminCookie)
      .send({
        name: 'Team Alpha Prime',
        memberEmployeeIds: [emp1Id, emp2Id],
      });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.name).toBe('Team Alpha Prime');
  });

  it('enforces direct confirmation when unconfigured AND real payment provider confirmation, multi-employee custom bonuses, duplicate protection, monthly/lifetime totals, and HTML email delivery + resend', async () => {
    // 1. Without external payment provider keys configured, clicking Confirm succeeds directly as PAID
    const prevProvider = process.env.PAYMENT_PROVIDER;
    const prevStripeKey = process.env.STRIPE_SECRET_KEY;
    const prevStripeWebhook = process.env.STRIPE_WEBHOOK_SECRET;
    const prevStripeBase = process.env.STRIPE_API_BASE;
    process.env.PAYMENT_PROVIDER = '';
    process.env.STRIPE_SECRET_KEY = '';
    process.env.RAZORPAY_KEY_ID = '';

    const statusUnconf = await request(app.getHttpServer())
      .get('/api/workforce/bonuses/provider-status')
      .set('Cookie', adminCookie);
    expect(statusUnconf.status).toBe(200);
    expect(statusUnconf.body.payment.configured).toBe(false);

    const directSuccessRes = await request(app.getHttpServer())
      .post('/api/workforce/bonuses/payouts')
      .set('Cookie', adminCookie)
      .send({
        category: 'PERFORMANCE_BONUS',
        currency: 'INR',
        reason: 'Direct admin confirmation payout',
        recipients: [{ employeeId: emp1Id, amountCents: 250000 }],
      });
    expect(directSuccessRes.status).toBe(201);
    expect(directSuccessRes.body.confirmed).toBe(true);
    expect(directSuccessRes.body.batch.status).toBe('PAID');

    const overviewAfterDirect = await request(app.getHttpServer())
      .get('/api/workforce/bonuses/overview')
      .set('Cookie', adminCookie);
    expect(overviewAfterDirect.body.summary.paidCount).toBe(1);
    expect(overviewAfterDirect.body.summary.totalPaidCents).toBe(250000);
    expect(overviewAfterDirect.body.transactions[0].paymentStatus).toBe('PAID');

    // 2. Spin up a local Stripe-compatible Checkout verification server to test real REST + webhook HMAC confirmation
    let checkoutPaidState = false;
    const stripeSessions = new Map<string, any>();
    const stripeServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk.toString()));
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        if (req.method === 'POST' && req.url === '/v1/checkout/sessions') {
          const params = new URLSearchParams(body);
          const id = `cs_test_${crypto.randomBytes(6).toString('hex')}`;
          const pi = `pi_test_${crypto.randomBytes(6).toString('hex')}`;
          const session = {
            id,
            object: 'checkout.session',
            payment_intent: pi,
            url: `https://checkout.stripe.com/pay/${id}`,
            status: 'open',
            payment_status: 'unpaid',
            metadata: { batchId: params.get('metadata[batchId]') },
          };
          stripeSessions.set(id, session);
          res.statusCode = 200;
          res.end(JSON.stringify(session));
          return;
        }
        if (req.method === 'GET' && req.url?.startsWith('/v1/checkout/sessions/')) {
          const id = decodeURIComponent(req.url.replace('/v1/checkout/sessions/', ''));
          const session = stripeSessions.get(id);
          if (!session) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: { message: 'Session not found' } }));
            return;
          }
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              ...session,
              status: checkoutPaidState ? 'complete' : 'open',
              payment_status: checkoutPaidState ? 'paid' : 'unpaid',
            }),
          );
          return;
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ error: { message: 'Unsupported route' } }));
      });
    });

    await new Promise<void>((resolve) => stripeServer.listen(0, '127.0.0.1', () => resolve()));
    const stripeAddr = stripeServer.address() as net.AddressInfo;
    process.env.PAYMENT_PROVIDER = 'stripe';
    process.env.STRIPE_SECRET_KEY = 'sk_test_tekzow_integration_key';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_tekzow_integration_secret';
    process.env.STRIPE_API_BASE = `http://127.0.0.1:${stripeAddr.port}`;

    try {
      const emailsBefore = smtpServer.messages.length;
      const idemKey = `batch-test-${crypto.randomUUID()}`;

      // Employee role MUST NOT initiate bonus payouts
      const empSendForbidden = await request(app.getHttpServer())
        .post('/api/workforce/bonuses/payouts')
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          category: 'SPECIAL_BONUS',
          currency: 'INR',
          recipients: [{ employeeId: emp1Id, amountCents: 100000 }],
        });
      expect(empSendForbidden.status).toBe(403);

      // Admin sends multi-employee batch with custom amounts per employee
      const batch1Res = await request(app.getHttpServer())
        .post('/api/workforce/bonuses/payouts')
        .set('Cookie', adminCookie)
        .send({
          category: 'PERFORMANCE_BONUS',
          currency: 'INR',
          reason: 'Q4 enterprise delivery bonus',
          idempotencyKey: idemKey,
          recipients: [
            { employeeId: emp1Id, amountCents: 500000 }, // 5000.00 INR
            { employeeId: emp2Id, amountCents: 350000 }, // 3500.00 INR
          ],
        });
      expect(batch1Res.status).toBe(201);
      expect(batch1Res.body.idempotentReplay).toBe(false);
      expect(batch1Res.body.batch.status).toBe('PROCESSING');
      expect(batch1Res.body.checkoutUrl).toContain('checkout.stripe.com');
      const batch1Id = batch1Res.body.batch.id as string;
      const providerSessionId = batch1Res.body.batch.providerSessionId as string;

      // Duplicate submission with same idempotencyKey MUST replay safely without creating duplicate transactions
      const replayRes = await request(app.getHttpServer())
        .post('/api/workforce/bonuses/payouts')
        .set('Cookie', adminCookie)
        .send({
          category: 'PERFORMANCE_BONUS',
          currency: 'INR',
          idempotencyKey: idemKey,
          recipients: [
            { employeeId: emp1Id, amountCents: 500000 },
            { employeeId: emp2Id, amountCents: 350000 },
          ],
        });
      expect(replayRes.status).toBe(201);
      expect(replayRes.body.idempotentReplay).toBe(true);

      // Verify while unpaid -> MUST stay PROCESSING and NEVER mark PAID or send emails
      const preVerify = await request(app.getHttpServer())
        .post(`/api/workforce/bonuses/payouts/${batch1Id}/verify`)
        .set('Cookie', adminCookie);
      expect(preVerify.status).toBe(201);
      expect(preVerify.body.confirmed).toBe(false);
      expect(smtpServer.messages.length).toBe(emailsBefore);

      // Employee portal before Stripe confirmation shows PROCESSING on newest tx, while step-1 direct bonus (250000) stays PAID
      const empBeforeSummary = await request(app.getHttpServer())
        .get('/api/workforce/bonuses/my-summary')
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(empBeforeSummary.status).toBe(200);
      expect(empBeforeSummary.body.totalBonusesCount).toBe(1);
      expect(empBeforeSummary.body.lifetimeBonusCents).toBe(250000);
      expect(empBeforeSummary.body.transactions[0].paymentStatus).toBe('PROCESSING');

      // Invalid Stripe webhook signature MUST be rejected (400)
      const webhookPayload = JSON.stringify({
        id: 'evt_test_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: providerSessionId,
            payment_intent: 'pi_confirmed_1',
            payment_status: 'paid',
            metadata: { batchId: batch1Id },
          },
        },
      });
      const badWebhook = await request(app.getHttpServer())
        .post('/api/workforce/bonuses/webhook/stripe')
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', 't=12345,v1=deadbeef')
        .send(webhookPayload);
      expect(badWebhook.status).toBe(400);

      // Valid signed Stripe webhook confirms payment -> PAID + sends HTML email once per recipient
      checkoutPaidState = true;
      const ts = Math.floor(Date.now() / 1000);
      const validSig = crypto
        .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
        .update(`${ts}.${webhookPayload}`, 'utf8')
        .digest('hex');

      const goodWebhook = await request(app.getHttpServer())
        .post('/api/workforce/bonuses/webhook/stripe')
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', `t=${ts},v1=${validSig}`)
        .send(webhookPayload);
      expect(goodWebhook.status).toBe(201);
      expect(goodWebhook.body.confirmed).toBe(true);
      expect(smtpServer.messages.length).toBe(emailsBefore + 2);

      const lastEmailRaw = smtpServer.messages[smtpServer.messages.length - 1].raw;
      expect(lastEmailRaw).toContain('Bonus Payment Confirmed');
      expect(lastEmailRaw).toContain('Performance Bonus');
      expect(lastEmailRaw).toContain('TXN-');

      // Replaying the same webhook MUST NOT duplicate payouts or duplicate emails
      const dupWebhook = await request(app.getHttpServer())
        .post('/api/workforce/bonuses/webhook/stripe')
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', `t=${ts},v1=${validSig}`)
        .send(webhookPayload);
      expect(dupWebhook.status).toBe(201);
      expect(dupWebhook.body.alreadyPaid).toBe(true);
      expect(smtpServer.messages.length).toBe(emailsBefore + 2);

      // Send a SECOND bonus to the SAME employee (multiple times without restriction!) & confirm via /verify
      const batch2Res = await request(app.getHttpServer())
        .post('/api/workforce/bonuses/payouts')
        .set('Cookie', adminCookie)
        .send({
          category: 'FESTIVAL_BONUS',
          currency: 'INR',
          reason: 'Year-end celebration bonus',
          recipients: [{ employeeId: emp1Id, amountCents: 200000 }], // +2000.00 INR
        });
      expect(batch2Res.status).toBe(201);

      // Temporarily break SMTP on batch2 verification so email records FAILED, then test resend!
      process.env.SMTP_HOST = '';
      const verify2Res = await request(app.getHttpServer())
        .post(`/api/workforce/bonuses/payouts/${batch2Res.body.batch.id}/verify`)
        .set('Cookie', adminCookie);
      expect(verify2Res.status).toBe(201);
      expect(verify2Res.body.confirmed).toBe(true);

      const emp1Summary = await request(app.getHttpServer())
        .get('/api/workforce/bonuses/my-summary')
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(emp1Summary.status).toBe(200);
      expect(emp1Summary.body.totalBonusesCount).toBe(3);
      expect(emp1Summary.body.lifetimeBonusCents).toBe(950000); // 2500 + 5000 + 2000
      expect(emp1Summary.body.monthlyBonusCents).toBe(950000);
      expect(emp1Summary.body.latestBonus.category).toBe('FESTIVAL_BONUS');

      const failedTxId = batch2Res.body.transactions[0].id as string;
      // Restore SMTP and resend failed notification email
      process.env.SMTP_HOST = '127.0.0.1';
      const resendRes = await request(app.getHttpServer())
        .post(`/api/workforce/bonuses/transactions/${failedTxId}/resend-email`)
        .set('Cookie', adminCookie);
      expect(resendRes.status).toBe(201);
      expect(resendRes.body.sent).toBe(true);
      expect(smtpServer.messages.length).toBe(emailsBefore + 3);

      // Resending an already SENT email MUST be blocked (409) to prevent duplicates
      const dupEmailRes = await request(app.getHttpServer())
        .post(`/api/workforce/bonuses/transactions/${failedTxId}/resend-email`)
        .set('Cookie', adminCookie);
      expect(dupEmailRes.status).toBe(409);

      // Audit logs confirm BONUS_PAYOUT_CONFIRMED & BONUS_EMAIL_RESEND
      const audits = await prisma.auditLog.findMany({
        where: { organizationId: orgId, action: { in: ['BONUS_PAYOUT_CONFIRMED', 'BONUS_EMAIL_RESEND'] } },
      });
      expect(audits.length).toBeGreaterThanOrEqual(2);
    } finally {
      await new Promise<void>((resolve) => stripeServer.close(() => resolve()));
      process.env.PAYMENT_PROVIDER = prevProvider;
      process.env.STRIPE_SECRET_KEY = prevStripeKey;
      process.env.STRIPE_WEBHOOK_SECRET = prevStripeWebhook;
      process.env.STRIPE_API_BASE = prevStripeBase;
      process.env.SMTP_HOST = '127.0.0.1';
    }
  });

  it('supports Employee Goal Assignment, 5-min default active countdown, OVERDUE detection, submission/approval/rejection & HTML email notifications + resend', async () => {
    const emailsBefore = smtpServer.messages.length;

    // 1. Admin assigns goal -> auto-activated ACTIVE + GOAL_ASSIGNED email sent
    const assignRes = await request(app.getHttpServer())
      .post('/api/workforce/goals')
      .set('Cookie', adminCookie)
      .send({
        employeeId: emp1Id,
        title: 'Finalize Goal Automation Spec',
        description: 'Document and verify all PostgreSQL goal lifecycle transitions.',
        successCriteria: 'All tests green and evidence attached',
        activeDurationMinutes: 5,
      });
    expect(assignRes.status).toBe(201);
    expect(assignRes.body.status).toBe('ACTIVE');
    expect(assignRes.body.activeDurationMinutes).toBe(5);
    expect(smtpServer.messages.length).toBe(emailsBefore + 1);
    expect(smtpServer.messages[smtpServer.messages.length - 1].raw).toContain('New Goal Assigned');

    const goalId = assignRes.body.id as string;

    // 2. Employee updates progress -> submits completed goal -> SUBMITTED + GOAL_SUBMITTED email to Admin
    const progRes = await request(app.getHttpServer())
      .patch(`/api/workforce/goals/${goalId}/progress`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ progressPct: 60, evidenceNote: 'Draft verification complete' });
    expect(progRes.status).toBe(200);
    expect(progRes.body.progressPct).toBe(60);

    const submitRes = await request(app.getHttpServer())
      .post(`/api/workforce/goals/${goalId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ evidenceNote: 'PR #42 merged with passing tests' });
    expect(submitRes.status).toBe(201);
    expect(submitRes.body.status).toBe('SUBMITTED');
    expect(smtpServer.messages.length).toBe(emailsBefore + 2);
    expect(smtpServer.messages[smtpServer.messages.length - 1].raw).toContain(
      'Employee Submitted Completed Goal',
    );

    // 3. Admin rejects first submission -> GOAL_REJECTED email with reason
    const rejectRes = await request(app.getHttpServer())
      .post(`/api/workforce/goals/${goalId}/review`)
      .set('Cookie', adminCookie)
      .send({
        decision: 'REJECT_SUBMISSION',
        managerComment: 'Please attach screenshot artifact',
      });
    expect(rejectRes.status).toBe(201);
    expect(rejectRes.body.status).toBe('ACTIVE');
    expect(smtpServer.messages.length).toBe(emailsBefore + 3);
    expect(smtpServer.messages[smtpServer.messages.length - 1].raw).toContain(
      'Please attach screenshot artifact',
    );

    // 4. Employee resubmits -> Admin approves with broken SMTP (logs FAILED email), then resends cleanly!
    await request(app.getHttpServer())
      .post(`/api/workforce/goals/${goalId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ evidenceNote: 'Attached screenshot artifact + test report' });

    process.env.SMTP_HOST = '';
    const approveRes = await request(app.getHttpServer())
      .post(`/api/workforce/goals/${goalId}/review`)
      .set('Cookie', adminCookie)
      .send({
        decision: 'APPROVE_COMPLETED',
        managerComment: 'Verified and approved!',
      });
    expect(approveRes.status).toBe(201);
    expect(approveRes.body.status).toBe('COMPLETED');
    expect(approveRes.body.completedAt).toBeTruthy();

    const logsRes = await request(app.getHttpServer())
      .get('/api/workforce/goals/email-logs')
      .set('Cookie', adminCookie);
    expect(logsRes.status).toBe(200);
    const failedApproveLog = logsRes.body.find(
      (l: any) => l.goalId === goalId && l.eventType === 'GOAL_APPROVED' && l.status === 'FAILED',
    );
    expect(failedApproveLog).toBeTruthy();

    process.env.SMTP_HOST = '127.0.0.1';
    const resendRes = await request(app.getHttpServer())
      .post(`/api/workforce/goals/email-logs/${failedApproveLog.id}/resend`)
      .set('Cookie', adminCookie);
    expect(resendRes.status).toBe(201);
    expect(resendRes.body.status).toBe('SENT');

    // Duplicate resend on already SENT log MUST be rejected (409)
    const dupResend = await request(app.getHttpServer())
      .post(`/api/workforce/goals/email-logs/${failedApproveLog.id}/resend`)
      .set('Cookie', adminCookie);
    expect(dupResend.status).toBe(409);

    // 5. Past-deadline active goal automatically transitions to OVERDUE on listGoals
    const overdueGoal = await prisma.employeeGoal.create({
      data: {
        organizationId: orgId,
        employeeId: emp1Id,
        title: 'Past Deadline Check',
        description: 'Verify overdue status detection',
        successCriteria: 'Transitions to OVERDUE',
        status: 'ACTIVE',
        activeDurationMinutes: 5,
        activatedAt: new Date(Date.now() - 30 * 60_000),
        deadlineAt: new Date(Date.now() - 5 * 60_000),
        startDate: new Date(),
        targetDate: new Date(),
      },
    });
    const listAfterOverdue = await request(app.getHttpServer())
      .get('/api/workforce/goals')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(listAfterOverdue.status).toBe(200);
    const syncedOverdue = listAfterOverdue.body.find((g: any) => g.id === overdueGoal.id);
    expect(syncedOverdue.status).toBe('OVERDUE');
  });

  it('supports WhatsApp-Style Chat with strict employee DM isolation, groups, attachments, reactions, pins & read receipts', async () => {
    // 1. Re-activate emp2 (or create a fresh active peer employee) to test strict peer DM isolation
    const peerRes = await request(app.getHttpServer())
      .post('/api/employees')
      .set('Cookie', adminCookie)
      .send({
        fullName: 'Vikram Singh',
        email: 'vikram.chat@tekzow.com',
        employeeCode: 'TZ-CHAT-01',
        department: 'Engineering',
        designation: 'Backend Engineer',
        joiningDate: '2026-12-10',
        dailyTargetMinutes: 480,
        weeklyTargetMinutes: 2400,
        initialPassword: 'VikramPass!2026',
      });
    expect(peerRes.status).toBe(201);
    const peerEmpId = peerRes.body.id;

    // Employee directory MUST NOT list other employees for 1:1 DM or allow group creation
    const empDir = await request(app.getHttpServer())
      .get('/api/chat/directory')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empDir.status).toBe(200);
    expect(empDir.body.canCreateGroups).toBe(false);
    expect(empDir.body.employees).toEqual([]);
    expect(empDir.body.admins.length).toBeGreaterThanOrEqual(1);

    // Employee trying to message another employee directly MUST be rejected (403)
    const peerDmTry = await request(app.getHttpServer())
      .post('/api/chat/rooms/direct')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ employeeId: peerEmpId });
    expect(peerDmTry.status).toBe(403);

    // Employee trying to create a group MUST be rejected (403)
    const empGroupTry = await request(app.getHttpServer())
      .post('/api/chat/rooms/group')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ name: 'Unauthorized Group', memberEmployeeIds: [peerEmpId] });
    expect(empGroupTry.status).toBe(403);

    // Employee opens direct chat with Admin -> succeeds
    const empDirectRes = await request(app.getHttpServer())
      .post('/api/chat/rooms/direct')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({});
    expect(empDirectRes.status).toBe(201);
    const directRoomId = empDirectRes.body.id;

    // Upload a document attachment and send with idempotency key
    const sampleDoc = Buffer.from('Tekzow Sprint Spec v1.0', 'utf8');
    const uploadRes = await request(app.getHttpServer())
      .post('/api/chat/attachments/upload?fileName=sprint-spec.txt&mimeType=text/plain')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('Content-Type', 'application/octet-stream')
      .send(sampleDoc);
    expect(uploadRes.status).toBe(201);
    const attachmentId = uploadRes.body.id;

    const cid = 'e2e-idem-' + Date.now();
    const send1 = await request(app.getHttpServer())
      .post(`/api/chat/rooms/${directRoomId}/messages`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ body: 'Please review sprint spec https://tekzow.com/docs', clientMessageId: cid, attachmentIds: [attachmentId] });
    expect(send1.status).toBe(201);
    expect(send1.body.attachments).toHaveLength(1);
    expect(send1.body.linkUrl).toBe('https://tekzow.com/docs');

    // Duplicate clientMessageId returns same message without duplicating
    const sendDup = await request(app.getHttpServer())
      .post(`/api/chat/rooms/${directRoomId}/messages`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ body: 'Duplicate retry', clientMessageId: cid });
    expect(sendDup.status).toBe(201);
    expect(sendDup.body.id).toBe(send1.body.id);

    // Admin reads direct room -> read receipt updates to readCount = 1
    const readRes = await request(app.getHttpServer())
      .post(`/api/chat/rooms/${directRoomId}/read`)
      .set('Cookie', adminCookie);
    expect(readRes.status).toBe(201);
    expect(readRes.body.markedCount).toBeGreaterThanOrEqual(1);

    // Admin downloads attachment cleanly
    const dlRes = await request(app.getHttpServer())
      .get(`/api/chat/attachments/${attachmentId}/file`)
      .set('Cookie', adminCookie);
    expect(dlRes.status).toBe(200);

    // Admin creates Group with emp1 only; peer cannot access its messages or attachments
    const grpRes = await request(app.getHttpServer())
      .post('/api/chat/rooms/group')
      .set('Cookie', adminCookie)
      .send({
        name: 'Development Team',
        category: 'Development Team',
        description: 'Engineering sprint sync',
        memberEmployeeIds: [emp1Id],
      });
    expect(grpRes.status).toBe(201);
    const groupId = grpRes.body.id;

    const grpMsg = await request(app.getHttpServer())
      .post(`/api/chat/rooms/${groupId}/messages`)
      .set('Cookie', adminCookie)
      .send({ body: 'Welcome to Development Team channel!' });
    expect(grpMsg.status).toBe(201);

    const pinRes = await request(app.getHttpServer())
      .post(`/api/chat/messages/${grpMsg.body.id}/pin`)
      .set('Cookie', adminCookie)
      .send({ pinned: true });
    expect(pinRes.status).toBe(201);
    expect(pinRes.body.isPinned).toBe(true);

    const reactRes = await request(app.getHttpServer())
      .post(`/api/chat/messages/${grpMsg.body.id}/react`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ emoji: '👍' });
    expect(reactRes.status).toBe(201);
    expect(reactRes.body.reactions).toHaveLength(1);

    const searchRes = await request(app.getHttpServer())
      .get('/api/chat/search?q=Development%20Team')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.messages.length).toBeGreaterThanOrEqual(1);
  });

  it('prevents multi-tab double counting, excludes break and post-clockout activity, and reconciles totals across portals', async () => {
    const devRes = await request(app.getHttpServer())
      .post('/api/devices/register')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ deviceName: 'Test-MultiTab-PC', platform: 'windows' });
    expect(devRes.status).toBe(201);
    const localDeviceId = devRes.body.device.id as string;
    const localDeviceCred = devRes.body.deviceCredential as string;

    // Clock in with emp1's active device
    const clockInRes = await request(app.getHttpServer())
      .post('/api/tracking/clock-in')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', localDeviceCred)
      .send({ deviceId: localDeviceId, monitoringAcknowledged: true });
    expect(clockInRes.status).toBe(200);
    const sessionId = clockInRes.body.id as string;

    // Backdate clockInAt by 30s so we have 30s of real elapsed room
    await prisma.workSession.update({
      where: { id: sessionId },
      data: { clockInAt: new Date(Date.now() - 30_000) },
    });

    // Simulate two tabs submitting 20s + 20s (40s > 30s elapsed) simultaneously
    const batch1Id = crypto.randomUUID();
    const batch2Id = crypto.randomUUID();
    const actRes = await request(app.getHttpServer())
      .post('/api/tracking/activity')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', localDeviceCred)
      .set('X-Device-Id', localDeviceId)
      .send({
        batches: [
          {
            batchId: batch1Id,
            sessionId,
            recordedAt: new Date(Date.now() - 10_000).toISOString(),
            bucketSeconds: 20,
            keyboardCount: 5,
            mouseClickCount: 2,
            mouseMovementCount: 10,
            mouseScrollCount: 1,
            activeSeconds: 20,
            idleSeconds: 0,
            unclassifiedSeconds: 0,
          },
          {
            batchId: batch2Id,
            sessionId,
            recordedAt: new Date(Date.now() - 2_000).toISOString(),
            bucketSeconds: 20,
            keyboardCount: 5,
            mouseClickCount: 2,
            mouseMovementCount: 10,
            mouseScrollCount: 1,
            activeSeconds: 20,
            idleSeconds: 0,
            unclassifiedSeconds: 0,
          },
        ],
      });
    expect(actRes.status).toBe(200);
    expect(actRes.body.acceptedCount).toBe(2);

    const midSession = await prisma.workSession.findUnique({ where: { id: sessionId } });
    expect(midSession).toBeTruthy();
    // Total classified seconds must never exceed elapsed seconds (~30-31s)
    expect(
      (midSession!.activeSeconds ?? 0) +
        (midSession!.idleSeconds ?? 0) +
        (midSession!.unclassifiedSeconds ?? 0),
    ).toBeLessThanOrEqual(32);

    // Clock out and save final totals
    const clockOutRes = await request(app.getHttpServer())
      .post('/api/tracking/clock-out')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', localDeviceCred)
      .set('X-Device-Id', localDeviceId)
      .send({ sessionId });
    expect(clockOutRes.status).toBe(200);
    const savedActive = clockOutRes.body.activeSeconds as number;
    const savedIdle = clockOutRes.body.idleSeconds as number;
    const savedUncl = clockOutRes.body.unclassifiedSeconds as number;
    const savedNet = clockOutRes.body.netWorkSeconds as number;
    expect(savedActive + savedIdle + savedUncl).toBe(savedNet);

    // Attempt to submit an activity batch AFTER clock-out -> must NOT change saved totals
    const postBatchId = crypto.randomUUID();
    const postRes = await request(app.getHttpServer())
      .post('/api/tracking/activity')
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('X-Device-Credential', localDeviceCred)
      .set('X-Device-Id', localDeviceId)
      .send({
        batches: [
          {
            batchId: postBatchId,
            sessionId,
            recordedAt: new Date(Date.now() + 5_000).toISOString(),
            bucketSeconds: 15,
            keyboardCount: 99,
            mouseClickCount: 99,
            mouseMovementCount: 99,
            mouseScrollCount: 99,
            activeSeconds: 15,
            idleSeconds: 0,
            unclassifiedSeconds: 0,
          },
        ],
      });
    expect(postRes.status).toBe(200);
    expect(postRes.body.acceptedCount).toBe(0);

    const afterPostSession = await prisma.workSession.findUnique({ where: { id: sessionId } });
    expect(afterPostSession!.activeSeconds).toBe(savedActive);
    expect(afterPostSession!.idleSeconds).toBe(savedIdle);
    expect(afterPostSession!.unclassifiedSeconds).toBe(savedUncl);
    expect(afterPostSession!.netWorkSeconds).toBe(savedNet);
  });
});

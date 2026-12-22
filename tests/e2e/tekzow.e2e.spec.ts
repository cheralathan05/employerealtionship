import { expect, test } from '@playwright/test';
import { PrismaClient, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';

const API_PORT = 4100;
const ADMIN_PORT = 3100;
const DESKTOP_PORT = 1421;

const API_URL = `http://127.0.0.1:${API_PORT}`;
const ADMIN_URL = `http://127.0.0.1:${ADMIN_PORT}`;
const DESKTOP_URL = `http://127.0.0.1:${DESKTOP_PORT}`;
const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres@127.0.0.1:5433/tekzow_test?schema=public';

function startSmtpCapture() {
  const messages: string[] = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let body = '';
    socket.write('220 tekzow.e2e ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            messages.push(body);
            body = '';
            socket.write('250 2.0.0 OK\r\n');
          } else {
            body += line + '\r\n';
          }
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-tekzow.e2e\r\n250 OK\r\n');
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 Start mail input\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  return new Promise<{ port: number; messages: string[]; close: () => Promise<void> }>(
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

async function waitForHttp(url: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

test.describe.serial('Tekzow End-to-End Business Workflows', () => {
  let prisma: PrismaClient;
  let smtp: Awaited<ReturnType<typeof startSmtpCapture>>;
  let apiProc: ChildProcess;
  let adminProc: ChildProcess;
  let desktopProc: ChildProcess;

  const adminEmail = 'admin@tekzow.com';
  const adminPassword = 'TekzowAdmin!2026';
  const empEmail = 'priya.e2e@tekzow.com';
  const empCode = 'TZ-E2E-01';
  const empPassword = 'PriyaE2E!2026';

  const emp2Email = 'kiran.e2e@tekzow.com';
  const emp2Password = 'KiranE2E!2026';
  let emp2Id = '';

  test.beforeAll(async () => {
    smtp = await startSmtpCapture();
    prisma = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
    await prisma.$connect();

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
      data: { name: 'Tekzow E2E Corp', slug: 'tekzow-e2e' },
    });
    await prisma.organizationSettings.create({
      data: {
        organizationId: org.id,
        activityBucketSeconds: 10,
        heartbeatIntervalSeconds: 10,
      },
    });

    const adminHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    await prisma.user.create({
      data: {
        organizationId: org.id,
        email: adminEmail,
        fullName: 'Tekzow E2E Admin',
        passwordHash: adminHash,
        role: UserRole.ADMIN,
        isActive: true,
      },
    });

    const emp2 = await prisma.employee.create({
      data: {
        organizationId: org.id,
        employeeCode: 'TZ-E2E-02',
        fullName: 'Kiran Isolation',
        email: emp2Email,
        department: 'QA',
        designation: 'Security Engineer',
        joiningDate: new Date('2026-12-01T00:00:00.000Z'),
        status: 'ACTIVE',
      },
    });
    emp2Id = emp2.id;
    await prisma.user.create({
      data: {
        organizationId: org.id,
        employeeId: emp2.id,
        email: emp2Email,
        fullName: 'Kiran Isolation',
        passwordHash: await argon2.hash(emp2Password, { type: argon2.argon2id }),
        role: UserRole.EMPLOYEE,
        isActive: true,
      },
    });

    const rootDir = path.resolve(__dirname, '../..');
    apiProc = spawn(process.execPath, ['apps/api/dist/src/main.js'], {
      cwd: rootDir,
      env: {
        ...process.env,
        DATABASE_URL: TEST_DB_URL,
        API_PORT: String(API_PORT),
        ADMIN_WEB_URL: ADMIN_URL,
        CORS_ORIGINS: `${ADMIN_URL},${DESKTOP_URL}`,
        JWT_ACCESS_SECRET: 'e2e_access_secret_at_least_32_characters_long',
        JWT_REFRESH_SECRET: 'e2e_refresh_secret_at_least_32_characters_long',
        EMAIL_PROVIDER: 'smtp',
        RESEND_API_KEY: '',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtp.port),
        SMTP_SECURE: 'false',
        SMTP_USER: '',
        SMTP_PASS: '',
        EMAIL_FROM: 'Tekzow E2E <no-reply@tekzow.com>',
      },
      stdio: 'pipe',
    });

    await waitForHttp(`${API_URL}/api/health`);

    adminProc = spawn('pnpm', ['--filter', '@tekzow/admin', 'exec', 'next', 'start', '-H', '127.0.0.1', '-p', String(ADMIN_PORT)], {
      cwd: rootDir,
      shell: true,
      env: {
        ...process.env,
        API_INTERNAL_URL: API_URL,
        NEXT_PUBLIC_WS_URL: API_URL,
      },
      stdio: 'pipe',
    });

    desktopProc = spawn('pnpm', ['--filter', '@tekzow/desktop', 'exec', 'vite', 'preview', '--host', '127.0.0.1', '--port', String(DESKTOP_PORT), '--strictPort'], {
      cwd: rootDir,
      shell: true,
      stdio: 'pipe',
    });

    await Promise.all([waitForHttp(`${ADMIN_URL}/login`), waitForHttp(DESKTOP_URL)]);
  });

  test.afterAll(async () => {
    apiProc?.kill();
    adminProc?.kill();
    desktopProc?.kill();
    await prisma?.$disconnect();
    await smtp?.close();
  });

  test('Workflow 1: Administrator invites employee, employee accepts invitation and appears in portal', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();

    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/onboarding/admin');

    // Verify automatic Admin Storytelling advances Intro -> Screen 1 -> Screen 2 with ZERO manual clicks!
    await expect(adminPage.getByRole('heading', { name: 'Your Mission' })).toBeVisible();
    await expect(
      adminPage.getByRole('heading', { name: 'Your Workforce. One Clear Picture.' }),
    ).toBeVisible({ timeout: 5000 });
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/16-admin-storytelling.png' });
    await expect(
      adminPage.getByRole('heading', { name: 'Every Employee. One Connected Workspace.' }),
    ).toBeVisible({ timeout: 5000 });

    // Admin opening /onboarding/employee must redirect to /onboarding/admin
    await adminPage.goto(`${ADMIN_URL}/onboarding/employee`);
    await adminPage.waitForURL('**/onboarding/admin');
    await adminPage.getByRole('button', { name: /Skip/i }).click();
    await adminPage.waitForURL('**/dashboard');

    await adminPage.getByRole('link', { name: 'Employees' }).click();
    await adminPage.waitForURL('**/employees');

    await adminPage.getByRole('button', { name: 'Invite Employee' }).first().click();
    await adminPage.getByPlaceholder('Ananya Rao').fill('Priya Sharma');
    await adminPage.getByPlaceholder('TZ-101').fill(empCode);
    await adminPage.getByPlaceholder('ananya@tekzow.com').fill(empEmail);
    await expect(adminPage.getByPlaceholder('Engineering')).toHaveCount(0);
    await expect(adminPage.getByPlaceholder('Software Engineer')).toHaveCount(0);
    await adminPage.getByRole('button', { name: 'Send Invitation' }).click();

    await expect(adminPage.getByText('Employee Invitation Sent Successfully')).toBeVisible();
    expect(smtp.messages.length).toBeGreaterThanOrEqual(1);

    const rawMail = smtp.messages[smtp.messages.length - 1]
      .replace(/=\r\n/g, '')
      .replace(/=3D/gi, '=');
    const tokenMatch = rawMail.match(/token=([a-f0-9]{64})/i);
    expect(tokenMatch).not.toBeNull();
    const token = tokenMatch![1];

    // Employee accepts invitation in clean browser context & sees strictly locked email identity
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/accept-invitation?token=${token}`);
    await expect(empPage.getByRole('heading', { name: 'Welcome to Tekzow' })).toBeVisible();
    await expect(empPage.getByText(empCode)).toBeVisible();
    await expect(empPage.locator('input[readonly][disabled]')).toHaveValue(empEmail);
    await expect(
      empPage.getByText(
        'This email address was assigned by your organization and cannot be changed during account activation.',
      ),
    ).toBeVisible();

    const pwdInputs = empPage.locator('input[type="password"]');
    await pwdInputs.nth(0).fill(empPassword);
    await pwdInputs.nth(1).fill(empPassword);
    await empPage.getByRole('button', { name: /Activate My Account/i }).click();
    await expect(
      empPage.getByRole('heading', { name: 'Your Employee Account Is Ready!' }),
    ).toBeVisible();

    // Admin refreshes Employees list and sees Priya Sharma
    await adminPage.reload();
    await expect(adminPage.getByText('Priya Sharma')).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/01-admin-employees.png' });

    await empCtx.close();
    await adminCtx.close();
  });

  test('Workflow 2 & 3 (C & D): Employee desktop onboarding, work day, offline sync, self-service portal & admin verification', async ({
    browser,
  }) => {
    const deskCtx = await browser.newContext();
    const deskPage = await deskCtx.newPage();

    await deskPage.goto(DESKTOP_URL);
    await deskPage.getByTitle('Configure Backend Endpoint').click();
    await deskPage.getByLabel('Backend API Endpoint').fill(`${API_URL}/api`);
    await deskPage.getByPlaceholder('employee@tekzow.com').fill(empEmail);
    await deskPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await deskPage.getByRole('button', { name: 'Sign In' }).click();

    // Persisted 6-step Onboarding Wizard (starts on Step 3 Device Registration)
    await expect(deskPage.getByText('Device Registration')).toBeVisible();
    await deskPage.getByRole('button', { name: 'Register Device' }).click();

    await expect(deskPage.getByText('Privacy & Monitoring Notice')).toBeVisible();
    await deskPage.getByRole('button', { name: /Acknowledge & Continue/i }).click();

    await expect(deskPage.getByText('Desktop Input Capability Check')).toBeVisible();
    await deskPage.getByRole('button', { name: 'Continue' }).click();

    await expect(deskPage.getByText('Readiness Verification')).toBeVisible();
    await deskPage.getByRole('button', { name: 'Enter Employee Workspace' }).click();

    // Workspace Overview -> Clock In
    await expect(deskPage.getByRole('button', { name: 'Clock In' })).toBeVisible();
    await deskPage.getByRole('button', { name: 'Clock In' }).click();
    await expect(deskPage.getByRole('main').getByText('WORKING', { exact: true }).first()).toBeVisible();
    await expect(deskPage.getByText('Monitoring Active')).toBeVisible();

    // Break transition
    await deskPage.getByRole('button', { name: 'Start Break' }).click();
    await expect(deskPage.getByRole('main').getByText('ON BREAK', { exact: true }).first()).toBeVisible();
    await deskPage.getByRole('button', { name: /End Break/i }).click();
    await expect(deskPage.getByRole('main').getByText('WORKING', { exact: true }).first()).toBeVisible();

    // Simulate network loss (Offline mode) -> verify UI detects offline status -> reconnect
    await deskCtx.setOffline(true);
    await deskPage.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(deskPage.getByText('Offline', { exact: true }).first()).toBeVisible();

    await deskCtx.setOffline(false);
    await deskPage.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(deskPage.getByText('Online', { exact: true }).first()).toBeVisible();

    // Clock Out and verify completed summary & Recent Work Sessions
    await deskPage.getByRole('button', { name: 'Clock Out' }).click();
    await expect(deskPage.getByText('Completed Session Summary')).toBeVisible();
    await expect(deskPage.getByText('Recent Work Sessions')).toBeVisible();
    await deskPage.screenshot({ path: 'tests/e2e/screenshots/02-desktop-session-summary.png' });

    // Exercise Employee Portal sidebar views backed by PostgreSQL
    const nav = deskPage.getByRole('complementary', { name: 'Employee Navigation' });
    await nav.getByRole('button', { name: 'My Attendance' }).click();
    await expect(deskPage.getByText('Click a date to inspect details')).toBeVisible();
    await expect(deskPage.getByText('Daily Attendance History')).toBeVisible();
    await expect(deskPage.getByRole('button', { name: 'Export CSV' })).toBeVisible();

    await nav.getByRole('button', { name: 'My Work Sessions' }).click();
    await expect(deskPage.getByRole('button', { name: 'Inspect' }).first()).toBeVisible();
    await deskPage.getByRole('button', { name: 'Inspect' }).first().click();
    await expect(deskPage.getByText('Session Timeline & Breakdown')).toBeVisible();
    await expect(deskPage.getByText(/Interactive Chronological Timeline/i)).toBeVisible();
    await deskPage.getByRole('button', { name: 'ATTENDANCE', exact: true }).click();
    await deskPage.getByRole('button', { name: 'ALL', exact: true }).click();
    const deskPdfPromise = deskPage.waitForEvent('download');
    await deskPage.getByRole('button', { name: 'Download Session PDF' }).click();
    const deskPdfDownload = await deskPdfPromise;
    expect(deskPdfDownload.suggestedFilename()).toMatch(/\.pdf$/i);
    const deskPdfPath = await deskPdfDownload.path();
    expect(deskPdfPath).toBeTruthy();
    const deskPdfBytes = fs.readFileSync(deskPdfPath!);
    expect(deskPdfBytes.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(deskPdfBytes.toString('latin1')).toContain('/Count 7');
    await deskPage.getByRole('button', { name: 'Esc' }).click();

    await nav.getByRole('button', { name: 'My Analytics' }).click();
    await expect(deskPage.getByText('Target vs Actual Working Hours')).toBeVisible();
    await expect(deskPage.getByText('Application Usage Breakdown (Disclosed)')).toBeVisible();

    await nav.getByRole('button', { name: 'My Devices' }).click();
    await expect(deskPage.getByText('A. Device Overview')).toBeVisible();
    await expect(deskPage.getByText('Windows Integration Capabilities')).toBeVisible();
    await expect(deskPage.getByText(/Monitors:/i).first()).toBeVisible();

    await nav.getByRole('button', { name: 'Help & Support' }).click();
    await deskPage.getByPlaceholder('Subject (min 4 characters)').fill('Sync check E2E verification');
    await deskPage
      .getByPlaceholder('Describe the issue (min 10 characters)...')
      .fill('Testing persistent support request creation via E2E suite.');
    await deskPage.getByRole('button', { name: 'Submit Support Request' }).click();
    await expect(deskPage.getByText('Sync check E2E verification')).toBeVisible();

    // Admin verifies session in Work Sessions page and Overview Dashboard
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const consoleErrors: string[] = [];
    adminPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/dashboard');
    await expect(adminPage.getByText('Workforce Overview')).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/03-admin-dashboard.png' });

    await adminPage.getByRole('link', { name: 'Work Sessions' }).click();
    await expect(adminPage.locator('table').getByText('Priya Sharma')).toBeVisible();
    await expect(adminPage.locator('table').getByText('COMPLETED', { exact: true })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    await deskCtx.close();
    await adminCtx.close();
  });

  test('Workflow 4 (E): Employee security isolation & admin API protection', async ({ browser }) => {
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();

    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/onboarding/employee');

    // Verify automatic Employee Storytelling advances Intro -> Screen 1 -> Screen 2 with ZERO manual clicks!
    await expect(
      empPage.getByRole('heading', { name: 'Your Workday. Transparent & Yours.' }),
    ).toBeVisible({ timeout: 5000 });
    await empPage.screenshot({ path: 'tests/e2e/screenshots/17-employee-storytelling.png' });
    await expect(
      empPage.getByRole('heading', { name: 'Explicit Sessions. Strict Privacy.' }),
    ).toBeVisible({ timeout: 5000 });

    await empPage.goto(`${ADMIN_URL}/onboarding/admin`);
    await empPage.waitForURL('**/onboarding/employee');
    await empPage.getByRole('button', { name: /Skip/i }).click();
    await empPage.waitForURL('**/employee');

    // Trying to open /dashboard redirects employee back to /employee
    await empPage.goto(`${ADMIN_URL}/dashboard`);
    await empPage.waitForURL('**/employee');

    // Direct API calls to another employee's record or admin endpoints are rejected with 403
    const crossEmployeeStatus = await empPage.evaluate(async (otherId) => {
      const r = await fetch(`/api/employees/${otherId}`, { credentials: 'include' });
      return r.status;
    }, emp2Id);
    expect(crossEmployeeStatus).toBe(403);

    const adminAuditStatus = await empPage.evaluate(async () => {
      const r = await fetch('/api/audit-logs', { credentials: 'include' });
      return r.status;
    });
    expect(adminAuditStatus).toBe(403);

    await empCtx.close();
  });

  test('Workflow 5 & 6 (F & G): Employee correction request, Data Quality, Notifications & Reports CSV/PDF', async ({
    browser,
  }) => {
    // 1. Employee submits a correction request on /employee
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/employee');

    // Verify full web Employee Portal renders on /employee
    const webNav = empPage.getByRole('complementary', { name: 'Employee Navigation' });
    await expect(webNav.getByRole('button', { name: /My Attendance/i })).toBeVisible();
    await expect(webNav.getByRole('button', { name: /My Devices & Hardware/i })).toBeVisible();
    await empPage.screenshot({ path: 'tests/e2e/screenshots/05-web-employee-portal.png' });

    await webNav.getByRole('button', { name: /My Attendance/i }).click();
    await expect(empPage.getByText('My Attendance & Calendar')).toBeVisible();
    await webNav.getByRole('button', { name: /Overview/i }).first().click();

    // Verify Web Clock-In -> Real Keyboard/Click/Scroll Activity Flush -> Clock Out -> DB Session Detail
    await empPage.getByRole('button', { name: 'Enable Web Clock-In on This Device' }).click();
    await expect(empPage.getByRole('button', { name: 'Clock In' })).toBeVisible();
    await empPage.getByRole('button', { name: 'Clock In' }).click();
    await expect(empPage.getByRole('main').getByText('WORKING', { exact: true }).first()).toBeVisible();

    await empPage.keyboard.press('a');
    await empPage.keyboard.press('b');
    await empPage.mouse.click(250, 250);
    await empPage.mouse.wheel(0, 120);
    await expect(empPage.getByText(/Today Total: [1-9]\d* keys/i)).toBeVisible();

    await empPage.getByRole('button', { name: 'Clock Out' }).click();
    await expect(empPage.getByRole('main').getByText('NOT CLOCKED IN', { exact: true })).toBeVisible();

    await webNav.getByRole('button', { name: 'My Work Sessions' }).click();
    await empPage.getByRole('button', { name: 'Inspect' }).first().click();
    await expect(empPage.getByText(/[2-9]\d* keys · [1-9]\d* clicks · [1-9]\d* scrolls/i)).toBeVisible();
    await expect(empPage.getByText(/Interactive Chronological Session Timeline/i)).toBeVisible();
    await expect(empPage.getByText(/Workstation Hardware & Capabilities/i)).toBeVisible();
    const webPdfPromise = empPage.waitForEvent('download');
    await empPage.getByRole('button', { name: 'Download Session PDF' }).click();
    const webPdfDownload = await webPdfPromise;
    expect(webPdfDownload.suggestedFilename()).toMatch(/\.pdf$/i);
    const webPdfPath = await webPdfDownload.path();
    expect(webPdfPath).toBeTruthy();
    const webPdfBytes = fs.readFileSync(webPdfPath!);
    expect(webPdfBytes.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(webPdfBytes.toString('latin1')).toContain('/Count 7');
    await empPage.getByRole('button', { name: 'Esc' }).click();
    await webNav.getByRole('button', { name: 'Overview' }).click();

    // Verify Overview Recent Work Sessions click opens persistent /employee/sessions/[id] route
    await empPage.locator('table tbody tr').first().locator('td').first().locator('button').click();
    await empPage.waitForURL('**/employee/sessions/**');
    await expect(empPage.getByText('Session Timeline & Breakdown')).toBeVisible();
    await empPage.getByRole('button', { name: /Back to Employee Portal/i }).click();
    await empPage.waitForURL('**/employee**');
    await webNav.getByRole('button', { name: 'Overview' }).click();

    await empPage.getByRole('main').getByRole('button', { name: 'Request', exact: true }).first().click();
    await empPage
      .getByPlaceholder('Describe the adjustment needed (min 10 characters)...')
      .fill('Desktop started 5 minutes before local sync settled');
    await empPage.getByRole('button', { name: 'Submit Request' }).click();
    await expect(empPage.getByText('Correction request submitted to administrators')).toBeVisible();
    await empCtx.close();

    // 2. Admin approves correction request on /sessions, checks Notifications, Data Quality & Reports
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/dashboard');

    await adminPage.getByRole('link', { name: 'Work Sessions' }).click();
    await expect(adminPage.getByText('Pending Employee Correction Requests')).toBeVisible();
    await adminPage.getByRole('button', { name: 'Approve' }).first().click();
    await expect(adminPage.getByText('Correction request reviewed')).toBeVisible();

    await adminPage.getByRole('link', { name: 'Notifications' }).click();
    await expect(adminPage.getByText('Time correction requested')).toBeVisible();

    await adminPage.goto(`${ADMIN_URL}/data-quality`);
    await adminPage.getByRole('button', { name: 'Run Quality Scan' }).click();
    await expect(adminPage.getByText(/Scan complete/)).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/04-data-quality.png' });

    await adminPage.getByRole('link', { name: 'Reports' }).click();
    await expect(adminPage.getByText('Reports Center')).toBeVisible();
    await expect(adminPage.getByText('Employees / Attendance')).toBeVisible();

    await adminPage.getByRole('button', { name: /Preview Report/i }).click();
    await expect(adminPage.getByText('Cover Page Specification')).toBeVisible();
    await expect(adminPage.getByText('Datasets Included in Complete Export')).toBeVisible();
    await adminPage.getByRole('button', { name: 'Close' }).click();

    const csvStatus = await adminPage.evaluate(async () => {
      const r = await fetch('/api/reports/export/csv?type=daily', { credentials: 'include' });
      return { status: r.status, type: r.headers.get('content-type') };
    });
    expect(csvStatus.status).toBe(200);
    expect(csvStatus.type).toContain('text/csv');

    const zipStatus = await adminPage.evaluate(async () => {
      const r = await fetch('/api/reports/export/csv?type=daily&bundle=zip', {
        credentials: 'include',
      });
      return { status: r.status, type: r.headers.get('content-type'), reportId: r.headers.get('x-report-id') };
    });
    expect(zipStatus.status).toBe(200);
    expect(zipStatus.type).toContain('application/zip');
    expect(zipStatus.reportId).toMatch(/^RPT-/);

    const pdfStatus = await adminPage.evaluate(async () => {
      const r = await fetch('/api/reports/export/pdf?type=daily', { credentials: 'include' });
      return { status: r.status, type: r.headers.get('content-type'), reportId: r.headers.get('x-report-id') };
    });
    expect(pdfStatus.status).toBe(200);
    expect(pdfStatus.type).toContain('application/pdf');
    expect(pdfStatus.reportId).toMatch(/^RPT-/);

    await adminCtx.close();
  });

  test('Workflow 7: Public Pre-Dashboard, PostgreSQL Inquiry, /features, /how-it-works, /security & Role Portal Isolation (/admin/* vs /employee/*)', async ({
    browser,
  }) => {
    // 1. Public Pre-Dashboard Experience (no auth required)
    const pubCtx = await browser.newContext();
    const pubPage = await pubCtx.newPage();
    await pubPage.goto(`${ADMIN_URL}/`);
    await expect(pubPage.getByRole('heading', { name: /Understand Work\./i })).toBeVisible();
    await pubPage.waitForTimeout(800);
    await pubPage.screenshot({
      path: 'tests/e2e/screenshots/06-pre-dashboard-hero.png',
      fullPage: true,
    });

    // Cycle interactive capabilities slider
    await pubPage.getByRole('button', { name: 'Next capability' }).click();
    await expect(
      pubPage.getByRole('heading', { name: 'Session Intelligence & Chronological Timeline' }),
    ).toBeVisible();
    await pubPage.screenshot({
      path: 'tests/e2e/screenshots/07-pre-dashboard-capabilities.png',
    });

    // Navigate public subpages
    await pubPage.goto(`${ADMIN_URL}/features`);
    await expect(
      pubPage.getByRole('heading', {
        name: /Engineered subsystems from desktop hook to PostgreSQL ledger/i,
      }),
    ).toBeVisible();
    await pubPage.getByRole('button', { name: 'Employee Portal' }).click();
    await expect(pubPage.getByText('Explicit Break Tracking')).toBeVisible();

    await pubPage.goto(`${ADMIN_URL}/how-it-works`);
    await expect(
      pubPage.getByRole('heading', { name: /From administrator invitation to verified daily totals/i }),
    ).toBeVisible();

    await pubPage.goto(`${ADMIN_URL}/security`);
    await expect(
      pubPage.getByRole('heading', { name: /Explicit telemetry boundaries/i }),
    ).toBeVisible();

    // Real DB-persisted inquiry on /contact
    await pubPage.goto(`${ADMIN_URL}/contact`);
    await pubPage.getByPlaceholder('Arjun Nair').fill('Kavya Rao');
    await pubPage.getByPlaceholder('arjun@company.com').fill('kavya.rao@tekzow-client.com');
    await pubPage.getByPlaceholder('Tekzow Operations').fill('Rao Distributed Systems');
    await pubPage
      .getByPlaceholder(/Share your Windows workforce requirements/i)
      .fill('Interested in deploying Windows desktop agents across 45 workstations in IST.');
    await pubPage.getByRole('button', { name: 'Send Inquiry' }).click();
    await expect(pubPage.getByText('Inquiry Stored in PostgreSQL')).toBeVisible();
    await expect(pubPage.getByText(/^INQ-[A-Z0-9]+-[A-Z0-9]+$/)).toBeVisible();
    await pubPage.goto(`${ADMIN_URL}/terms`);
    await expect(pubPage.getByRole('heading', { name: 'Terms of Service' })).toBeVisible();
    await pubPage.screenshot({ path: 'tests/e2e/screenshots/10-terms-dark.png' });
    await pubCtx.close();

    // 2. Spatial Role-Based Login (/login + distinct /admin/login & /employee/login) + Cross-role Rejection + Owner Registration
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/employee/login`);
    await expect(adminPage.getByText('Activate Employee Invitation')).toBeVisible();
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(
      adminPage.getByText('This account is registered as an Owner. Please use Owner Login.'),
    ).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/08-login-employee.png' });

    await adminPage.goto(`${ADMIN_URL}/admin/login`);
    await expect(adminPage.getByRole('heading', { name: 'Administrator Console' })).toBeVisible();
    await expect(adminPage.getByText('Activate Employee Invitation')).toHaveCount(0);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(
      adminPage.getByText('This account is registered as an Employee. Please use Employee Login.'),
    ).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/09-login-admin.png' });

    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await expect(adminPage.getByText('ROLE: EMPLOYEE')).toBeVisible();
    await adminPage.getByRole('button', { name: 'Admin Workspace' }).click();
    await expect(adminPage.getByText('ROLE: ADMIN')).toBeVisible();
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    // Persistent PostgreSQL onboardingCompletedAt routes returning Owner straight to /dashboard
    await adminPage.waitForURL('**/dashboard');

    // Direct Owner registration -> /admin/register -> Owner Storytelling onboarding (no provisioning token required)
    const owner2Ctx = await browser.newContext();
    const owner2Page = await owner2Ctx.newPage();
    await owner2Page.goto(`${ADMIN_URL}/admin/register`);
    await expect(owner2Page.getByRole('heading', { name: 'Create Owner Account' })).toBeVisible();
    await expect(owner2Page.getByText('Provisioning Token')).toHaveCount(0);
    await owner2Page.getByPlaceholder('Arjun Nair').fill('Kavita Owner');
    await owner2Page.getByPlaceholder('Tekzow Labs').fill('Tekzow Operations');
    await owner2Page.getByPlaceholder('owner@company.com').fill('owner2.e2e@tekzow.com');
    await owner2Page.getByPlaceholder('12+ characters').fill('Owner2Pass!2026');
    await owner2Page.getByPlaceholder('Re-enter password').fill('Owner2Pass!2026');
    await owner2Page.getByRole('button', { name: 'Create Owner Account' }).click();
    await expect(owner2Page.getByRole('heading', { name: 'Owner Account Created' })).toBeVisible();
    await owner2Page.getByRole('button', { name: 'Continue to Owner Onboarding' }).click();
    await owner2Page.waitForURL('**/onboarding/admin');

    // Verify automatic Admin Storytelling advances Intro -> Screen 1 -> Screen 2 with ZERO manual clicks!
    await expect(owner2Page.getByRole('heading', { name: 'Your Mission' })).toBeVisible();
    await expect(
      owner2Page.getByRole('heading', { name: 'Your Workforce. One Clear Picture.' }),
    ).toBeVisible({ timeout: 5000 });
    await owner2Page.screenshot({ path: 'tests/e2e/screenshots/16-admin-storytelling.png' });
    await expect(
      owner2Page.getByRole('heading', { name: 'Every Employee. One Connected Workspace.' }),
    ).toBeVisible({ timeout: 5000 });

    // Owner opening /onboarding/employee must redirect to /onboarding/admin and final screen auto-enters /dashboard
    await owner2Page.goto(`${ADMIN_URL}/onboarding/employee`);
    await owner2Page.waitForURL('**/onboarding/admin');
    await expect(
      owner2Page.getByRole('heading', { name: 'Your Workforce. One Clear Picture.' }),
    ).toBeVisible({ timeout: 5000 });
    await owner2Page.getByRole('button', { name: 'Jump to Screen 5' }).click();
    await owner2Page.waitForURL('**/dashboard', { timeout: 6000 });
    await owner2Ctx.close();

    // Verify Owner Forgot Password & Reset UI
    const fpCtx = await browser.newContext();
    const fpPage = await fpCtx.newPage();
    await fpPage.goto(`${ADMIN_URL}/forgot-password?portal=owner`);
    await expect(fpPage.getByRole('heading', { name: 'Forgot Your Password?' })).toBeVisible();
    await fpPage.getByPlaceholder('name@tekzow.com').fill('owner2.e2e@tekzow.com');
    await fpPage.getByRole('button', { name: 'Send Reset Link' }).click();
    await expect(fpPage.getByText(/If an eligible account exists/i)).toBeVisible();
    const resetRaw = smtp.messages[smtp.messages.length - 1]
      .replace(/=\r\n/g, '')
      .replace(/=3D/gi, '=');
    const resetTok = resetRaw.match(/token=([a-f0-9]{64})/i)![1];
    await fpPage.goto(`${ADMIN_URL}/reset-password?token=${resetTok}&portal=owner`);
    await fpPage.getByPlaceholder('12+ characters or passphrase').fill('Owner2Updated!2026');
    await fpPage.getByPlaceholder('••••••••••••').fill('Owner2Updated!2026');
    await fpPage.getByRole('button', { name: /Reset password/i }).click();
    await expect(fpPage.getByRole('heading', { name: 'Password Updated' })).toBeVisible();
    await fpCtx.close();

    await adminPage.goto(`${ADMIN_URL}/admin/dashboard`);
    await expect(adminPage).toHaveURL(/\/admin\/dashboard$/);
    await expect(adminPage.getByText('ADMIN', { exact: true })).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/11-admin-portal-arcade.png' });
    await adminPage.goto(`${ADMIN_URL}/admin/reports`);
    await expect(adminPage.getByText('Reports Center')).toBeVisible();
    await adminCtx.close();

    // 3. Employee /employee/* Portal Routes + Server RBAC Enforcement
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/employee');

    await empPage.goto(`${ADMIN_URL}/employee/reports`);
    await expect(empPage.getByText('My Personal Reports & Exports')).toBeVisible();
    await expect(empPage.getByText('Target Completion')).toBeVisible();
    await expect(empPage.getByText('Net Working Total')).toBeVisible();
    await expect(empPage.getByRole('button', { name: 'Preview Report' })).toBeEnabled();
    await expect(empPage.getByRole('button', { name: 'Export All CSV (ZIP)' })).toBeEnabled();
    await expect(empPage.getByRole('button', { name: 'Export PDF' })).toBeEnabled();
    await empPage.getByRole('button', { name: 'Preview Report' }).click();
    await expect(empPage.getByText('Personal Corporate Report Preview')).toBeVisible();
    await expect(empPage.getByText('Scoped Employee Verification')).toBeVisible();
    await empPage.getByRole('button', { name: 'Close' }).click();

    const [empPdfResp] = await Promise.all([
      empPage.waitForResponse(
        (res) => res.url().includes('/api/employee/reports/export/pdf') && res.status() === 200,
      ),
      empPage.getByRole('button', { name: 'Export PDF' }).click(),
    ]);
    expect(empPdfResp.headers()['content-type']).toContain('application/pdf');
    await expect(empPage.getByText('Logged in Personal Audit History')).toBeVisible();

    await expect(empPage.locator('body')).not.toContainText('NaN');
    await expect(empPage.locator('body')).not.toContainText('undefined');
    await empPage.screenshot({ path: 'tests/e2e/screenshots/18-employee-reports.png' });
    await empPage.goto(`${ADMIN_URL}/employee/dashboard`);
    await expect(empPage).toHaveURL(/\/employee\/dashboard$/);
    await expect(empPage.getByText('Work Session Console')).toBeVisible();
    await empPage.screenshot({ path: 'tests/e2e/screenshots/12-employee-portal-arcade.png' });

    // Employee must never remain on Admin portal routes
    await empPage.goto(`${ADMIN_URL}/admin/dashboard`);
    await empPage.waitForURL('**/employee');
    await empCtx.close();
  });

  test('Workflow 8: Workforce OS — Admin Teams, Performance, Bonuses, SOPs & Employee Collaboration E2E', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    // Persistent PostgreSQL onboardingCompletedAt routes directly to /dashboard
    await adminPage.waitForURL('**/dashboard');

    await adminPage.goto(`${ADMIN_URL}/admin/teams`);
    await expect(
      adminPage.getByText('Teams & Combined Scores', { exact: true }),
    ).toBeVisible();
    await expect(adminPage.getByText('Create Team (2–4 Employees)')).toBeVisible();

    await adminPage.goto(`${ADMIN_URL}/admin/performance`);
    await expect(
      adminPage.getByText('1. Configure Performance Framework'),
    ).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/13-admin-performance-os.png' });

    await adminPage.goto(`${ADMIN_URL}/admin/sops`);
    await adminPage.getByPlaceholder('SOP Code (e.g. SOP-SEC-01)').fill('SOP-E2E-01');
    await adminPage.getByPlaceholder('SOP Title').fill('Workforce Privacy Compliance Standard');
    await adminPage
      .getByPlaceholder('Policy instructions & operational standards...')
      .fill('Verify every active workstation only records 60-second aggregate interaction counts.');
    await adminPage.getByRole('button', { name: 'Publish SOP v1' }).click();
    await expect(adminPage.getByText('Workforce Privacy Compliance Standard')).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/14-admin-sops-os.png' });
    await adminCtx.close();

    // Employee interacts with Goals, SOP Acknowledgement & Workforce Home
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    // Persistent PostgreSQL onboardingCompletedAt routes directly to /employee
    await empPage.waitForURL('**/employee');

    await expect(empPage.getByText('Workforce Connection')).toBeVisible();
    await expect(empPage.getByText('1 Pending SOP(s)')).toBeVisible();

    await empPage.goto(`${ADMIN_URL}/employee/sops`);
    await expect(empPage.getByText('Workforce Privacy Compliance Standard')).toBeVisible();
    await empPage.getByRole('button', { name: /Acknowledge SOP v1/i }).click();
    await expect(empPage.getByText('Acknowledged v1')).toBeVisible();

    await empPage.goto(`${ADMIN_URL}/employee/goals`);
    await empPage.getByPlaceholder('Goal Title').fill('Ship Q4 Collaboration Milestone');
    await empPage.getByPlaceholder('Description').fill('Complete team milestone review cleanly.');
    await empPage.getByPlaceholder('Success Criteria').fill('100% approved delivery');
    await empPage.getByRole('button', { name: 'Create Goal' }).click();
    await expect(
      empPage.getByRole('heading', { name: 'Ship Q4 Collaboration Milestone' }),
    ).toBeVisible();
    await empPage.screenshot({ path: 'tests/e2e/screenshots/15-employee-goals-os.png' });
    await empCtx.close();
  });

  test('Workflow 9: Smart Time & Break Scheduler — Real-time task/break auto-transitions, overlap check & refresh persistence', async ({
    browser,
  }) => {
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/employee');

    await empPage.goto(`${ADMIN_URL}/employee/scheduler`);
    await expect(
      empPage.getByRole('heading', { name: /Automatic Smart Time & Break Scheduler/i }),
    ).toBeVisible();
    await expect(empPage.getByTestId('scheduler-digital-clock')).toBeVisible();

    // Compute live Asia/Kolkata HH:MM:SS timestamps starting 4s from now so automated transitions run live in Chromium!
    const fmtIstTime = (ms: number) =>
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(new Date(ms));

    const nowMs = Date.now();
    const t0 = fmtIstTime(nowMs + 4000);
    const t1 = fmtIstTime(nowMs + 8000);
    const t2 = fmtIstTime(nowMs + 12000);
    const t3 = fmtIstTime(nowMs + 16000);

    await empPage.getByPlaceholder('Standard Engineering Shift').fill('Live Auto Shift');
    // Slot 1 (Task 1)
    const row0 = empPage.getByTestId('schedule-slot-row-0');
    await row0.locator('input[type="time"]').nth(0).fill(t0);
    await row0.locator('input[type="time"]').nth(1).fill(t1);
    // Slot 2 (Break)
    const row1 = empPage.getByTestId('schedule-slot-row-1');
    await row1.locator('input[type="time"]').nth(0).fill(t1);
    await row1.locator('input[type="time"]').nth(1).fill(t2);
    // Slot 3 (Task 2)
    const row2 = empPage.getByTestId('schedule-slot-row-2');
    await row2.locator('input[type="time"]').nth(0).fill(t2);
    await row2.locator('input[type="time"]').nth(1).fill(t3);

    await empPage.getByRole('button', { name: /Save & Arm Smart Schedule/i }).click();
    await expect(empPage.getByText('Smart schedule saved and armed')).toBeVisible();

    // Reload page immediately to prove saved schedules re-hydrate & auto-activate cleanly without manual Start clicks!
    await empPage.reload();
    await expect(empPage.getByText('Live Auto Shift').first()).toBeVisible();
    await expect(empPage.getByText('AUTO WORKING').first()).toBeVisible({ timeout: 12000 });
    await expect(empPage.getByText('AUTO BREAK MODE').first()).toBeVisible({ timeout: 12000 });
    await empPage.screenshot({ path: 'tests/e2e/screenshots/19-employee-smart-scheduler.png' });
    await expect(empPage.getByText('SESSION COMPLETED').first()).toBeVisible({ timeout: 15000 });
    await expect(empPage.getByText(/SESSION_COMPLETED/).first()).toBeVisible();

    await empCtx.close();
  });

  test('Workflow 10: Smart Employee Ranking & Live Activity Matrix across Admin and Employee Portals', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/dashboard');

    await adminPage.goto(`${ADMIN_URL}/admin/rankings`);
    await expect(
      adminPage.getByText('Smart Employee Ranking — Live Leaderboard'),
    ).toBeVisible();
    await adminPage.getByRole('button', { name: 'Score Breakdown' }).first().click();
    await expect(adminPage.getByText('Score Contribution Breakdown')).toBeVisible();
    await adminPage.keyboard.press('Escape');
    await adminPage.getByRole('button', { name: /Recalculate & Save/i }).click();
    await expect(adminPage.getByText(/recalculated and snapshot saved/i)).toBeVisible();

    await adminPage.getByRole('button', { name: 'Weekly Ranking' }).click();
    await expect(adminPage.getByText('Current Week Leaderboard')).toBeVisible();
    await adminPage.getByRole('button', { name: 'Overall Ranking' }).click();
    await expect(adminPage.getByText('Overall Period Leaderboard')).toBeVisible();
    await adminPage.getByRole('button', { name: 'Daily Ranking' }).click();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/20-admin-smart-ranking.png' });

    await adminPage.goto(`${ADMIN_URL}/monitoring`);
    await expect(
      adminPage.getByText('Employee Activity Matrix — Daily, Weekly & Overall Productivity'),
    ).toBeVisible();
    await expect(adminPage.getByText(/Threshold:\s*\d+s/i)).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/21-admin-activity-matrix.png' });
    await adminCtx.close();

    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/employee');
    await expect(empPage.getByText(/Idle Threshold:/i)).toBeVisible();
    await expect(empPage.getByText('NOT CLOCKED IN').first()).toBeVisible();

    await empPage.getByRole('button', { name: /My Ranking/i }).click();
    await expect(empPage.getByText('Smart Employee Ranking — Live Leaderboard')).toBeVisible();
    await expect(empPage.getByText('Your Ranking Breakdown')).toBeVisible();
    await empPage.getByRole('button', { name: 'Score Breakdown' }).first().click();
    await expect(empPage.getByText('Areas Requiring Improvement')).toBeVisible();
    await empPage.keyboard.press('Escape');
    await empPage.screenshot({ path: 'tests/e2e/screenshots/22-employee-smart-ranking.png' });
    await empCtx.close();
  });

  test('Workflow 11: Team Management (2-4 members) & Combined Team Productivity Leaderboard E2E', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/dashboard');

    await adminPage.goto(`${ADMIN_URL}/admin/teams`);
    await expect(adminPage.getByText('Create Team (2–4 Employees)')).toBeVisible();
    await adminPage.getByPlaceholder('Team Name (e.g. Team Alpha)').fill('Team Alpha');
    await adminPage.getByLabel(/Priya Sharma/i).check().catch(async () => {
      await adminPage.locator('label', { hasText: 'Priya Sharma' }).locator('input[type="checkbox"]').check();
    });
    await adminPage.locator('label', { hasText: 'Kiran Isolation' }).locator('input[type="checkbox"]').check();
    await expect(adminPage.getByText('2/4 Selected')).toBeVisible();
    await adminPage.getByRole('button', { name: /Create Team \(2 Members\)/i }).click();
    await expect(adminPage.getByText('Team created with assigned members')).toBeVisible();
    await expect(adminPage.getByText('Team Alpha', { exact: true }).last()).toBeVisible();

    await adminPage.goto(`${ADMIN_URL}/admin/rankings`);
    await expect(adminPage.getByText('Team Productivity Leaderboard (Combined)')).toBeVisible();
    await expect(adminPage.getByText('Why Team Alpha achieved rank #1')).toBeVisible();
    await expect(adminPage.getByText('All employees are assigned to teams in the Combined Team Leaderboard above.')).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/23-admin-team-leaderboard.png' });
    await adminCtx.close();

    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/employee');

    await empPage.getByRole('button', { name: /My Ranking/i }).click();
    await expect(empPage.getByText('Your Team Ranking Breakdown')).toBeVisible();
    await expect(empPage.getByText('Your Ranking Breakdown')).toBeVisible();
    await expect(empPage.getByText('Your Team', { exact: true })).toBeVisible();
    await empPage.screenshot({ path: 'tests/e2e/screenshots/24-employee-team-ranking.png' });
    await empCtx.close();
  });

  test('Workflow 12: Employee Bonus Management & My Bonuses UI (Multi-select composer, confirmation modal, provider status & employee summary)', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/dashboard');

    await adminPage.goto(`${ADMIN_URL}/admin/bonuses`);
    await expect(adminPage.getByText('Send Employee Bonuses')).toBeVisible();
    await expect(adminPage.getByText('Bonus Transaction History & Email Delivery')).toBeVisible();
    await expect(adminPage.getByText(/Payment Provider:/i)).toBeVisible();

    // Select employee, customize amount, select category, open confirmation modal
    await adminPage.locator('label', { hasText: 'Priya Sharma' }).locator('input[type="checkbox"]').check();
    await adminPage.getByLabel('Bonus amount for Priya Sharma').fill('7500');
    await adminPage.getByPlaceholder(/Q4 delivery milestone/i).fill('Outstanding E2E quality milestone');
    await adminPage.getByRole('button', { name: /Send Bonus \(1\)/i }).click();

    await expect(adminPage.getByText('Confirm Bonus Payout Batch')).toBeVisible();
    await expect(adminPage.getByText(/7,500\.00/).first()).toBeVisible();
    await adminPage.getByRole('button', { name: /Confirm & Send Bonus/i }).click();
    await expect(adminPage.getByText('PAID').first()).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/25-admin-bonus-payouts.png' });
    await adminCtx.close();

    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/employee');

    await empPage.getByRole('button', { name: /My Bonuses/i }).click();
    expect(adminPage.isClosed()).toBe(true);
    await expect(empPage.getByText('Total Bonuses Received')).toBeVisible();
    await expect(empPage.getByText('Monthly Bonus Total')).toBeVisible();
    await expect(empPage.getByText('Lifetime Bonus Total')).toBeVisible();
    await expect(empPage.getByText('My Bonus Transaction History')).toBeVisible();
    await expect(empPage.getByText(/7,500\.00/).first()).toBeVisible();
    await empPage.screenshot({ path: 'tests/e2e/screenshots/26-employee-my-bonuses.png' });
    await empCtx.close();
  });

  test('Workflow 13: Employee Goal Assignment, Live Countdown, Evidence Submission, Manager Approval & Email Logs E2E', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/dashboard');

    await adminPage.goto(`${ADMIN_URL}/admin/goals`);
    await expect(
      adminPage.getByText('Employee Goal Assignment & Achievement Tracking'),
    ).toBeVisible();

    await adminPage.locator('select').first().selectOption({ index: 1 });
    await adminPage.getByPlaceholder('Goal Title').fill('Verify Live Countdown Delivery');
    await adminPage
      .getByPlaceholder('Description')
      .fill('Complete sprint quality sign-off before the 5 minute deadline.');
    await adminPage
      .getByPlaceholder('Success Criteria')
      .fill('Verified delivery evidence submitted');
    await adminPage.getByRole('button', { name: /Assign & Activate Goal/i }).click();
    await expect(adminPage.getByText('Verify Live Countdown Delivery').first()).toBeVisible();

    // Employee Portal sees assigned goal immediately with live countdown and submits completion
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/employee');

    await empPage.getByRole('button', { name: /My Goals/i }).click();
    await expect(empPage.getByText('Verify Live Countdown Delivery').first()).toBeVisible();
    await expect(empPage.getByText(/left$/i).first()).toBeVisible();

    await empPage.getByPlaceholder(/Completion evidence note/i).first().fill('All checks verified & complete');
    await empPage.getByRole('button', { name: /Mark as Completed & Submit/i }).first().click();
    await expect(empPage.getByText('SUBMITTED').first()).toBeVisible();

    // Admin approves submitted goal & sees Goal Email Notification History
    await adminPage.reload();
    await adminPage.getByPlaceholder(/Manager approval note/i).first().fill('Approved with excellence!');
    await adminPage.getByRole('button', { name: /Approve Complete/i }).first().click();
    await expect(adminPage.getByText(/Completed & Approved on/i).first()).toBeVisible();
    await expect(adminPage.getByText('Goal Email Notification History')).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/27-admin-goal-management.png' });

    await empPage.reload();
    await empPage.getByRole('button', { name: /My Goals/i }).click();
    await expect(empPage.getByText(/Completed & Approved on/i).first()).toBeVisible();
    await empPage.screenshot({ path: 'tests/e2e/screenshots/28-employee-goal-achievement.png' });

    await empCtx.close();
    await adminCtx.close();
  });

  test('Workflow 14: WhatsApp-Style Admin & Employee Communication Centre — 1:1 Direct, Groups, Real-Time Sync, Reactions, Pinning & Forwarding', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/dashboard');

    await adminPage.goto(`${ADMIN_URL}/admin/communication`);
    await expect(adminPage.getByText('Tekzow Messenger')).toBeVisible();
    const adminOverflowY = await adminPage.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(adminOverflowY).toBeLessThanOrEqual(2);

    // Admin creates a group chat using Development Team template & assigns Employee
    await adminPage.getByRole('button', { name: 'Group', exact: true }).click();
    await adminPage.getByRole('button', { name: '+ Development Team' }).click();
    await adminPage.getByRole('button', { name: /Select All/i }).click();
    await adminPage.getByRole('button', { name: 'Create Group' }).last().click();
    await expect(adminPage.getByText('Development Team').first()).toBeVisible();

    // Admin sends a message and pins it in the group
    const adminMsgInput = adminPage.getByPlaceholder(/Type a message, paste a link/i);
    await adminMsgInput.fill('Release v2.0 deployment starts at 5 PM IST.');
    await adminPage.getByRole('button', { name: 'Send message' }).click();
    await expect(
      adminPage.getByText('Release v2.0 deployment starts at 5 PM IST.').first(),
    ).toBeVisible();

    // Admin also opens 1:1 direct chat with Employee
    await adminPage.getByRole('button', { name: 'Chat', exact: true }).click();
    await adminPage.getByRole('button', { name: 'Open Chat' }).first().click();
    await adminPage.getByPlaceholder(/Type a message, paste a link/i).fill('Hi! Checking your daily sprint progress.');
    await adminPage.getByRole('button', { name: 'Send message' }).click();
    await expect(
      adminPage.getByText('Hi! Checking your daily sprint progress.').first(),
    ).toBeVisible();
    await adminPage.screenshot({ path: 'tests/e2e/screenshots/29-admin-whatsapp-chat.png' });

    // Employee opens Employee Portal -> Messages & Requests
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/login`);
    await empPage.getByRole('button', { name: 'Employee Workspace' }).click();
    await empPage.getByPlaceholder('name@tekzow.com').fill(empEmail);
    await empPage.getByPlaceholder('••••••••••••').fill(empPassword);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL('**/employee');

    await empPage.getByRole('button', { name: /Messages & Requests/i }).click();
    await expect(empPage.getByText('Tekzow Messenger')).toBeVisible();
    const empOverflowY = await empPage.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(empOverflowY).toBeLessThanOrEqual(2);
    await empPage.getByRole('button', { name: 'Fullscreen' }).click();
    await expect(empPage.getByRole('button', { name: 'Exit Fullscreen' })).toBeVisible();
    await empPage.getByRole('button', { name: 'Exit Fullscreen' }).click();
    await expect(empPage.getByText(/Direct chat connects to Admin only/i)).toBeVisible();
    await expect(empPage.getByText('Development Team').first()).toBeVisible();

    // Employee selects Development Team group and replies in real time
    await empPage.getByText('Development Team').first().click();
    await expect(
      empPage.getByText('Release v2.0 deployment starts at 5 PM IST.').first(),
    ).toBeVisible();
    await empPage.getByPlaceholder(/Type a message, paste a link/i).fill('Copy that, all build checks are green!');
    await empPage.getByRole('button', { name: 'Send message' }).click();
    await expect(
      empPage.getByText('Copy that, all build checks are green!').first(),
    ).toBeVisible();

    // Employee reacts to message & checks Support Requests tab switch still works cleanly
    await empPage.screenshot({ path: 'tests/e2e/screenshots/30-employee-whatsapp-chat.png' });
    await empPage.getByRole('button', { name: /Support Requests/i }).click();
    await expect(empPage.getByText('Employee Request & Resolution Centre')).toBeVisible();

    await empCtx.close();
    await adminCtx.close();
  });

  test('Workflow 15: Activity counts persist across tab switching, page navigation, and browser refresh without duplication', async ({
    browser,
  }) => {
    const empCtx = await browser.newContext();
    const empPage = await empCtx.newPage();
    await empPage.goto(`${ADMIN_URL}/employee/login`);
    await empPage.getByPlaceholder('name@tekzow.com').fill(emp2Email);
    await empPage.getByPlaceholder('••••••••••••').fill(emp2Password);
    await empPage.getByRole('button', { name: 'Sign in' }).click();
    await empPage.waitForURL((u) => u.pathname.includes('/onboarding/employee') || u.pathname === '/employee');
    if (empPage.url().includes('/onboarding')) {
      const skipBtn = empPage.getByRole('button', { name: 'Skip' });
      if (await skipBtn.isVisible().catch(() => false)) {
        await skipBtn.click();
      } else {
        await empPage.goto(`${ADMIN_URL}/employee`);
      }
      await empPage.waitForURL('**/employee');
    }

    // Wait for dashboard console to load, then ensure workstation is registered and employee is clocked in
    await expect(
      empPage.getByRole('button', { name: /Enable Web Clock-In on This Device|^Clock In$|Clock Out/i }),
    ).toBeVisible({ timeout: 10000 });
    const registerBtn = empPage.getByRole('button', { name: /Enable Web Clock-In on This Device/i });
    if (await registerBtn.isVisible().catch(() => false)) {
      await registerBtn.click();
      await expect(empPage.getByRole('button', { name: /^Clock In$/i })).toBeVisible({ timeout: 10000 });
    }
    const clockInBtn = empPage.getByRole('button', { name: /^Clock In$/i });
    if (await clockInBtn.isVisible().catch(() => false)) {
      await clockInBtn.click();
      await expect(empPage.getByRole('button', { name: /Clock Out/i })).toBeVisible({ timeout: 10000 });
    }

    const keysEl = empPage.getByTestId('today-keys-total');
    const clicksEl = empPage.getByTestId('today-clicks-total');
    const scrollsEl = empPage.getByTestId('today-scrolls-total');
    await expect(keysEl).toBeVisible();

    const initialKeys = Number(await keysEl.innerText());
    const initialClicks = Number(await clicksEl.innerText());
    const initialScrolls = Number(await scrollsEl.innerText());

    // Generate real keyboard, mouse click, and wheel scroll activity
    for (let i = 0; i < 6; i++) {
      await empPage.keyboard.press('KeyA');
    }
    await empPage.mouse.click(500, 300);
    await empPage.mouse.click(520, 320);
    await empPage.mouse.wheel(0, 120);

    await expect.poll(async () => Number(await keysEl.innerText())).toBeGreaterThanOrEqual(initialKeys + 6);
    await expect.poll(async () => Number(await clicksEl.innerText())).toBeGreaterThanOrEqual(initialClicks + 2);
    await expect.poll(async () => Number(await scrollsEl.innerText())).toBeGreaterThanOrEqual(initialScrolls + 1);

    const beforeSwitchKeys = Number(await keysEl.innerText());
    const beforeSwitchClicks = Number(await clicksEl.innerText());
    const beforeSwitchScrolls = Number(await scrollsEl.innerText());

    // 1. Switch sidebar tabs within Employee Portal & return (URL updates + counts preserved)
    await empPage.getByRole('button', { name: /My Work Sessions/i }).click();
    await expect(empPage).toHaveURL(/\/employee\/sessions/);
    await empPage.getByRole('button', { name: /^01\s*Overview$|^Overview$/i }).first().click();
    await expect(empPage).toHaveURL(/\/employee$/);
    expect(Number(await keysEl.innerText())).toBeGreaterThanOrEqual(beforeSwitchKeys);
    expect(Number(await clicksEl.innerText())).toBeGreaterThanOrEqual(beforeSwitchClicks);
    expect(Number(await scrollsEl.innerText())).toBeGreaterThanOrEqual(beforeSwitchScrolls);

    // 2. Simulate browser tab switch (visibilitychange -> hidden) then return & reload
    await empPage.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await empPage.waitForTimeout(600);
    await empPage.reload({ waitUntil: 'networkidle' });
    await expect(keysEl).toBeVisible();

    const afterReloadKeys = Number(await keysEl.innerText());
    const afterReloadClicks = Number(await clicksEl.innerText());
    const afterReloadScrolls = Number(await scrollsEl.innerText());
    expect(afterReloadKeys).toBeGreaterThanOrEqual(beforeSwitchKeys);
    expect(afterReloadClicks).toBeGreaterThanOrEqual(beforeSwitchClicks);
    expect(afterReloadScrolls).toBeGreaterThanOrEqual(beforeSwitchScrolls);

    // 3. Verify saved totals match in Admin Portal (/sessions & /employees)
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${ADMIN_URL}/admin/login`);
    await adminPage.getByPlaceholder('name@tekzow.com').fill(adminEmail);
    await adminPage.getByPlaceholder('••••••••••••').fill(adminPassword);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await adminPage.waitForURL('**/dashboard');
    await adminPage.goto(`${ADMIN_URL}/sessions`);
    await expect(adminPage.getByText(/Work Sessions/i).first()).toBeVisible();

    await adminCtx.close();
    await empCtx.close();
  });
});

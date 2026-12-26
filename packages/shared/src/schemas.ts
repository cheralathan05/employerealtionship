import { z } from 'zod';

const COMPROMISED_PASSWORDS = new Set([
  'password1234',
  'password12345',
  'password123456',
  '123456789012',
  'qwertyuiop12',
  'admin1234567',
  'tekzow123456',
  'welcome12345',
  'changeme1234',
  'letmein12345',
  'passw0rd1234',
]);

export function evaluatePasswordPolicy(password: string) {
  const minLength = password.length >= 12;
  const maxLength = password.length <= 128;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(password);
  const hasSpace = /\s/.test(password.trim());
  const classes = [hasUpper, hasLower, hasNumber, hasSymbol].filter(Boolean).length;
  const isPassphrase = password.trim().length >= 16 && hasSpace && classes >= 2;
  const hasComplexity = (hasUpper && hasLower && hasNumber && hasSymbol) || isPassphrase || (password.length >= 14 && classes >= 3);
  const notCommon = !COMPROMISED_PASSWORDS.has(password.trim().toLowerCase());

  let score = 0;
  if (minLength) score += 1;
  if (password.length >= 16) score += 1;
  if (classes >= 3) score += 1;
  if ((hasSymbol && hasNumber) || isPassphrase) score += 1;

  return {
    minLength,
    maxLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSymbol,
    isPassphrase,
    hasComplexity,
    notCommon,
    score,
    valid: minLength && maxLength && hasComplexity && notCommon,
  };
}

export const passwordPolicySchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters')
  .superRefine((val, ctx) => {
    const res = evaluatePasswordPolicy(val);
    if (!res.notCommon) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'This password appears in common breach lists. Choose a stronger password or passphrase.',
      });
    }
    if (!res.hasComplexity) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Use upper/lowercase, number & symbol, or a multi-word passphrase of 16+ characters.',
      });
    }
  });

export const ownerRegisterSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(150),
    organizationName: z.string().trim().min(2, 'Organization name is required').max(150),
    email: z.string().trim().email('Enter a valid official email address').toLowerCase(),
    password: passwordPolicySchema,
    confirmPassword: z.string(),
    setupToken: z.string().trim().optional(),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the Terms and Privacy Policy' }),
    }),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const ownerProvisioningTokenSchema = z.object({
  targetEmail: z.string().trim().email('Enter a valid target email').toLowerCase().optional(),
  sendEmail: z.boolean().optional().default(false),
  expiresHours: z.coerce.number().int().min(1).max(168).optional().default(24),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
  portalRole: z.enum(['OWNER', 'EMPLOYEE']).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  portalRole: z.enum(['OWNER', 'EMPLOYEE']).optional(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20, 'Invalid reset token'),
  newPassword: passwordPolicySchema,
  portalRole: z.enum(['OWNER', 'EMPLOYEE']).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordPolicySchema,
});

export const createEmployeeSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  email: z.string().trim().email('Enter a valid work email').toLowerCase(),
  employeeCode: z
    .string()
    .trim()
    .min(2, 'Employee code is required')
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/, 'Employee code may only contain letters, numbers, hyphens, and underscores'),
  phone: z.string().trim().max(30).optional().nullable(),
  department: z.string().trim().min(2).max(100).optional().default('General'),
  designation: z.string().trim().min(2).max(100).optional().default('Team Member'),
  reportingManagerId: z.string().uuid().optional().nullable(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Joining date must be YYYY-MM-DD'),
  dailyTargetMinutes: z.coerce.number().int().min(60).max(1440).default(480),
  weeklyTargetMinutes: z.coerce.number().int().min(60).max(10080).default(2400),
  status: z.enum(['ACTIVE', 'INVITED']).optional(),
  initialPassword: passwordPolicySchema.optional(),
});

export const updateEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().toLowerCase().optional(),
  employeeCode: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  department: z.string().trim().min(2).max(100).optional(),
  designation: z.string().trim().min(2).max(100).optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dailyTargetMinutes: z.coerce.number().int().min(60).max(1440).optional(),
  weeklyTargetMinutes: z.coerce.number().int().min(60).max(10080).optional(),
});

export const updateEmployeeStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
  reason: z.string().trim().max(500).optional(),
});

export const createInvitationSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  email: z.string().trim().email('Enter a valid work email').toLowerCase(),
  employeeCode: z
    .string()
    .trim()
    .min(2, 'Employee code is required')
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/, 'Employee code may only contain letters, numbers, hyphens, and underscores'),
  department: z.string().trim().min(2).max(100).optional().default('General'),
  designation: z.string().trim().min(2).max(100).optional().default('Team Member'),
  reportingManagerId: z.string().uuid().optional().nullable(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Joining date must be YYYY-MM-DD'),
  dailyTargetMinutes: z.coerce.number().int().min(60).max(1440).default(480),
  weeklyTargetMinutes: z.coerce.number().int().min(60).max(10080).default(2400),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

export const acceptInvitationSchema = z
  .object({
    token: z.string().min(20, 'Invalid invitation token'),
    password: passwordPolicySchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const registerDeviceSchema = z.object({
  deviceName: z.string().trim().min(2, 'Device name is required').max(150),
  platform: z.enum(['windows', 'macos', 'linux']).default('windows'),
  osVersion: z.string().trim().max(100).optional(),
  appVersion: z.string().trim().max(50).optional(),
});

export const clockInSchema = z.object({
  deviceId: z.string().uuid('Valid registered device ID is required'),
  monitoringAcknowledged: z.boolean().refine((val) => val === true, {
    message: 'Monitoring notice must be acknowledged before clocking in',
  }),
  clientClockInAt: z.string().datetime().optional(),
});

export const clockOutSchema = z.object({
  sessionId: z.string().uuid().optional(),
  clientClockOutAt: z.string().datetime().optional(),
});

export const breakTransitionSchema = z.object({
  sessionId: z.string().uuid().optional(),
  note: z.string().trim().max(250).optional(),
});

export const appUsageItemSchema = z.object({
  appName: z.string().trim().min(1).max(160),
  windowTitle: z.string().trim().max(240).optional().nullable(),
  seconds: z.coerce.number().int().min(0).max(3600),
});

export const trackingIntervalItemSchema = z.object({
  startAt: z.string().datetime(),
  endAt: z.string().datetime().nullable(),
  state: z.enum(['ACTIVE', 'IDLE', 'BREAK', 'CLOCKED_OUT']),
  verificationStatus: z.enum(['VERIFIED', 'UNVERIFIED', 'SUSPENDED']).default('VERIFIED'),
  durationSeconds: z.coerce.number().int().min(0).max(86400).optional(),
});

export const activityBucketItemSchema = z
  .object({
    batchId: z.string().uuid('batchId must be a valid UUID'),
    sessionId: z.string().uuid('sessionId must be a valid UUID'),
    recordedAt: z.string().datetime('recordedAt must be an ISO UTC timestamp'),
    bucketSeconds: z.coerce.number().int().min(10).max(3600).default(60),
    keyboardCount: z.coerce.number().int().min(0).max(100000),
    mouseClickCount: z.coerce.number().int().min(0).max(100000),
    mouseMovementCount: z.coerce.number().int().min(0).max(500000),
    mouseScrollCount: z.coerce.number().int().min(0).max(100000).optional().default(0),
    activeSeconds: z.coerce.number().int().min(0).max(3600),
    idleSeconds: z.coerce.number().int().min(0).max(3600),
    unclassifiedSeconds: z.coerce.number().int().min(0).max(3600).default(0),
    lastInputAt: z.string().datetime().optional().nullable(),
    isDeviceLocked: z.boolean().optional().default(false),
    permissionLost: z.boolean().optional().default(false),
    batteryPercent: z.coerce.number().int().min(0).max(100).optional().nullable(),
    isCharging: z.boolean().optional().nullable(),
    monitorCount: z.coerce.number().int().min(1).max(32).optional().default(1),
    systemUptimeSeconds: z.coerce.number().int().min(0).max(100000000).optional().nullable(),
    isDisplaySleeping: z.boolean().optional().default(false),
    isSystemSuspended: z.boolean().optional().default(false),
    clockDriftMs: z.coerce.number().int().min(-86400000).max(86400000).optional().default(0),
    appUsages: z.array(appUsageItemSchema).max(50).optional().default([]),
    intervals: z.array(trackingIntervalItemSchema).max(200).optional().default([]),
  })
  .refine(
    (b) => b.activeSeconds + b.idleSeconds + b.unclassifiedSeconds <= b.bucketSeconds,
    {
      message: 'activeSeconds + idleSeconds + unclassifiedSeconds cannot exceed bucketSeconds',
    },
  );

export const submitActivityBatchesSchema = z.object({
  batches: z.array(activityBucketItemSchema).min(1).max(500),
});

export const heartbeatSchema = z.object({
  deviceId: z.string().uuid(),
  sessionId: z.string().uuid().optional().nullable(),
  syncPendingCount: z.coerce.number().int().min(0).max(100000).optional().default(0),
  clientTimestamp: z.string().datetime().optional(),
  batteryPercent: z.coerce.number().int().min(0).max(100).optional().nullable(),
  isCharging: z.boolean().optional().nullable(),
  powerStatus: z.string().trim().max(32).optional().nullable(),
  monitorCount: z.coerce.number().int().min(1).max(32).optional().default(1),
  systemUptimeSeconds: z.coerce.number().int().min(0).max(100000000).optional().nullable(),
  isDisplaySleeping: z.boolean().optional().default(false),
  isScreenLocked: z.boolean().optional().default(false),
  clockDriftMs: z.coerce.number().int().min(-86400000).max(86400000).optional().default(0),
  activeAppName: z.string().trim().max(200).optional().nullable(),
  secondsSinceLastInput: z.coerce.number().int().min(0).max(86400).optional().nullable(),
  lastInputAt: z.string().datetime().optional().nullable(),
  isIdle: z.boolean().optional().nullable(),
});

export const sessionCorrectionSchema = z.object({
  clockInAt: z.string().datetime().optional(),
  clockOutAt: z.string().datetime().optional().nullable(),
  breakMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  reason: z.string().trim().min(10, 'Correction reason must be at least 10 characters').max(1000),
});

export const employeeCorrectionRequestSchema = z.object({
  sessionId: z.string().uuid(),
  requestedClockInAt: z.string().datetime().optional(),
  requestedClockOutAt: z.string().datetime().optional(),
  requestedBreakMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  reason: z.string().trim().min(10, 'Please explain why correction is needed (min 10 characters)').max(1000),
});

export const updateSettingsSchema = z.object({
  organizationName: z.string().trim().min(2).max(150).optional(),
  timezone: z.string().trim().min(3).max(64).optional(),
  defaultDailyTargetMinutes: z.coerce.number().int().min(60).max(1440).optional(),
  defaultWeeklyTargetMinutes: z.coerce.number().int().min(60).max(10080).optional(),
  idleThresholdSeconds: z.coerce.number().int().min(10).max(3600).optional(),
  activityBucketSeconds: z.coerce.number().int().min(15).max(300).optional(),
  heartbeatIntervalSeconds: z.coerce.number().int().min(10).max(300).optional(),
  dataRetentionDays: z.coerce.number().int().min(30).max(3650).optional(),
  openBreakRecoveryPolicy: z.enum(['CLOSE_AT_CLOCK_OUT', 'CLOSE_AT_LAST_HEARTBEAT']).optional(),
  notifyOnSyncFailure: z.boolean().optional(),
  notifyOnIncompleteSession: z.boolean().optional(),
  notifyOnDeviceDisconnect: z.boolean().optional(),
});

export const resolveDataQualityIssueSchema = z.object({
  status: z.enum(['ACKNOWLEDGED', 'RESOLVED']).default('RESOLVED'),
  resolutionNote: z
    .string()
    .trim()
    .min(5, 'Resolution note must be at least 5 characters')
    .max(1000),
});

export const updateEmployeeProfileSchema = z.object({
  phone: z.string().trim().max(30).optional().nullable(),
});

export const updateEmployeeSettingsSchema = z.object({
  preferredTheme: z.enum(['dark', 'light']).optional(),
  notifyOnCorrectionDecision: z.boolean().optional(),
});

export const monitoringAckSchema = z.object({
  deviceId: z.string().uuid().optional().nullable(),
  version: z.string().trim().max(32).default('V1.0'),
});

export const createSupportRequestSchema = z.object({
  category: z.enum([
    'LOGIN_ISSUE',
    'DEVICE_REGISTRATION',
    'CLOCK_IN_OUT',
    'OFFLINE_SYNC',
    'ATTENDANCE_CORRECTION',
    'PRIVACY_QUESTION',
    'OTHER',
  ]),
  subject: z.string().trim().min(4, 'Subject must be at least 4 characters').max(180),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2000),
  sessionId: z.string().uuid().optional().nullable(),
});

export const scheduleSlotInputSchema = z.object({
  id: z.string().uuid().optional(),
  slotType: z.enum(['TASK', 'BREAK']),
  title: z.string().trim().min(2, 'Slot name is required').max(150),
  description: z.string().trim().max(500).optional().nullable(),
  startTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Start time must be HH:MM or HH:MM:SS'),
  endTime: z
    .string()
    .trim()
    .regex(/^(([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?|24:00(:00)?)$/, 'End time must be HH:MM or HH:MM:SS'),
});

export const upsertWorkScheduleSchema = z
  .object({
    title: z.string().trim().min(2, 'Schedule title is required').max(150),
    description: z.string().trim().max(1000).optional().nullable(),
    recurrence: z.enum(['ONCE', 'DAILY', 'WEEKLY', 'CUSTOM']).default('DAILY'),
    scheduleDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
      .optional()
      .nullable(),
    daysOfWeek: z.array(z.coerce.number().int().min(0).max(6)).max(7).optional().default([]),
    customIntervalDays: z.coerce.number().int().min(1).max(365).optional().nullable(),
    timezone: z.string().trim().min(3).max(64).default('Asia/Kolkata'),
    isEnabled: z.boolean().optional().default(true),
    slots: z.array(scheduleSlotInputSchema).min(1, 'At least one time slot is required').max(48),
  })
  .superRefine((val, ctx) => {
    if (val.recurrence === 'ONCE' && !val.scheduleDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scheduleDate'],
        message: 'A specific date is required for one-time schedules',
      });
    }
    if (val.recurrence === 'WEEKLY' && val.daysOfWeek.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['daysOfWeek'],
        message: 'Select at least one weekday for weekly recurring schedules',
      });
    }
    if (
      val.recurrence === 'CUSTOM' &&
      val.daysOfWeek.length === 0 &&
      (!val.customIntervalDays || val.customIntervalDays < 1)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['customIntervalDays'],
        message: 'Select custom weekdays or specify a repeat interval in days',
      });
    }
  });

export const deviceInventorySchema = z.object({
  hostname: z.string().trim().min(1).max(150),
  manufacturer: z.string().trim().max(150).optional().nullable(),
  model: z.string().trim().max(150).optional().nullable(),
  windowsEdition: z.string().trim().max(120).optional().nullable(),
  windowsVersion: z.string().trim().max(80).optional().nullable(),
  windowsBuild: z.string().trim().max(60).optional().nullable(),
  architecture: z.string().trim().min(1).max(40),
  cpuManufacturer: z.string().trim().max(120).optional().nullable(),
  cpuModel: z.string().trim().max(180).optional().nullable(),
  cpuCores: z.coerce.number().int().min(1).max(1024).optional().nullable(),
  logicalProcessors: z.coerce.number().int().min(1).max(2048).default(1),
  ramTotalMb: z.coerce.number().int().min(1).max(67108864).optional().nullable(),
  displayCount: z.coerce.number().int().min(1).max(32).default(1),
  primaryResolution: z.string().trim().max(60).optional().nullable(),
  refreshRateHz: z.coerce.number().int().min(1).max(1000).optional().nullable(),
  batteryPresent: z.boolean().optional().nullable(),
  batteryHealthPct: z.coerce.number().int().min(0).max(100).optional().nullable(),
  networkAdapters: z
    .array(
      z.object({
        name: z.string().trim().max(120),
        type: z.string().trim().max(40),
        status: z.string().trim().max(32),
      }),
    )
    .max(20)
    .optional()
    .nullable(),
  activeInterface: z.string().trim().max(120).optional().nullable(),
  bootTimeAt: z.string().datetime().optional().nullable(),
  appVersion: z.string().trim().max(50).optional().nullable(),
  source: z.string().trim().max(40).default('tauri-native'),
});

export const deviceTelemetrySchema = z.object({
  sessionId: z.string().uuid().optional().nullable(),
  cpuUsagePct: z.coerce.number().min(0).max(100).optional().nullable(),
  ramTotalMb: z.coerce.number().int().min(1).max(67108864).optional().nullable(),
  ramAvailableMb: z.coerce.number().int().min(0).max(67108864).optional().nullable(),
  ramUsedMb: z.coerce.number().int().min(0).max(67108864).optional().nullable(),
  ramUsagePct: z.coerce.number().min(0).max(100).optional().nullable(),
  systemUptimeSeconds: z.coerce.number().int().min(0).max(100000000).optional().nullable(),
  batteryPresent: z.boolean().optional().nullable(),
  batteryPercent: z.coerce.number().int().min(0).max(100).optional().nullable(),
  batteryHealthPct: z.coerce.number().int().min(0).max(100).optional().nullable(),
  isCharging: z.boolean().optional().nullable(),
  acConnected: z.boolean().optional().nullable(),
  powerStatus: z.string().trim().max(32).default('UNKNOWN'),
  remainingBatteryMin: z.coerce.number().int().min(0).max(100000).optional().nullable(),
  displayCount: z.coerce.number().int().min(1).max(32).default(1),
  primaryResolution: z.string().trim().max(60).optional().nullable(),
  refreshRateHz: z.coerce.number().int().min(1).max(1000).optional().nullable(),
  isDisplaySleeping: z.boolean().default(false),
  isScreenLocked: z.boolean().default(false),
  networkConnected: z.boolean().default(true),
  internetReachable: z.boolean().default(true),
  activeInterface: z.string().trim().max(120).optional().nullable(),
  connectionType: z.string().trim().max(40).default('unknown'),
  backendLatencyMs: z.coerce.number().int().min(0).max(600000).optional().nullable(),
  clockDriftMs: z.coerce.number().int().min(-86400000).max(86400000).default(0),
  timezoneName: z.string().trim().max(80).optional().nullable(),
  activeAppName: z.string().trim().max(200).optional().nullable(),
  status: z
    .enum([
      'available',
      'unavailable',
      'permission_required',
      'unsupported',
      'collecting',
      'syncing',
      'error',
    ])
    .default('available'),
  source: z.string().trim().max(40).default('tauri-native'),
  collectedAt: z.string().datetime(),
});

export const deviceSystemEventsSchema = z.object({
  events: z
    .array(
      z.object({
        sessionId: z.string().uuid().optional().nullable(),
        eventType: z.string().trim().min(2).max(64),
        source: z.string().trim().max(40).default('windows'),
        details: z.record(z.unknown()).optional().nullable(),
        occurredAt: z.string().datetime(),
      }),
    )
    .min(1)
    .max(200),
});

export const deviceCapabilitiesSchema = z.object({
  capabilities: z
    .array(
      z.object({
        capability: z.string().trim().min(2).max(64),
        status: z.enum([
          'available',
          'unavailable',
          'permission_required',
          'unsupported',
          'collecting',
          'syncing',
          'error',
        ]),
        detail: z.string().trim().max(240).optional().nullable(),
        checkedAt: z.string().datetime(),
      }),
    )
    .min(1)
    .max(30),
  errors: z
    .array(
      z.object({
        component: z.string().trim().max(64),
        severity: z.string().trim().max(24).default('WARNING'),
        message: z.string().trim().max(500),
      }),
    )
    .max(20)
    .optional(),
});

export const publicInquirySchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  workEmail: z.string().trim().email('Valid work email is required').max(180),
  companyName: z.string().trim().min(2, 'Organization name is required').max(160),
  teamSize: z.string().trim().min(1).max(40).default('10-100'),
  topic: z.string().trim().min(2).max(120).default('Platform Walkthrough'),
  message: z.string().trim().min(10, 'Please enter at least 10 characters').max(2000),
});

// ---------------------------------------------------------------------------
// Workforce Performance, Collaboration, Rankings, Bonuses, SOPs & Learning
// ---------------------------------------------------------------------------

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(32),
  description: z.string().trim().max(500).optional().nullable(),
  leadEmployeeId: z.string().uuid().optional().nullable(),
});

export const createTeamSchema = z.object({
  name: z.string().trim().min(2, 'Team name is required').max(120),
  departmentId: z.string().uuid().optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  objectives: z.string().trim().max(2000).optional().nullable(),
  managerEmployeeId: z.string().uuid().optional().nullable(),
  memberEmployeeIds: z
    .array(z.string().uuid())
    .min(2, 'Assign between 2 and 4 employees to a team')
    .max(4, 'A team can have at most 4 assigned employees')
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Duplicate employees cannot be assigned to the same team',
    })
    .optional(),
});

export const updateTeamMembersSchema = z.object({
  name: z.string().trim().min(2, 'Team name is required').max(120).optional(),
  objectives: z.string().trim().max(2000).optional().nullable(),
  managerEmployeeId: z.string().uuid().optional().nullable(),
  memberEmployeeIds: z
    .array(z.string().uuid())
    .min(2, 'Assign between 2 and 4 employees to a team')
    .max(4, 'A team can have at most 4 assigned employees')
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Duplicate employees cannot be assigned to the same team',
    }),
});

export const updateRelationshipSchema = z.object({
  reportingManagerId: z.string().uuid().optional().nullable(),
  teamId: z.string().uuid().optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  responsibilities: z.string().trim().max(2000).optional().nullable(),
  reason: z.string().trim().min(3).max(500).optional(),
});

export const startConversationSchema = z.object({
  employeeId: z.string().uuid().optional(),
  subject: z.string().trim().min(3).max(180),
  channelType: z.enum(['DIRECT_MANAGER', 'ADMIN_SUPPORT', 'GENERAL']).default('DIRECT_MANAGER'),
  initialMessage: z.string().trim().min(1).max(4000),
});

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});

export const EMPLOYEE_REQUEST_CATEGORIES = [
  'ATTENDANCE_CORRECTION',
  'SESSION_CORRECTION',
  'DEVICE_ISSUE',
  'MONITORING_ISSUE',
  'ACCOUNT_ACCESS',
  'SOP_CLARIFICATION',
  'PERFORMANCE_REVIEW',
  'BONUS_CLARIFICATION',
  'MANAGER_SUPPORT',
  'PROFILE_CORRECTION',
  'GENERAL',
] as const;

export const EMPLOYEE_REQUEST_STATUSES = [
  'SUBMITTED',
  'ACKNOWLEDGED',
  'IN_PROGRESS',
  'WAITING_FOR_EMPLOYEE',
  'ESCALATED',
  'RESOLVED',
  'CLOSED',
] as const;

export const createEmployeeRequestSchema = z.object({
  category: z.enum(EMPLOYEE_REQUEST_CATEGORIES),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  subject: z.string().trim().min(4).max(180),
  description: z.string().trim().min(10).max(3000),
  sessionId: z.string().uuid().optional().nullable(),
  attachmentLabel: z.string().trim().max(180).optional().nullable(),
});

export const updateEmployeeRequestSchema = z.object({
  status: z.enum(EMPLOYEE_REQUEST_STATUSES).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assignedToUserId: z.string().uuid().optional().nullable(),
  resolutionNote: z.string().trim().max(2000).optional().nullable(),
});

export const createRequestCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

export const createPerformanceFrameworkSchema = z.object({
  name: z.string().trim().min(3).max(150),
  targetRole: z.string().trim().min(2).max(100).default('All Roles'),
  description: z.string().trim().max(1000).optional().nullable(),
  scoringScaleMax: z.coerce.number().int().min(5).max(100).default(100),
  dimensions: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(120),
        description: z.string().trim().max(400).optional().nullable(),
        weightPct: z.coerce.number().int().min(1).max(100),
        minEvidenceRequired: z.coerce.number().int().min(0).max(10).default(1),
      }),
    )
    .min(1)
    .max(12),
});

export const createEvaluationSchema = z.object({
  employeeId: z.string().uuid(),
  frameworkId: z.string().uuid(),
  cycleId: z.string().uuid().optional().nullable(),
  periodLabel: z.string().trim().min(2).max(80),
  isInsufficientData: z.boolean().default(false),
  dimensionScores: z
    .array(
      z.object({
        dimensionId: z.string().uuid(),
        name: z.string().trim().min(1).max(120),
        weightPct: z.coerce.number().int().min(1).max(100),
        score: z.coerce.number().min(0).max(100),
        notes: z.string().trim().max(500).optional().nullable(),
      }),
    )
    .default([]),
  strengths: z.string().trim().max(2000).optional().nullable(),
  improvementAreas: z.string().trim().max(2000).optional().nullable(),
  evidenceSummary: z.string().trim().min(5).max(3000),
  publishNow: z.boolean().default(true),
});

export const disputeEvaluationSchema = z.object({
  reason: z.string().trim().min(8).max(1000),
});

export const createPerformanceReviewSchema = z.object({
  employeeId: z.string().uuid(),
  cycleId: z.string().uuid().optional().nullable(),
  reviewType: z
    .enum(['MONTHLY', 'QUARTERLY', 'ANNUAL', 'PROJECT', 'PROBATION', 'DEVELOPMENT'])
    .default('QUARTERLY'),
});

export const submitSelfAssessmentSchema = z.object({
  achievements: z.string().trim().min(5).max(3000),
  challenges: z.string().trim().max(2000).optional().default(''),
  developmentGoals: z.string().trim().max(2000).optional().default(''),
  supportRequested: z.string().trim().max(1000).optional().default(''),
});

export const submitManagerReviewSchema = z.object({
  feedback: z.string().trim().min(5).max(3000),
  strengths: z.string().trim().max(1500).optional().default(''),
  improvements: z.string().trim().max(1500).optional().default(''),
  learningRecommendation: z.string().trim().max(1000).optional().default(''),
  bonusOrRecognitionNote: z.string().trim().max(1000).optional().default(''),
  publishNow: z.boolean().default(true),
});

export const acknowledgeReviewSchema = z.object({
  disagreementNote: z.string().trim().max(2000).optional().nullable(),
});

export const createRankingPeriodSchema = z.object({
  name: z.string().trim().min(3).max(150),
  category: z
    .enum([
      'GOAL_ACHIEVEMENT',
      'QUALITY',
      'COLLABORATION',
      'LEARNING_DEVELOPMENT',
      'RELIABILITY',
      'TEAM_ACHIEVEMENT',
      'OVERALL',
    ])
    .default('GOAL_ACHIEVEMENT'),
  teamId: z.string().uuid().optional().nullable(),
  roleFilter: z.string().trim().max(100).optional().nullable(),
  periodStart: z.string(),
  periodEnd: z.string(),
  visibility: z
    .enum(['PRIVATE_INDIVIDUAL', 'TEAM_SUMMARY', 'ORG_PUBLISHED'])
    .default('PRIVATE_INDIVIDUAL'),
  minEvaluationsRequired: z.coerce.number().int().min(0).max(10).default(1),
});

export const rankingActionSchema = z.object({
  action: z.enum(['APPROVE', 'PUBLISH', 'REOPEN']),
  reason: z.string().trim().max(1000).optional(),
});

export const createRankingReviewRequestSchema = z.object({
  reason: z.string().trim().min(8).max(1500),
});

export const createBonusProgrammeSchema = z.object({
  name: z.string().trim().min(3).max(150),
  category: z
    .enum([
      'PERFORMANCE',
      'GOAL_ACHIEVEMENT',
      'QUALITY_RECOGNITION',
      'INNOVATION',
      'TEAM_ACHIEVEMENT',
      'LEARNING_CERT',
      'SPECIAL_RECOGNITION',
      'MANAGER_NOMINATED',
    ])
    .default('PERFORMANCE'),
  currency: z.string().trim().min(3).max(8).default('INR'),
  budgetLimitCents: z.coerce.number().int().min(100).max(1000000000),
  evaluationPeriod: z.string().trim().min(2).max(80),
  eligibilityCriteria: z.string().trim().min(5).max(2000),
});

export const createBonusDecisionSchema = z.object({
  programmeId: z.string().uuid(),
  employeeId: z.string().uuid(),
  amountCents: z.coerce.number().int().min(100).max(500000000),
  justification: z.string().trim().min(8).max(2000),
  evidenceRef: z.string().trim().max(200).optional().nullable(),
});

export const decideBonusSchema = z.object({
  action: z.enum(['SUBMIT_REVIEW', 'APPROVE', 'REJECT', 'PUBLISH', 'CANCEL', 'MARK_PAID']),
  rejectionReason: z.string().trim().max(1000).optional(),
  paymentReference: z.string().trim().max(120).optional(),
});

export const BONUS_CATEGORIES = [
  'PERFORMANCE_BONUS',
  'TEAM_BONUS',
  'FESTIVAL_BONUS',
  'ATTENDANCE_BONUS',
  'SPECIAL_BONUS',
] as const;

export type BonusCategoryCode = (typeof BONUS_CATEGORIES)[number];

export const BONUS_CATEGORY_LABELS: Record<BonusCategoryCode, string> = {
  PERFORMANCE_BONUS: 'Performance Bonus',
  TEAM_BONUS: 'Team Bonus',
  FESTIVAL_BONUS: 'Festival Bonus',
  ATTENDANCE_BONUS: 'Attendance Bonus',
  SPECIAL_BONUS: 'Special Bonus',
};

export const sendBonusPayoutSchema = z.object({
  category: z.enum(BONUS_CATEGORIES),
  reason: z.string().trim().max(1000).optional().nullable(),
  currency: z.enum(['INR', 'USD']).default('INR'),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  recipients: z
    .array(
      z.object({
        employeeId: z.string().uuid(),
        amountCents: z.coerce.number().int().min(100).max(500000000),
      }),
    )
    .min(1, 'Select at least one employee')
    .max(100),
});

export const createRecognitionSchema = z.object({
  recipientEmployeeId: z.string().uuid(),
  category: z
    .enum([
      'EXCELLENT_DELIVERY',
      'QUALITY_CONTRIBUTION',
      'TEAM_SUPPORT',
      'KNOWLEDGE_SHARING',
      'INNOVATION',
      'CUSTOMER_APPRECIATION',
      'LEARNING_ACHIEVEMENT',
      'PROCESS_IMPROVEMENT',
      'MENTORSHIP',
      'CONSISTENT_GOALS',
    ])
    .default('EXCELLENT_DELIVERY'),
  title: z.string().trim().min(3).max(160),
  message: z.string().trim().min(8).max(2000),
  evidence: z.string().trim().max(1000).optional().nullable(),
  isPublic: z.boolean().default(true),
  publishImmediately: z.boolean().default(true),
});

export const createSopSchema = z.object({
  code: z.string().trim().min(2).max(40),
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().max(1000).optional().nullable(),
  category: z.string().trim().min(2).max(64),
  departmentName: z.string().trim().max(120).optional().nullable(),
  targetRoles: z.array(z.string().trim().max(64)).default([]),
  requiresAcknowledgement: z.boolean().default(true),
  reviewDueAt: z.string().optional().nullable(),
  instructions: z.string().trim().min(10).max(10000),
  steps: z.array(z.string().trim().min(2).max(300)).min(1).max(30),
  assignToEmployeeIds: z.array(z.string().uuid()).optional().default([]),
});

export const updateSopVersionSchema = z.object({
  instructions: z.string().trim().min(10).max(10000),
  steps: z.array(z.string().trim().min(2).max(300)).min(1).max(30),
  changeSummary: z.string().trim().min(3).max(300),
});

export const acknowledgeSopSchema = z.object({
  completedSteps: z.array(z.string().trim()).optional().default([]),
});

export const createGoalSchema = z.object({
  employeeId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().min(8).max(2000),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  successCriteria: z.string().trim().min(5).max(2000),
  requiresApproval: z.boolean().default(true),
  activeDurationMinutes: z.coerce.number().int().min(1).max(43200).optional(),
  startAt: z.string().optional().nullable(),
  deadlineAt: z.string().optional().nullable(),
  startDate: z.string().optional(),
  targetDate: z.string().optional(),
  milestones: z.array(z.string().trim().min(2).max(180)).optional().default([]),
});

export const updateGoalProgressSchema = z.object({
  progressPct: z.coerce.number().int().min(0).max(100),
  evidenceNote: z.string().trim().max(2000).optional().nullable(),
  status: z.enum(['ACTIVE', 'SUBMITTED', 'UNDER_REVIEW', 'AT_RISK', 'OVERDUE']).optional(),
});

export const reviewGoalSchema = z.object({
  decision: z.enum([
    'APPROVE_COMPLETED',
    'REJECT_SUBMISSION',
    'REQUEST_CHANGES',
    'AT_RISK',
    'CANCELLED',
  ]),
  managerComment: z.string().trim().min(3).max(1000),
});

export const createSkillSchema = z.object({
  employeeId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(64).default('Technical'),
  currentLevel: z.coerce.number().int().min(1).max(5).default(2),
  targetLevel: z.coerce.number().int().min(1).max(5).default(4),
});

export const createLearningPlanSchema = z.object({
  employeeId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(180),
  provider: z.string().trim().max(120).optional().nullable(),
  planType: z.enum(['COURSE', 'CERTIFICATION', 'MENTORSHIP', 'WORKSHOP']).default('COURSE'),
  dueDate: z.string().optional().nullable(),
});

export const submitLearningEvidenceSchema = z.object({
  evidenceNote: z.string().trim().min(5).max(2000),
});

export const verifyLearningSchema = z.object({
  approved: z.boolean(),
});

export const updateRankingConfigSchema = z
  .object({
    activeWorkWeight: z.coerce.number().min(0).max(100),
    taskCompletionWeight: z.coerce.number().min(0).max(100),
    taskPerformanceWeight: z.coerce.number().min(0).max(100),
    attendanceConsistencyWeight: z.coerce.number().min(0).max(100),
    deadlineAdherenceWeight: z.coerce.number().min(0).max(100),
    scheduleComplianceWeight: z.coerce.number().min(0).max(100),
    leaderboardVisibility: z
      .enum(['FULL', 'ANONYMIZED_PEERS', 'SELF_ONLY'])
      .optional()
      .default('FULL'),
  })
  .superRefine((val, ctx) => {
    const total =
      val.activeWorkWeight +
      val.taskCompletionWeight +
      val.taskPerformanceWeight +
      val.attendanceConsistencyWeight +
      val.deadlineAdherenceWeight +
      val.scheduleComplianceWeight;
    if (Math.abs(total - 100) > 0.01) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeWorkWeight'],
        message: `Ranking weights must sum to 100% (currently ${Math.round(total * 100) / 100}%)`,
      });
    }
  });

export const createDirectChatSchema = z.object({
  employeeId: z.string().uuid().optional(),
  targetUserId: z.string().uuid().optional(),
});

export const createGroupChatSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  category: z.string().trim().max(64).optional().nullable(),
  avatarAttachmentId: z.string().uuid().optional().nullable(),
  memberEmployeeIds: z.array(z.string().uuid()).optional().default([]),
  teamId: z.string().uuid().optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  isAnnouncementOnly: z.boolean().optional().default(false),
});

export const updateGroupChatSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  category: z.string().trim().max(64).optional().nullable(),
  avatarAttachmentId: z.string().uuid().optional().nullable(),
  isAnnouncementOnly: z.boolean().optional(),
});

export const manageGroupMembersSchema = z.object({
  addEmployeeIds: z.array(z.string().uuid()).optional().default([]),
  removeUserIds: z.array(z.string().uuid()).optional().default([]),
});

export const sendChatMessageSchema = z.object({
  body: z.string().max(5000).optional().default(''),
  type: z
    .enum(['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT', 'VOICE', 'LINK', 'SYSTEM'])
    .optional()
    .default('TEXT'),
  clientMessageId: z.string().trim().min(4).max(100).optional(),
  replyToMessageId: z.string().uuid().optional().nullable(),
  attachmentIds: z.array(z.string().uuid()).max(10).optional().default([]),
  linkUrl: z.string().trim().max(500).optional().nullable(),
  linkTitle: z.string().trim().max(200).optional().nullable(),
  notifyByEmail: z.boolean().optional().default(false),
});

export const editChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(5000),
});

export const reactChatMessageSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const forwardChatMessageSchema = z.object({
  targetRoomIds: z.array(z.string().uuid()).min(1).max(10),
});

export const pinChatMessageSchema = z.object({
  pinned: z.boolean(),
});

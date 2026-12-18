export type UserRole = 'ADMIN' | 'HR_MANAGER' | 'TEAM_MANAGER' | 'EMPLOYEE';

export type EmployeeStatus = 'ACTIVE' | 'INACTIVE' | 'INVITED';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';

export type InvitationDeliveryStatus =
  | 'DRAFT'
  | 'PENDING'
  | 'SENT'
  | 'DELIVERED'
  | 'FAILED'
  | 'EXPIRED'
  | 'ACCEPTED'
  | 'CANCELLED';

export type SessionStatus = 'WORKING' | 'ON_BREAK' | 'COMPLETED' | 'INTERRUPTED';

export type ConnectionState =
  | 'CONNECTED'
  | 'STALE'
  | 'DISCONNECTED'
  | 'OFFLINE'
  | 'SYNC_PENDING';

export type NotificationType =
  | 'INVITATION_ACCEPTED'
  | 'ONBOARDING_COMPLETED'
  | 'DEVICE_DISCONNECTED'
  | 'DEVICE_REVOKED'
  | 'SYNC_FAILURE'
  | 'INCOMPLETE_SESSION'
  | 'TIME_CORRECTION_REQUEST'
  | 'TIME_CORRECTION_DECISION'
  | 'REPORT_GENERATED'
  | 'SETTINGS_CHANGED'
  | 'MANAGER_MESSAGE'
  | 'REQUEST_UPDATED'
  | 'PERFORMANCE_PUBLISHED'
  | 'RANKING_PUBLISHED'
  | 'BONUS_DECISION'
  | 'RECOGNITION_AWARDED'
  | 'SOP_ASSIGNED'
  | 'GOAL_REVIEW'
  | 'LEARNING_VERIFIED'
  | 'CHAT_MESSAGE'
  | 'CHAT_GROUP_ADDED';

export type DataQualityIssueType =
  | 'HEARTBEAT_GAP'
  | 'INCOMPLETE_SESSION'
  | 'INTERRUPTED_SESSION'
  | 'OPEN_BREAK_RECOVERED'
  | 'UNCLASSIFIED_INTERVAL'
  | 'SYNC_FAILURE'
  | 'PERMISSION_LOST'
  | 'DEVICE_LOCKED'
  | 'CLIENT_CLOCK_DRIFT'
  | 'SYSTEM_SUSPENDED'
  | 'LOW_BATTERY';

export type DataQualitySeverity = 'LOW' | 'MEDIUM' | 'HIGH';
export type DataQualityStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export type OpenBreakRecoveryPolicy = 'CLOSE_AT_CLOCK_OUT' | 'CLOSE_AT_LAST_HEARTBEAT';

export const WS_EVENTS = {
  EMPLOYEE_CLOCKED_IN: 'employee.clocked_in',
  EMPLOYEE_CLOCKED_OUT: 'employee.clocked_out',
  EMPLOYEE_BREAK_STARTED: 'employee.break_started',
  EMPLOYEE_BREAK_ENDED: 'employee.break_ended',
  EMPLOYEE_HEARTBEAT: 'employee.heartbeat',
  EMPLOYEE_ACTIVITY_UPDATED: 'employee.activity_updated',
  DEVICE_CONNECTED: 'device.connected',
  DEVICE_DISCONNECTED: 'device.disconnected',
  SYNCHRONIZATION_COMPLETED: 'synchronization.completed',
  EMPLOYEE_STATUS_CHANGED: 'employee.status_changed',
  SETTINGS_CHANGED: 'organization.settings_changed',
  RANKING_UPDATED: 'ranking.updated',
  RANKING_CONFIG_UPDATED: 'ranking.config_updated',
  BONUS_UPDATED: 'bonus.updated',
  GOAL_UPDATED: 'goal.updated',
  CHAT_ROOM_UPDATED: 'chat.room_updated',
  CHAT_MESSAGE_CREATED: 'chat.message_created',
  CHAT_MESSAGE_UPDATED: 'chat.message_updated',
  CHAT_MESSAGE_DELETED: 'chat.message_deleted',
  CHAT_REACTION_UPDATED: 'chat.reaction_updated',
  CHAT_RECEIPT_UPDATED: 'chat.receipt_updated',
  CHAT_TYPING: 'chat.typing',
  CHAT_PRESENCE: 'chat.presence',
} as const;

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  fullName: string;
  isActive: boolean;
  organizationId: string;
  organizationName: string;
  employeeId: string | null;
  employeeCode: string | null;
  department: string | null;
  designation: string | null;
  dailyTargetMinutes: number | null;
  weeklyTargetMinutes: number | null;
  monitoringAcknowledgedAt: string | null;
  emailVerifiedAt?: string | null;
  onboardingCompletedAt?: string | null;
}

export interface OrganizationSettingsDto {
  id: string;
  organizationId: string;
  organizationName: string;
  timezone: string;
  defaultDailyTargetMinutes: number;
  defaultWeeklyTargetMinutes: number;
  idleThresholdSeconds: number;
  activityBucketSeconds: number;
  heartbeatIntervalSeconds: number;
  dataRetentionDays: number;
  openBreakRecoveryPolicy: OpenBreakRecoveryPolicy;
  notifyOnSyncFailure: boolean;
  notifyOnIncompleteSession: boolean;
  notifyOnDeviceDisconnect: boolean;
}

export interface LiveEmployeeStatusDto {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  employeeStatus: EmployeeStatus;
  sessionId: string | null;
  sessionStatus: SessionStatus | null;
  clockInAt: string | null;
  elapsedSeconds: number;
  breakSeconds: number;
  netWorkSeconds: number;
  activeSeconds: number;
  idleSeconds: number;
  unclassifiedSeconds: number;
  breakActive: boolean;
  activeClassification: 'ACTIVE' | 'IDLE' | 'BREAK' | 'UNCLASSIFIED' | 'NOT_CLOCKED_IN';
  latestHeartbeatAt: string | null;
  deviceId: string | null;
  deviceName: string | null;
  connectionState: ConnectionState;
  syncPendingCount: number;
  batteryPercent?: number | null;
  isCharging?: boolean | null;
  powerStatus?: string | null;
  monitorCount?: number;
  systemUptimeSeconds?: number | null;
  isDisplaySleeping?: boolean;
  isScreenLocked?: boolean;
  lastClockDriftMs?: number;
  lastActiveApp?: string | null;
  idleThresholdSeconds?: number;
  secondsSinceLastInput?: number | null;
  lastInputAt?: string | null;
}

export type MonitoringCapabilityStatus =
  | 'available'
  | 'unavailable'
  | 'permission_required'
  | 'unsupported'
  | 'collecting'
  | 'syncing'
  | 'error';

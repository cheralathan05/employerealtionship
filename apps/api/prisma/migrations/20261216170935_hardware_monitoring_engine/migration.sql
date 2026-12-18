-- AlterTable
ALTER TABLE "activity_events" ADD COLUMN     "mouse_scroll_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "work_sessions" ADD COLUMN     "mouse_scroll_count" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "device_hardware_inventories" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "hostname" VARCHAR(150) NOT NULL,
    "manufacturer" VARCHAR(150),
    "model" VARCHAR(150),
    "windows_edition" VARCHAR(120),
    "windows_version" VARCHAR(80),
    "windows_build" VARCHAR(60),
    "architecture" VARCHAR(40) NOT NULL,
    "cpu_manufacturer" VARCHAR(120),
    "cpu_model" VARCHAR(180),
    "cpu_cores" INTEGER,
    "logical_processors" INTEGER NOT NULL DEFAULT 1,
    "ram_total_mb" INTEGER,
    "display_count" INTEGER NOT NULL DEFAULT 1,
    "primary_resolution" VARCHAR(60),
    "refresh_rate_hz" INTEGER,
    "battery_present" BOOLEAN,
    "battery_health_pct" INTEGER,
    "network_adapters" JSONB,
    "active_interface" VARCHAR(120),
    "boot_time_at" TIMESTAMPTZ(6),
    "app_version" VARCHAR(50),
    "source" VARCHAR(40) NOT NULL DEFAULT 'tauri-native',
    "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "device_hardware_inventories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_telemetry" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "session_id" UUID,
    "cpu_usage_pct" DOUBLE PRECISION,
    "ram_total_mb" INTEGER,
    "ram_available_mb" INTEGER,
    "ram_used_mb" INTEGER,
    "ram_usage_pct" DOUBLE PRECISION,
    "system_uptime_seconds" INTEGER,
    "battery_present" BOOLEAN,
    "battery_percent" INTEGER,
    "battery_health_pct" INTEGER,
    "is_charging" BOOLEAN,
    "ac_connected" BOOLEAN,
    "power_status" VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
    "remaining_battery_min" INTEGER,
    "display_count" INTEGER NOT NULL DEFAULT 1,
    "primary_resolution" VARCHAR(60),
    "refresh_rate_hz" INTEGER,
    "is_display_sleeping" BOOLEAN NOT NULL DEFAULT false,
    "is_screen_locked" BOOLEAN NOT NULL DEFAULT false,
    "network_connected" BOOLEAN NOT NULL DEFAULT true,
    "internet_reachable" BOOLEAN NOT NULL DEFAULT true,
    "active_interface" VARCHAR(120),
    "connection_type" VARCHAR(40) NOT NULL DEFAULT 'unknown',
    "backend_latency_ms" INTEGER,
    "clock_drift_ms" INTEGER NOT NULL DEFAULT 0,
    "timezone_name" VARCHAR(80),
    "active_app_name" VARCHAR(200),
    "status" VARCHAR(32) NOT NULL DEFAULT 'available',
    "source" VARCHAR(40) NOT NULL DEFAULT 'tauri-native',
    "collected_at" TIMESTAMPTZ(6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_telemetry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_system_events" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "session_id" UUID,
    "event_type" VARCHAR(64) NOT NULL,
    "source" VARCHAR(40) NOT NULL DEFAULT 'windows',
    "details" JSONB,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_system_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_monitoring_capabilities" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "capability" VARCHAR(64) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "detail" VARCHAR(240),
    "checked_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "device_monitoring_capabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_error_logs" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "component" VARCHAR(64) NOT NULL,
    "severity" VARCHAR(24) NOT NULL DEFAULT 'WARNING',
    "message" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_error_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "device_hardware_inventories_device_id_key" ON "device_hardware_inventories"("device_id");

-- CreateIndex
CREATE INDEX "device_telemetry_device_id_collected_at_idx" ON "device_telemetry"("device_id", "collected_at");

-- CreateIndex
CREATE INDEX "device_telemetry_session_id_collected_at_idx" ON "device_telemetry"("session_id", "collected_at");

-- CreateIndex
CREATE INDEX "device_system_events_device_id_occurred_at_idx" ON "device_system_events"("device_id", "occurred_at");

-- CreateIndex
CREATE INDEX "device_system_events_event_type_occurred_at_idx" ON "device_system_events"("event_type", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_monitoring_capabilities_device_id_capability_key" ON "device_monitoring_capabilities"("device_id", "capability");

-- CreateIndex
CREATE INDEX "device_error_logs_device_id_occurred_at_idx" ON "device_error_logs"("device_id", "occurred_at");

-- AddForeignKey
ALTER TABLE "device_hardware_inventories" ADD CONSTRAINT "device_hardware_inventories_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_telemetry" ADD CONSTRAINT "device_telemetry_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_telemetry" ADD CONSTRAINT "device_telemetry_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_system_events" ADD CONSTRAINT "device_system_events_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_monitoring_capabilities" ADD CONSTRAINT "device_monitoring_capabilities_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_error_logs" ADD CONSTRAINT "device_error_logs_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

import { formatMinutesAsHoursMinutes, formatSecondsAsClock } from '@tekzow/shared';
import PDFDocument from 'pdfkit';

export interface SessionPdfInput {
  reportRef: string;
  generatedAtIso: string;
  timezone: string;
  isSnapshot: boolean;
  overview: {
    sessionId: string;
    sessionDate: string;
    status: string;
    employeeName: string;
    employeeCode: string;
    department: string;
    designation: string;
    deviceName: string;
    clockInAt: string;
    clockOutAt: string | null;
    elapsedSeconds: number;
    breakSeconds: number;
    netWorkSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    unclassifiedSeconds: number;
    dailyTargetMinutes: number;
    targetCompletionPct: number;
  };
  breaks: {
    totalBreaks: number;
    totalBreakSeconds: number;
    averageCompletedBreakSeconds: number;
    items: Array<{
      index: number;
      startedAt: string;
      endedAt: string | null;
      durationSeconds: number;
      status: string;
      recoveryClosed: boolean;
      note: string | null;
    }>;
  };
  activity: {
    keyboardCount: number;
    mouseClickCount: number;
    mouseScrollCount: number;
    mouseMovementCount: number;
    firstInteractionAt: string | null;
    lastInteractionAt: string | null;
    minuteSeries: Array<{
      minuteLabel: string;
      keyboardCount: number;
      mouseClickCount: number;
      mouseScrollCount: number;
      activeSeconds: number;
      idleSeconds: number;
      unclassifiedSeconds: number;
    }>;
    topApps: Array<{ appName: string; windowTitle: string | null; seconds: number }>;
  };
  device: {
    deviceName: string;
    platform: string;
    osVersion: string | null;
    appVersion: string | null;
    registeredAt: string;
    lastSeenAt: string | null;
    isActive: boolean;
    inventory: {
      hostname?: string | null;
      manufacturer?: string | null;
      model?: string | null;
      windowsEdition?: string | null;
      windowsVersion?: string | null;
      windowsBuild?: string | null;
      architecture?: string | null;
      cpuManufacturer?: string | null;
      cpuModel?: string | null;
      cpuCores?: number | null;
      logicalProcessors?: number | null;
      ramTotalMb?: number | null;
      displayCount?: number | null;
      primaryResolution?: string | null;
      refreshRateHz?: number | null;
      batteryPresent?: boolean | null;
      activeInterface?: string | null;
    } | null;
    capabilities: Array<{ capability: string; status: string; detail: string | null }>;
  } | null;
  telemetrySamples: Array<{
    collectedAt: string;
    cpuUsagePct: number | null;
    ramUsagePct: number | null;
    batteryPercent: number | null;
    powerStatus: string;
    isScreenLocked: boolean;
    networkConnected: boolean;
    displayCount: number;
  }>;
  timelineEvents: Array<{
    timestamp: string;
    category: string;
    title: string;
    source: string;
    durationSeconds: number | null;
    explanation: string;
  }>;
  dataQuality: {
    reliabilityState: string;
    monitoringAvailabilityPct: number;
    missingTelemetryIntervals: number;
    issues: Array<{ issueType: string; severity: string; title: string; status: string }>;
    corrections: Array<{
      status: string;
      reason: string;
      originalClockInAt: string;
      correctedClockInAt: string | null;
      createdAt: string;
    }>;
  };
}

function fmtIst(iso: string | null | undefined, tz: string): string {
  if (!iso) return 'In progress (not ended)';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date(iso));
}

function drawSectionHeading(doc: PDFKit.PDFDocument, pageTag: string, title: string) {
  doc.fontSize(9).fillColor('#0891b2').text(`TEKZOW SESSION INTELLIGENCE REPORT  |  ${pageTag}`);
  doc.moveDown(0.2);
  doc.fontSize(17).fillColor('#0f172a').text(title);
  doc.moveTo(45, doc.y + 4).lineTo(550, doc.y + 4).strokeColor('#cbd5e1').stroke();
  doc.moveDown(0.9);
}

function drawKvTable(
  doc: PDFKit.PDFDocument,
  rows: Array<[string, string]>,
) {
  for (const [k, v] of rows) {
    if (doc.y > 745) doc.addPage();
    const y = doc.y;
    doc.fontSize(9.5).fillColor('#475569').text(k, 45, y, { width: 175 });
    doc.fontSize(9.5).fillColor('#0f172a').text(v || 'Not available', 225, y, { width: 325 });
    doc.moveDown(0.35);
  }
}

export async function buildSevenPageSessionPdf(data: SessionPdfInput): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      margin: 45,
      size: 'A4',
      bufferPages: true,
      info: {
        Title: `Tekzow Session Report ${data.reportRef}`,
        Author: 'Tekzow Workforce OS',
        Subject: `Employee Session Report (${data.overview.employeeCode})`,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const tz = data.timezone || 'Asia/Kolkata';

    // PAGE 1 — SESSION SUMMARY
    drawSectionHeading(doc, 'PAGE 1 OF 7 — SESSION SUMMARY', 'Executive Session Summary');
    if (data.isSnapshot) {
      doc
        .fontSize(9.5)
        .fillColor('#b45309')
        .text(
          `[LIVE SNAPSHOT] Session is currently active. Totals reflect verified records as of ${fmtIst(data.generatedAtIso, tz)}.`,
        );
      doc.moveDown(0.6);
    }
    drawKvTable(doc, [
      ['Report Reference', data.reportRef],
      ['Session ID', data.overview.sessionId],
      ['Employee Name', `${data.overview.employeeName} (${data.overview.employeeCode})`],
      ['Department / Designation', `${data.overview.department} / ${data.overview.designation}`],
      ['Session Date', data.overview.sessionDate],
      ['Registered Device', data.overview.deviceName],
      ['Session Status', data.overview.status],
      ['Clock-In Timestamp', fmtIst(data.overview.clockInAt, tz)],
      ['Clock-Out Timestamp', data.overview.clockOutAt ? fmtIst(data.overview.clockOutAt, tz) : 'Ongoing (no fabricated end)'],
      ['Total Elapsed Duration', formatSecondsAsClock(data.overview.elapsedSeconds)],
      ['Total Break Duration', formatSecondsAsClock(data.overview.breakSeconds)],
      ['Net Working Duration', formatSecondsAsClock(data.overview.netWorkSeconds)],
      ['Configured Daily Target', formatMinutesAsHoursMinutes(data.overview.dailyTargetMinutes)],
      ['Target Completion', `${data.overview.targetCompletionPct}%`],
      ['Display Timezone', tz],
      ['Report Generated At', fmtIst(data.generatedAtIso, tz)],
    ]);

    // PAGE 2 — ATTENDANCE AND BREAK DETAILS
    doc.addPage();
    drawSectionHeading(doc, 'PAGE 2 OF 7 — ATTENDANCE & BREAKS', 'Attendance Calculation & Break History');
    drawKvTable(doc, [
      ['Formula: Elapsed', 'Clock-Out (or Snapshot Time) minus Clock-In'],
      ['Formula: Net Working', 'Elapsed Duration minus Total Break Duration'],
      ['Total Recorded Breaks', `${data.breaks.totalBreaks}`],
      ['Total Break Duration', formatSecondsAsClock(data.breaks.totalBreakSeconds)],
      ['Avg Completed Break', formatSecondsAsClock(data.breaks.averageCompletedBreakSeconds)],
    ]);
    doc.moveDown(0.7);
    doc.fontSize(11).fillColor('#0f172a').text('Break Intervals');
    doc.moveDown(0.3);

    if (data.breaks.items.length === 0) {
      doc.fontSize(9.5).fillColor('#64748b').text('No break intervals were recorded during this session.');
    } else {
      const renderBreakHeader = () => {
        const y = doc.y;
        doc.fontSize(8.5).fillColor('#334155');
        doc.text('#', 45, y, { width: 25 });
        doc.text('Start Time', 72, y, { width: 135 });
        doc.text('End Time', 210, y, { width: 135 });
        doc.text('Duration', 350, y, { width: 65 });
        doc.text('Status / Notes', 420, y, { width: 130 });
        doc.moveTo(45, doc.y + 3).lineTo(550, doc.y + 3).strokeColor('#cbd5e1').stroke();
        doc.moveDown(0.5);
      };
      renderBreakHeader();
      for (const b of data.breaks.items) {
        if (doc.y > 740) {
          doc.addPage();
          renderBreakHeader();
        }
        const y = doc.y;
        doc.fontSize(8.5).fillColor('#0f172a');
        doc.text(String(b.index), 45, y, { width: 25 });
        doc.text(fmtIst(b.startedAt, tz), 72, y, { width: 135 });
        doc.text(b.endedAt ? fmtIst(b.endedAt, tz) : 'Open', 210, y, { width: 135 });
        doc.text(formatSecondsAsClock(b.durationSeconds), 350, y, { width: 65 });
        doc.text(`${b.status}${b.recoveryClosed ? ' (Recovered)' : ''}${b.note ? ` - ${b.note}` : ''}`, 420, y, {
          width: 130,
        });
        doc.moveDown(0.5);
      }
    }

    // PAGE 3 — ACTIVITY ANALYSIS
    doc.addPage();
    drawSectionHeading(doc, 'PAGE 3 OF 7 — ACTIVITY ANALYSIS', 'Activity Classification & Interaction Aggregates');
    const totalClass =
      data.overview.activeSeconds + data.overview.idleSeconds + data.overview.unclassifiedSeconds;
    const pctOf = (s: number) => (totalClass > 0 ? `${Math.round((s / totalClass) * 1000) / 10}%` : '0%');
    drawKvTable(doc, [
      ['Active Duration', `${formatSecondsAsClock(data.overview.activeSeconds)} (${pctOf(data.overview.activeSeconds)})`],
      ['Idle Duration', `${formatSecondsAsClock(data.overview.idleSeconds)} (${pctOf(data.overview.idleSeconds)})`],
      ['Unclassified Duration', `${formatSecondsAsClock(data.overview.unclassifiedSeconds)} (${pctOf(data.overview.unclassifiedSeconds)})`],
      ['Keyboard Interactions', String(data.activity.keyboardCount)],
      ['Mouse Clicks', String(data.activity.mouseClickCount)],
      ['Scroll Interactions', String(data.activity.mouseScrollCount)],
      ['First Qualifying Interaction', fmtIst(data.activity.firstInteractionAt, tz)],
      ['Last Qualifying Interaction', fmtIst(data.activity.lastInteractionAt, tz)],
    ]);

    // Visual proportional bar chart generated directly from real durations
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor('#0f172a').text('Proportional Classification Chart');
    doc.moveDown(0.3);
    const barY = doc.y;
    const barW = 505;
    if (totalClass > 0) {
      const aW = Math.round((data.overview.activeSeconds / totalClass) * barW);
      const iW = Math.round((data.overview.idleSeconds / totalClass) * barW);
      const uW = Math.max(0, barW - aW - iW);
      if (aW > 0) doc.rect(45, barY, aW, 14).fill('#10b981');
      if (iW > 0) doc.rect(45 + aW, barY, iW, 14).fill('#f59e0b');
      if (uW > 0) doc.rect(45 + aW + iW, barY, uW, 14).fill('#64748b');
    } else {
      doc.rect(45, barY, barW, 14).fill('#e2e8f0');
    }
    doc.y = barY + 22;
    doc.fontSize(8.5).fillColor('#475569').text('Legend: Green = Active | Amber = Idle | Slate = Unclassified');
    doc.moveDown(0.7);

    doc.fontSize(10.5).fillColor('#0f172a').text('Activity Minute Buckets');
    doc.moveDown(0.3);
    if (data.activity.minuteSeries.length === 0) {
      doc.fontSize(9.5).fillColor('#64748b').text('No synchronized 60-second activity buckets were recorded for this session.');
    } else {
      const renderActHdr = () => {
        const y = doc.y;
        doc.fontSize(8.5).fillColor('#334155');
        doc.text('Minute', 45, y, { width: 110 });
        doc.text('Keys', 160, y, { width: 55 });
        doc.text('Clicks', 220, y, { width: 55 });
        doc.text('Scrolls', 280, y, { width: 55 });
        doc.text('Active (s)', 340, y, { width: 65 });
        doc.text('Idle (s)', 410, y, { width: 65 });
        doc.text('Uncl. (s)', 480, y, { width: 65 });
        doc.moveTo(45, doc.y + 3).lineTo(550, doc.y + 3).strokeColor('#cbd5e1').stroke();
        doc.moveDown(0.45);
      };
      renderActHdr();
      for (const m of data.activity.minuteSeries.slice(0, 120)) {
        if (doc.y > 745) {
          doc.addPage();
          renderActHdr();
        }
        const y = doc.y;
        doc.fontSize(8.5).fillColor('#0f172a');
        doc.text(m.minuteLabel, 45, y, { width: 110 });
        doc.text(String(m.keyboardCount), 160, y, { width: 55 });
        doc.text(String(m.mouseClickCount), 220, y, { width: 55 });
        doc.text(String(m.mouseScrollCount), 280, y, { width: 55 });
        doc.text(String(m.activeSeconds), 340, y, { width: 65 });
        doc.text(String(m.idleSeconds), 410, y, { width: 65 });
        doc.text(String(m.unclassifiedSeconds), 480, y, { width: 65 });
        doc.moveDown(0.35);
      }
    }

    // PAGE 4 — COMPUTER HARDWARE DETAILS
    doc.addPage();
    drawSectionHeading(doc, 'PAGE 4 OF 7 — HARDWARE INVENTORY', 'Laptop & Device Hardware Specification');
    const inv = data.device?.inventory;
    if (!data.device) {
      doc.fontSize(9.5).fillColor('#64748b').text('No registered workstation record was linked to this session.');
    } else {
      drawKvTable(doc, [
        ['Registered Device', `${data.device.deviceName} (${data.device.platform})`],
        ['Device Status', data.device.isActive ? 'Authorized Active' : 'Revoked'],
        ['Registered Timestamp', fmtIst(data.device.registeredAt, tz)],
        ['Desktop App Version', data.device.appVersion ?? 'Not reported'],
        ['Hostname', inv?.hostname ?? 'Unavailable'],
        ['Manufacturer & Model', inv?.manufacturer ? `${inv.manufacturer} ${inv.model ?? ''}` : 'Unavailable'],
        ['Operating System', inv?.windowsEdition ? `${inv.windowsEdition} ${inv.windowsVersion ?? ''} (Build ${inv.windowsBuild ?? '?'})` : (data.device.osVersion ?? 'Unavailable')],
        ['Architecture', inv?.architecture ?? 'Unavailable'],
        ['CPU Model', inv?.cpuModel ? `${inv.cpuModel} (${inv.logicalProcessors ?? '?'} logical)` : 'Unavailable'],
        ['Total RAM', inv?.ramTotalMb ? `${inv.ramTotalMb} MB (~${Math.round(inv.ramTotalMb / 1024)} GB)` : 'Unavailable'],
        ['Connected Displays', `${inv?.displayCount ?? 1} (${inv?.primaryResolution ?? 'Resolution unavailable'}${inv?.refreshRateHz ? ` @ ${inv.refreshRateHz}Hz` : ''})`],
        ['Battery Present', inv?.batteryPresent === true ? 'Yes' : inv?.batteryPresent === false ? 'No (AC Desktop)' : 'Unavailable'],
        ['Active Network Adapter', inv?.activeInterface ?? 'Unavailable'],
      ]);
      if (data.device.capabilities.length > 0) {
        doc.moveDown(0.5);
        doc.fontSize(10.5).fillColor('#0f172a').text('Monitoring Capabilities');
        doc.moveDown(0.3);
        for (const c of data.device.capabilities) {
          doc.fontSize(8.5).fillColor('#0f172a').text(`• ${c.capability}: ${c.status}${c.detail ? ` — ${c.detail}` : ''}`);
        }
      }
    }

    // PAGE 5 — SYSTEM TELEMETRY
    doc.addPage();
    drawSectionHeading(doc, 'PAGE 5 OF 7 — SYSTEM TELEMETRY', 'CPU, Memory, Battery & Network History');
    if (data.telemetrySamples.length === 0) {
      doc
        .fontSize(9.5)
        .fillColor('#64748b')
        .text('No periodic hardware telemetry samples were recorded during this session window. Missing readings are never fabricated.');
    } else {
      // Bar chart of CPU % across up to 30 real samples
      doc.fontSize(10).fillColor('#0f172a').text('Observed CPU Utilization Samples (%)');
      doc.moveDown(0.3);
      const chartTop = doc.y;
      const chartH = 44;
      const sampleSlice = data.telemetrySamples.slice(0, 30);
      const colW = Math.max(4, Math.floor(490 / Math.max(1, sampleSlice.length)));
      sampleSlice.forEach((s, idx) => {
        const pct = Math.min(100, Math.max(0, s.cpuUsagePct ?? 0));
        const h = Math.round((pct / 100) * chartH);
        doc.rect(45 + idx * colW, chartTop + chartH - h, Math.max(2, colW - 2), h).fill('#0891b2');
      });
      doc.y = chartTop + chartH + 10;

      const renderTelHdr = () => {
        const y = doc.y;
        doc.fontSize(8.5).fillColor('#334155');
        doc.text('Timestamp (IST)', 45, y, { width: 135 });
        doc.text('CPU %', 185, y, { width: 50 });
        doc.text('RAM %', 240, y, { width: 50 });
        doc.text('Battery / Power', 295, y, { width: 120 });
        doc.text('Lock / Net', 420, y, { width: 130 });
        doc.moveTo(45, doc.y + 3).lineTo(550, doc.y + 3).strokeColor('#cbd5e1').stroke();
        doc.moveDown(0.45);
      };
      renderTelHdr();
      for (const s of data.telemetrySamples.slice(0, 80)) {
        if (doc.y > 745) {
          doc.addPage();
          renderTelHdr();
        }
        const y = doc.y;
        doc.fontSize(8.5).fillColor('#0f172a');
        doc.text(fmtIst(s.collectedAt, tz), 45, y, { width: 135 });
        doc.text(s.cpuUsagePct !== null ? `${s.cpuUsagePct}%` : 'N/A', 185, y, { width: 50 });
        doc.text(s.ramUsagePct !== null ? `${s.ramUsagePct}%` : 'N/A', 240, y, { width: 50 });
        doc.text(`${s.batteryPercent !== null ? `${s.batteryPercent}%` : 'N/A'} (${s.powerStatus})`, 295, y, {
          width: 120,
        });
        doc.text(`${s.isScreenLocked ? 'Locked' : 'Unlocked'} / ${s.networkConnected ? 'Online' : 'Offline'}`, 420, y, {
          width: 130,
        });
        doc.moveDown(0.35);
      }
    }

    // PAGE 6 — SESSION TIMELINE AND AUDIT
    doc.addPage();
    drawSectionHeading(doc, 'PAGE 6 OF 7 — TIMELINE & AUDIT', 'Chronological Session Timeline, Quality & Corrections');
    drawKvTable(doc, [
      ['Data Reliability State', data.dataQuality.reliabilityState],
      ['Monitoring Availability', `${data.dataQuality.monitoringAvailabilityPct}%`],
      ['Missing Telemetry Intervals', String(data.dataQuality.missingTelemetryIntervals)],
      ['Data-Quality Issues Flagged', String(data.dataQuality.issues.length)],
      ['Correction Records', String(data.dataQuality.corrections.length)],
    ]);
    doc.moveDown(0.5);
    doc.fontSize(10.5).fillColor('#0f172a').text('Chronological Timeline Events');
    doc.moveDown(0.3);
    if (data.timelineEvents.length === 0) {
      doc.fontSize(9.5).fillColor('#64748b').text('No timeline events recorded.');
    } else {
      for (const ev of data.timelineEvents.slice(0, 80)) {
        if (doc.y > 745) doc.addPage();
        doc
          .fontSize(8.5)
          .fillColor('#0f172a')
          .text(
            `${fmtIst(ev.timestamp, tz)}  [${ev.category}] ${ev.title} (${ev.source})${ev.durationSeconds ? ` — ${formatSecondsAsClock(ev.durationSeconds)}` : ''}`,
          );
      }
    }

    // PAGE 7 — REPORT DEFINITIONS AND PRIVACY
    doc.addPage();
    drawSectionHeading(doc, 'PAGE 7 OF 7 — DEFINITIONS & PRIVACY', 'Methodology & Privacy Guarantees');
    drawKvTable(doc, [
      ['Elapsed Time', 'Clock-Out timestamp minus Clock-In timestamp (or Snapshot time if active).'],
      ['Break Time', 'Sum of merged valid break intervals strictly excluded from working time.'],
      ['Net Working Time', 'Elapsed Time minus Break Time. Never counts break durations as work.'],
      ['Active Time', 'Classified intervals with qualifying input activity within the idle threshold.'],
      ['Idle Time', 'Classified intervals where monitoring ran cleanly and exceeded idle threshold.'],
      ['Unclassified Time', 'Intervals where screen lock, sleep, shutdown, or permission loss prevented verification.'],
      ['Strict Privacy Exclusions', 'Tekzow NEVER captures typed text, passwords, key identities, screenshots, screen recordings, clipboard contents, webcam, microphone, or mouse coordinates.'],
      ['Report Timezone', tz],
      ['Report Reference & Timestamp', `${data.reportRef} — ${fmtIst(data.generatedAtIso, tz)}`],
    ]);

    // Apply consistent footer + Page X of Y across every page
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .fontSize(8)
        .fillColor('#64748b')
        .text(
          `Tekzow Enterprise Report  |  Ref: ${data.reportRef}  |  ${tz}  |  Page ${i + 1} of ${range.count}`,
          45,
          785,
          { align: 'center', width: 505 },
        );
    }

    doc.end();
  });
}

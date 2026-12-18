import { formatMinutesAsHoursMinutes, formatSecondsAsClock } from '@tekzow/shared';
import PDFDocument from 'pdfkit';

export interface ComprehensiveReportPayload {
  reportId: string;
  type: string;
  scope?: 'ADMIN' | 'EMPLOYEE';
  reportTitle: string;
  categoryLabel: string;
  organizationName: string;
  generatedAt: string;
  generatedByAdmin: {
    name: string;
    email: string;
  };
  timezone: string;
  range: { from: string; to: string };
  filters: {
    department: string | null;
    employeeId: string | null;
    employeeLabel: string | null;
  };
  executiveSummary: {
    totalEmployees: number;
    totalWorkingMinutes: number;
    totalActiveMinutes: number;
    totalIdleMinutes: number;
    totalBreakMinutes: number;
    totalElapsedMinutes: number;
    avgProductivityPct: number;
    attendancePct: number;
    completedTasks: number;
    pendingTasks: number;
    totalKeyboardCount: number;
    totalMouseClickCount: number;
    totalBonusesPaidCents: number;
    bonusCurrency: string;
    dataQualityFlagCount: number;
    narrativeSummary: string;
  };
  rows: Array<{
    date: string;
    employeeId: string;
    employeeCode: string;
    fullName: string;
    department: string;
    designation: string;
    totalMinutes: number;
    breakMinutes: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    unclassifiedMinutes: number;
    keyboardCount: number;
    mouseClickCount: number;
    mouseMovementCount: number;
    targetMinutes: number;
    completionPct: number;
    hasDataQualityWarning: boolean;
  }>;
  employeeDetails: Array<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    email: string;
    department: string;
    designation: string;
    daysAttended: number;
    firstLoginAt: string | null;
    lastLogoutAt: string | null;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    breakCount: number;
    keyboardCount: number;
    mouseClickCount: number;
    targetCompletionPct: number;
    attendancePct: number;
    completedGoals: number;
    pendingGoals: number;
    rankingPosition: number | null;
    productivityScore: number;
    bonusesPaidCents: number;
    bonusCount: number;
    warningDays: number;
  }>;
  sessionsAndBreaks: Array<{
    sessionId: string;
    date: string;
    employeeCode: string;
    employeeName: string;
    department: string;
    status: string;
    clockInAt: string;
    clockOutAt: string | null;
    netWorkSeconds: number;
    breakSeconds: number;
    activeSeconds: number;
    idleSeconds: number;
    breakDetails: string;
  }>;
  dailyBreakdown: Array<{
    date: string;
    employeesActive: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    avgCompletionPct: number;
    attendancePct: number;
  }>;
  weeklyBreakdown: Array<{
    weekLabel: string;
    employeesActive: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    avgCompletionPct: number;
  }>;
  monthlyBreakdown: Array<{
    month: string;
    employeesActive: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    breakMinutes: number;
    avgCompletionPct: number;
  }>;
  departmentComparison: Array<{
    department: string;
    employeeCount: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    avgCompletionPct: number;
    completedGoals: number;
  }>;
  teamPerformance: Array<{
    teamName: string;
    memberCount: number;
    memberNames: string;
    combinedActiveMinutes: number;
    combinedIdleMinutes: number;
    completedGoals: number;
    productivityScore: number;
    rank: number;
  }>;
  rankings: {
    dailyTop: Array<{ rank: number; employeeCode: string; fullName: string; score: number; activeMinutes: number }>;
    weeklyTop: Array<{ rank: number; employeeCode: string; fullName: string; score: number; activeMinutes: number }>;
    overallTop: Array<{ rank: number; employeeCode: string; fullName: string; score: number; activeMinutes: number; reasons: string }>;
  };
  goalsRecords: Array<{
    title: string;
    employeeCode: string;
    employeeName: string;
    status: string;
    progressPct: number;
    deadlineAt: string | null;
    completedAt: string | null;
  }>;
  bonusRecords: Array<{
    transactionCode: string;
    employeeCode: string;
    employeeName: string;
    category: string;
    amountCents: number;
    currency: string;
    paymentStatus: string;
    reason: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
  dataQualityIssues: Array<{
    detectedAt: string;
    employeeCode: string;
    employeeName: string;
    issueType: string;
    severity: string;
    status: string;
    title: string;
    description: string;
  }>;
  totals: {
    totalMinutes: number;
    breakMinutes: number;
    netWorkMinutes: number;
    activeMinutes: number;
    idleMinutes: number;
    unclassifiedMinutes: number;
    keyboardCount: number;
    mouseClickCount: number;
    mouseMovementCount: number;
  };
}

const ACCENT_PURPLE = '#7546FF';
const INK_BLACK = '#0A0A0A';
const CHARCOAL = '#18181B';
const SLATE_MUTED = '#52525B';
const BORDER_LIGHT = '#E4E4E7';
const BG_TINT = '#F7F5FF';
const BG_CARD_LIGHT = '#FAFAFA';

function fmtTs(iso: string | null | undefined, tz: string): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: tz,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function fmtMoney(cents: number, currency = 'INR'): string {
  const upper = (currency || 'INR').toUpperCase();
  const val = (cents / 100).toFixed(2);
  return `${upper} ${val}`;
}

function truncateText(text: string | null | undefined, max: number): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '—';
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

interface TableColumn {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

function drawSectionHeader(
  doc: PDFKit.PDFDocument,
  kicker: string,
  title: string,
  subtitle?: string,
) {
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const x = doc.page.margins.left;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(ACCENT_PURPLE).text(kicker.toUpperCase(), x, doc.y);
  doc.moveDown(0.15);
  doc.font('Helvetica-Bold').fontSize(15).fillColor(INK_BLACK).text(title, x, doc.y, { width: pageWidth });
  if (subtitle) {
    doc.font('Helvetica').fontSize(9).fillColor(SLATE_MUTED).text(subtitle, x, doc.y + 1, { width: pageWidth });
  }
  doc.moveTo(x, doc.y + 5).lineTo(x + pageWidth, doc.y + 5).lineWidth(1).strokeColor(INK_BLACK).stroke();
  doc.y += 12;
}

function drawTable(
  doc: PDFKit.PDFDocument,
  columns: TableColumn[],
  rows: string[][],
  options: { emptyText: string; kicker: string; title: string },
) {
  const startX = doc.page.margins.left;
  const totalWidth = columns.reduce((s, c) => s + c.width, 0);
  const bottomLimit = doc.page.height - doc.page.margins.bottom - 26;

  if (rows.length === 0) {
    doc.font('Helvetica-Oblique').fontSize(9.5).fillColor(SLATE_MUTED).text(options.emptyText, startX, doc.y);
    doc.moveDown(0.8);
    return;
  }

  const renderHeaderRow = () => {
    const headerY = doc.y;
    doc.save();
    doc.rect(startX, headerY, totalWidth, 20).fill(INK_BLACK);
    doc.restore();

    let cx = startX + 6;
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#FFFFFF');
    for (const col of columns) {
      doc.text(col.label, cx, headerY + 6, {
        width: col.width - 10,
        align: col.align ?? 'left',
        lineBreak: false,
        ellipsis: true,
      });
      cx += col.width;
    }
    doc.y = headerY + 21;
  };

  renderHeaderRow();

  rows.forEach((row, idx) => {
    const rowHeight = 19;
    if (doc.y + rowHeight > bottomLimit) {
      doc.addPage({ size: 'A4', layout: 'landscape', margins: { top: 48, bottom: 42, left: 36, right: 36 } });
      drawSectionHeader(doc, `${options.kicker} (CONT.)`, options.title);
      renderHeaderRow();
    }

    const rowY = doc.y;
    if (idx % 2 === 1) {
      doc.save();
      doc.rect(startX, rowY, totalWidth, rowHeight).fill(BG_CARD_LIGHT);
      doc.restore();
    }

    let cx = startX + 6;
    doc.font('Helvetica').fontSize(7.8).fillColor(CHARCOAL);
    columns.forEach((col, ci) => {
      doc.text(row[ci] ?? '—', cx, rowY + 5, {
        width: col.width - 10,
        align: col.align ?? 'left',
        lineBreak: false,
        ellipsis: true,
      });
      cx += col.width;
    });

    doc.moveTo(startX, rowY + rowHeight).lineTo(startX + totalWidth, rowY + rowHeight).lineWidth(0.4).strokeColor(BORDER_LIGHT).stroke();
    doc.y = rowY + rowHeight;
  });

  doc.moveDown(0.8);
}

function drawHorizontalBarChart(
  doc: PDFKit.PDFDocument,
  title: string,
  items: Array<{ label: string; value: number; displayValue: string; secondaryValue?: number; color?: string }>,
  x: number,
  y: number,
  width: number,
): number {
  doc.font('Helvetica-Bold').fontSize(10).fillColor(INK_BLACK).text(title, x, y);
  let curY = y + 16;

  if (items.length === 0) {
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor(SLATE_MUTED).text('No recorded metric bars in range.', x, curY);
    return curY + 20;
  }

  const maxVal = Math.max(1, ...items.map((i) => i.value + (i.secondaryValue ?? 0)));
  const labelW = 130;
  const valW = 72;
  const barMaxW = Math.max(80, width - labelW - valW - 14);

  for (const item of items.slice(0, 8)) {
    doc.font('Helvetica').fontSize(8).fillColor(CHARCOAL).text(truncateText(item.label, 22), x, curY + 2, {
      width: labelW - 6,
      lineBreak: false,
    });

    const barX = x + labelW;
    doc.save();
    doc.roundedRect(barX, curY + 2, barMaxW, 10, 2).fill('#ECECF1');
    const primaryW = Math.max(2, Math.round((item.value / maxVal) * barMaxW));
    doc.roundedRect(barX, curY + 2, primaryW, 10, 2).fill(item.color ?? ACCENT_PURPLE);
    if (item.secondaryValue && item.secondaryValue > 0) {
      const secW = Math.max(2, Math.round((item.secondaryValue / maxVal) * barMaxW));
      doc.rect(barX + Math.min(barMaxW - secW, primaryW), curY + 2, secW, 10).fill('#A1A1AA');
    }
    doc.restore();

    doc.font('Helvetica-Bold').fontSize(8).fillColor(INK_BLACK).text(item.displayValue, barX + barMaxW + 8, curY + 2, {
      width: valW,
      align: 'right',
      lineBreak: false,
    });
    curY += 18;
  }
  return curY + 8;
}

export async function buildCorporateReportPdf(data: ComprehensiveReportPayload): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'portrait',
      margins: { top: 52, bottom: 44, left: 42, right: 42 },
      bufferPages: true,
      info: {
        Title: `${data.organizationName} — ${data.reportTitle}`,
        Author: data.generatedByAdmin.name,
        Subject: `${data.categoryLabel} (${data.range.from} to ${data.range.to})`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const tz = data.timezone || 'Asia/Kolkata';

    // =========================================================================
    // PAGE 1 (A4 PORTRAIT): CORPORATE COVER PAGE
    // =========================================================================
    const pw = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const cx = doc.page.margins.left;

    // Monolithic Top Accent Bar
    doc.save();
    doc.rect(0, 0, doc.page.width, 160).fill(INK_BLACK);
    doc.rect(0, 154, doc.page.width, 6).fill(ACCENT_PURPLE);
    doc.restore();

    doc.font('Helvetica-Bold').fontSize(10).fillColor('#C4B5FD').text(
      data.scope === 'EMPLOYEE'
        ? 'TEKZOW EMPLOYEE SELF-SERVICE INTELLIGENCE'
        : 'TEKZOW ENTERPRISE WORKFORCE INTELLIGENCE',
      cx,
      44,
    );
    doc.font('Helvetica-Bold').fontSize(26).fillColor('#FFFFFF').text(data.organizationName, cx, 64, { width: pw });
    doc.font('Helvetica').fontSize(12).fillColor('#D4D4D8').text(data.reportTitle, cx, 102, { width: pw });

    doc.y = 195;
    doc.font('Helvetica-Bold').fontSize(13).fillColor(INK_BLACK).text('Report Specification & Audit Metadata', cx, doc.y);
    doc.moveTo(cx, doc.y + 4).lineTo(cx + pw, doc.y + 4).lineWidth(1.5).strokeColor(ACCENT_PURPLE).stroke();
    doc.y += 18;

    const metaRows: Array<[string, string]> = [
      ['Report Identification No.', data.reportId],
      ['Company / Organization', data.organizationName],
      ['Report Category', data.categoryLabel],
      ['Selected Date Range', `${data.range.from} to ${data.range.to} (${tz})`],
      ['Department Filter', data.filters.department || 'All Departments'],
      ['Employee Filter', data.filters.employeeLabel || 'All Employees'],
      [
        data.scope === 'EMPLOYEE' ? 'Generated By (Employee)' : 'Generated By (Admin)',
        `${data.generatedByAdmin.name} (${data.generatedByAdmin.email})`,
      ],
      ['Generated Timestamp', fmtTs(data.generatedAt, tz)],
      ['Matched Summary Rows', `${data.rows.length} daily records · ${data.employeeDetails.length} employee profiles`],
    ];

    for (const [k, v] of metaRows) {
      const y = doc.y;
      doc.save();
      doc.roundedRect(cx, y - 3, pw, 22, 4).fill(BG_CARD_LIGHT);
      doc.restore();
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(SLATE_MUTED).text(k, cx + 10, y + 3, { width: 175 });
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK_BLACK).text(v, cx + 195, y + 3, { width: pw - 205 });
      doc.y = y + 26;
    }

    doc.y += 18;
    doc.save();
    doc.roundedRect(cx, doc.y, pw, 90, 8).fillAndStroke(BG_TINT, ACCENT_PURPLE);
    doc.restore();
    doc.font('Helvetica-Bold').fontSize(10).fillColor(ACCENT_PURPLE).text('DATA INTEGRITY & AUDIT CERTIFICATION', cx + 14, doc.y + 12);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(CHARCOAL)
      .text(
        'Every metric, attendance interval, session duration, ranking position, goal milestone, and bonus transaction in this document is compiled directly from verified PostgreSQL records at export time. No estimated or placeholder statistics are included. Export logged in Organization Audit Trail.',
        cx + 14,
        doc.y + 30,
        { width: pw - 28 },
      );

    // =========================================================================
    // PAGE 2 (A4 PORTRAIT): EXECUTIVE SUMMARY & KPI CARDS
    // =========================================================================
    doc.addPage({ size: 'A4', layout: 'portrait', margins: { top: 52, bottom: 44, left: 42, right: 42 } });
    drawSectionHeader(
      doc,
      'Section 01 · Executive Summary',
      data.scope === 'EMPLOYEE'
        ? 'Personal Workforce KPIs & Performance Overview'
        : 'Organization Workforce KPIs & Performance Overview',
      `Snapshot across ${data.range.from} to ${data.range.to} (${data.filters.employeeLabel || data.filters.department || 'All Departments'})`,
    );

    const es = data.executiveSummary;
    const kpiCards: Array<{ label: string; value: string; sub: string; highlight?: boolean }> = [
      { label: 'Total Employees', value: String(es.totalEmployees), sub: 'In selected filter scope', highlight: true },
      { label: 'Total Working Hours', value: formatMinutesAsHoursMinutes(es.totalWorkingMinutes), sub: 'Verified net working time' },
      { label: 'Total Active Hours', value: formatMinutesAsHoursMinutes(es.totalActiveMinutes), sub: 'Engaged desktop activity' },
      { label: 'Total Idle Hours', value: formatMinutesAsHoursMinutes(es.totalIdleMinutes), sub: 'Unplanned inactivity' },
      { label: 'Total Break Hours', value: formatMinutesAsHoursMinutes(es.totalBreakMinutes), sub: 'Approved scheduled breaks' },
      { label: 'Avg Productivity', value: `${es.avgProductivityPct}%`, sub: 'Target completion rate', highlight: true },
      { label: 'Attendance Rate', value: `${es.attendancePct}%`, sub: 'Period attendance compliance' },
      { label: 'Tasks & Goals', value: `${es.completedTasks} / ${es.completedTasks + es.pendingTasks}`, sub: `${es.pendingTasks} pending/active` },
    ];

    const colGap = 12;
    const cardW = (pw - colGap) / 2;
    const cardH = 62;
    let kpiY = doc.y;

    kpiCards.forEach((card, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = cx + col * (cardW + colGap);
      const by = kpiY + row * (cardH + 10);

      doc.save();
      if (card.highlight) {
        doc.roundedRect(bx, by, cardW, cardH, 6).fill(INK_BLACK);
        doc.rect(bx, by, 4, cardH).fill(ACCENT_PURPLE);
      } else {
        doc.roundedRect(bx, by, cardW, cardH, 6).fillAndStroke('#FFFFFF', BORDER_LIGHT);
        doc.rect(bx, by, 4, cardH).fill(INK_BLACK);
      }
      doc.restore();

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(card.highlight ? '#C4B5FD' : SLATE_MUTED)
        .text(card.label.toUpperCase(), bx + 14, by + 10, { width: cardW - 24 });
      doc
        .font('Helvetica-Bold')
        .fontSize(17)
        .fillColor(card.highlight ? '#FFFFFF' : INK_BLACK)
        .text(card.value, bx + 14, by + 23, { width: cardW - 24 });
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor(card.highlight ? '#D4D4D8' : SLATE_MUTED)
        .text(card.sub, bx + 14, by + 45, { width: cardW - 24 });
    });

    doc.y = kpiY + Math.ceil(kpiCards.length / 2) * (cardH + 10) + 12;

    doc.save();
    doc.roundedRect(cx, doc.y, pw, 92, 6).fillAndStroke(BG_CARD_LIGHT, BORDER_LIGHT);
    doc.restore();
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK_BLACK).text('Overall Performance Summary', cx + 12, doc.y + 10);
    doc.font('Helvetica').fontSize(9).fillColor(CHARCOAL).text(es.narrativeSummary, cx + 12, doc.y + 26, { width: pw - 24 });
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(ACCENT_PURPLE)
      .text(
        `Keyboard Events: ${es.totalKeyboardCount.toLocaleString()}   |   Mouse Clicks: ${es.totalMouseClickCount.toLocaleString()}   |   Bonuses Paid: ${fmtMoney(es.totalBonusesPaidCents, es.bonusCurrency)}   |   Quality Warnings: ${es.dataQualityFlagCount}`,
        cx + 12,
        doc.y + 68,
        { width: pw - 24 },
      );

    // =========================================================================
    // PAGE 3 (A4 PORTRAIT): VISUAL ANALYTICS CHARTS
    // =========================================================================
    doc.addPage({ size: 'A4', layout: 'portrait', margins: { top: 52, bottom: 44, left: 42, right: 42 } });
    drawSectionHeader(
      doc,
      'Section 02 · Visual Analytics',
      'Productivity, Active vs Idle Time, Department & Ranking Graphs',
      'Vector charts generated directly from PostgreSQL aggregates',
    );

    let chartY = doc.y;
    chartY = drawHorizontalBarChart(
      doc,
      'Active vs Idle Minutes (Top Days in Period)',
      data.dailyBreakdown.slice(0, 6).map((d) => ({
        label: d.date,
        value: d.activeMinutes,
        secondaryValue: d.idleMinutes,
        displayValue: `${d.activeMinutes}m / ${d.idleMinutes}m`,
        color: ACCENT_PURPLE,
      })),
      cx,
      chartY,
      pw,
    );

    chartY = drawHorizontalBarChart(
      doc,
      'Department Comparison (Net Working Minutes)',
      data.departmentComparison.slice(0, 6).map((d) => ({
        label: `${d.department} (${d.employeeCount})`,
        value: d.netWorkMinutes,
        displayValue: `${formatMinutesAsHoursMinutes(d.netWorkMinutes)} (${d.avgCompletionPct}%)`,
        color: INK_BLACK,
      })),
      cx,
      chartY + 4,
      pw,
    );

    chartY = drawHorizontalBarChart(
      doc,
      'Employee Productivity Ranking Scores (/100)',
      data.rankings.overallTop.slice(0, 6).map((r) => ({
        label: `#${r.rank} ${r.fullName}`,
        value: r.score,
        displayValue: `${r.score.toFixed(1)} pts`,
        color: ACCENT_PURPLE,
      })),
      cx,
      chartY + 4,
      pw,
    );

    if (chartY < doc.page.height - 150) {
      drawHorizontalBarChart(
        doc,
        'Task & Goal Completion by Employee (Completed Goals)',
        data.employeeDetails.slice(0, 6).map((e) => ({
          label: `${e.fullName} (${e.employeeCode})`,
          value: e.completedGoals,
          secondaryValue: e.pendingGoals,
          displayValue: `${e.completedGoals}/${e.completedGoals + e.pendingGoals}`,
          color: '#10B981',
        })),
        cx,
        chartY + 4,
        pw,
      );
    }

    // =========================================================================
    // PAGE 4+ (A4 LANDSCAPE): WIDE CORPORATE TABLES
    // =========================================================================
    doc.addPage({ size: 'A4', layout: 'landscape', margins: { top: 48, bottom: 42, left: 36, right: 36 } });
    drawSectionHeader(
      doc,
      'Section 03 · Detailed Employee Reports',
      'Employee Attendance, Working Hours, Activity, Goals, Rank & Bonus Summary',
    );
    drawTable(
      doc,
      [
        { label: 'Code', width: 52 },
        { label: 'Employee / Dept', width: 130 },
        { label: 'Att%', width: 42, align: 'right' },
        { label: 'First In / Last Out', width: 145 },
        { label: 'Net Work', width: 58, align: 'right' },
        { label: 'Active / Idle', width: 78, align: 'right' },
        { label: 'Breaks', width: 52, align: 'right' },
        { label: 'Keys / Clicks', width: 72, align: 'right' },
        { label: 'Goals', width: 45, align: 'right' },
        { label: 'Rank / Score', width: 65, align: 'right' },
        { label: 'Bonus Paid', width: 70, align: 'right' },
      ],
      data.employeeDetails.map((e) => [
        e.employeeCode,
        `${e.fullName} (${e.department})`,
        `${e.attendancePct}%`,
        `${fmtTs(e.firstLoginAt, tz)} / ${fmtTs(e.lastLogoutAt, tz)}`,
        formatMinutesAsHoursMinutes(e.netWorkMinutes),
        `${formatMinutesAsHoursMinutes(e.activeMinutes)}/${formatMinutesAsHoursMinutes(e.idleMinutes)}`,
        `${formatMinutesAsHoursMinutes(e.breakMinutes)} (${e.breakCount})`,
        `${e.keyboardCount}/${e.mouseClickCount}`,
        `${e.completedGoals}/${e.completedGoals + e.pendingGoals}`,
        `${e.rankingPosition ? `#${e.rankingPosition}` : '—'} (${e.productivityScore.toFixed(1)})`,
        fmtMoney(e.bonusesPaidCents, es.bonusCurrency),
      ]),
      {
        emptyText: 'No employee records matched the selected filter scope.',
        kicker: 'Section 03 · Detailed Employee Reports',
        title: 'Employee Summary Table',
      },
    );

    // Daily / Weekly / Monthly Breakdowns (new landscape page if needed)
    doc.addPage({ size: 'A4', layout: 'landscape', margins: { top: 48, bottom: 42, left: 36, right: 36 } });
    drawSectionHeader(
      doc,
      'Section 04 · Period Breakdowns',
      'Daily, Weekly & Monthly Performance Metrics',
    );
    drawTable(
      doc,
      [
        { label: 'Date', width: 85 },
        { label: 'Active Staff', width: 85, align: 'right' },
        { label: 'Net Work', width: 105, align: 'right' },
        { label: 'Active Time', width: 105, align: 'right' },
        { label: 'Idle Time', width: 105, align: 'right' },
        { label: 'Break Time', width: 105, align: 'right' },
        { label: 'Target Completion', width: 95, align: 'right' },
        { label: 'Attendance %', width: 84, align: 'right' },
      ],
      data.dailyBreakdown.map((d) => [
        d.date,
        String(d.employeesActive),
        formatMinutesAsHoursMinutes(d.netWorkMinutes),
        formatMinutesAsHoursMinutes(d.activeMinutes),
        formatMinutesAsHoursMinutes(d.idleMinutes),
        formatMinutesAsHoursMinutes(d.breakMinutes),
        `${d.avgCompletionPct}%`,
        `${d.attendancePct}%`,
      ]),
      {
        emptyText: 'No daily breakdown records recorded for this range.',
        kicker: 'Section 04 · Period Breakdowns',
        title: 'Daily Breakdown Table',
      },
    );

    if (data.weeklyBreakdown.length > 0) {
      drawTable(
        doc,
        [
          { label: 'Week Window', width: 170 },
          { label: 'Active Staff', width: 95, align: 'right' },
          { label: 'Net Work', width: 110, align: 'right' },
          { label: 'Active Time', width: 110, align: 'right' },
          { label: 'Idle Time', width: 105, align: 'right' },
          { label: 'Break Time', width: 95, align: 'right' },
          { label: 'Avg Target %', width: 84, align: 'right' },
        ],
        data.weeklyBreakdown.map((w) => [
          w.weekLabel,
          String(w.employeesActive),
          formatMinutesAsHoursMinutes(w.netWorkMinutes),
          formatMinutesAsHoursMinutes(w.activeMinutes),
          formatMinutesAsHoursMinutes(w.idleMinutes),
          formatMinutesAsHoursMinutes(w.breakMinutes),
          `${w.avgCompletionPct}%`,
        ]),
        {
          emptyText: 'No weekly data.',
          kicker: 'Section 04 · Period Breakdowns',
          title: 'Weekly Summary Table',
        },
      );
    }

    if (data.monthlyBreakdown.length > 0) {
      drawTable(
        doc,
        [
          { label: 'Month', width: 170 },
          { label: 'Active Staff', width: 95, align: 'right' },
          { label: 'Net Work', width: 110, align: 'right' },
          { label: 'Active Time', width: 110, align: 'right' },
          { label: 'Idle Time', width: 105, align: 'right' },
          { label: 'Break Time', width: 95, align: 'right' },
          { label: 'Avg Target %', width: 84, align: 'right' },
        ],
        data.monthlyBreakdown.map((m) => [
          m.month,
          String(m.employeesActive),
          formatMinutesAsHoursMinutes(m.netWorkMinutes),
          formatMinutesAsHoursMinutes(m.activeMinutes),
          formatMinutesAsHoursMinutes(m.idleMinutes),
          formatMinutesAsHoursMinutes(m.breakMinutes),
          `${m.avgCompletionPct}%`,
        ]),
        {
          emptyText: 'No monthly data.',
          kicker: 'Section 04 · Period Breakdowns',
          title: 'Monthly Summary Table',
        },
      );
    }

    // Sessions & Breaks + Teams & Rankings
    doc.addPage({ size: 'A4', layout: 'landscape', margins: { top: 48, bottom: 42, left: 36, right: 36 } });
    drawSectionHeader(
      doc,
      'Section 05 · Sessions, Teams & Rankings',
      'Attendance Session Logs, Combined Team Performance & Leaderboards',
    );
    drawTable(
      doc,
      [
        { label: 'Date', width: 72 },
        { label: 'Employee', width: 125 },
        { label: 'Status', width: 75 },
        { label: 'Clock In', width: 118 },
        { label: 'Clock Out', width: 118 },
        { label: 'Net Work', width: 65, align: 'right' },
        { label: 'Break', width: 60, align: 'right' },
        { label: 'Break History Notes', width: 136 },
      ],
      data.sessionsAndBreaks.slice(0, 120).map((s) => [
        s.date,
        `${s.employeeName} (${s.employeeCode})`,
        s.status,
        fmtTs(s.clockInAt, tz),
        s.clockOutAt ? fmtTs(s.clockOutAt, tz) : 'Active / Open',
        formatSecondsAsClock(s.netWorkSeconds),
        formatSecondsAsClock(s.breakSeconds),
        truncateText(s.breakDetails, 34),
      ]),
      {
        emptyText: 'No work sessions or break intervals recorded in this date range.',
        kicker: 'Section 05 · Attendance Sessions',
        title: 'Work Sessions & Breaks',
      },
    );

    if (data.teamPerformance.length > 0) {
      drawTable(
        doc,
        [
          { label: 'Rank', width: 45 },
          { label: 'Team Name', width: 135 },
          { label: 'Members', width: 220 },
          { label: 'Combined Active', width: 95, align: 'right' },
          { label: 'Combined Idle', width: 90, align: 'right' },
          { label: 'Goals Done', width: 80, align: 'right' },
          { label: 'Team Score', width: 104, align: 'right' },
        ],
        data.teamPerformance.map((t) => [
          `#${t.rank}`,
          t.teamName,
          truncateText(t.memberNames, 46),
          formatMinutesAsHoursMinutes(t.combinedActiveMinutes),
          formatMinutesAsHoursMinutes(t.combinedIdleMinutes),
          String(t.completedGoals),
          `${t.productivityScore.toFixed(1)}/100`,
        ]),
        {
          emptyText: 'No teams configured.',
          kicker: 'Section 05 · Team Performance',
          title: 'Combined Team Leaderboard',
        },
      );
    }

    // Goals, Bonuses & Data Quality Section
    if (data.goalsRecords.length > 0 || data.bonusRecords.length > 0 || data.dataQualityIssues.length > 0) {
      doc.addPage({ size: 'A4', layout: 'landscape', margins: { top: 48, bottom: 42, left: 36, right: 36 } });
      drawSectionHeader(
        doc,
        'Section 06 · Goals, Bonuses & Data Quality',
        'Goal Achievement, Bonus Payouts & Telemetry Anomalies',
      );

      if (data.goalsRecords.length > 0) {
        drawTable(
          doc,
          [
            { label: 'Goal Title', width: 200 },
            { label: 'Employee', width: 155 },
            { label: 'Status', width: 95 },
            { label: 'Progress', width: 70, align: 'right' },
            { label: 'Deadline', width: 125 },
            { label: 'Completed At', width: 124 },
          ],
          data.goalsRecords.slice(0, 80).map((g) => [
            truncateText(g.title, 42),
            `${g.employeeName} (${g.employeeCode})`,
            g.status,
            `${g.progressPct}%`,
            fmtTs(g.deadlineAt, tz),
            fmtTs(g.completedAt, tz),
          ]),
          {
            emptyText: 'No goal records in period.',
            kicker: 'Section 06 · Goals',
            title: 'Goal Achievement Records',
          },
        );
      }

      if (data.bonusRecords.length > 0) {
        drawTable(
          doc,
          [
            { label: 'Transaction Code', width: 120 },
            { label: 'Employee', width: 150 },
            { label: 'Category', width: 115 },
            { label: 'Amount', width: 95, align: 'right' },
            { label: 'Status', width: 75 },
            { label: 'Reason', width: 125 },
            { label: 'Paid At', width: 89 },
          ],
          data.bonusRecords.slice(0, 80).map((b) => [
            b.transactionCode,
            `${b.employeeName} (${b.employeeCode})`,
            b.category,
            fmtMoney(b.amountCents, b.currency),
            b.paymentStatus,
            truncateText(b.reason, 28),
            fmtTs(b.paidAt ?? b.createdAt, tz),
          ]),
          {
            emptyText: 'No bonus transactions.',
            kicker: 'Section 06 · Bonus Transactions',
            title: 'Bonus Disbursement History',
          },
        );
      }

      if (data.dataQualityIssues.length > 0) {
        drawTable(
          doc,
          [
            { label: 'Detected', width: 115 },
            { label: 'Employee', width: 140 },
            { label: 'Issue Type', width: 125 },
            { label: 'Severity', width: 65 },
            { label: 'Status', width: 80 },
            { label: 'Details', width: 244 },
          ],
          data.dataQualityIssues.slice(0, 80).map((dq) => [
            fmtTs(dq.detectedAt, tz),
            `${dq.employeeName} (${dq.employeeCode})`,
            dq.issueType,
            dq.severity,
            dq.status,
            truncateText(`${dq.title}: ${dq.description}`, 54),
          ]),
          {
            emptyText: 'No data quality anomalies flagged.',
            kicker: 'Section 06 · Data Quality',
            title: 'Data Quality & Anomalies',
          },
        );
      }
    }

    // Stamp consistent header & footer (with Page X of Y) across all buffered pages
    const pageRange = doc.bufferedPageRange();
    const totalPages = pageRange.count;
    for (let i = 0; i < totalPages; i++) {
      doc.switchToPage(i);
      const pwCur = doc.page.width;
      const phCur = doc.page.height;
      const marginL = doc.page.margins.left;
      const marginR = doc.page.margins.right;

      if (i > 0) {
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor(SLATE_MUTED).text(
          `${data.organizationName}  |  ${data.categoryLabel}  |  ${data.range.from} to ${data.range.to}`,
          marginL,
          18,
          { width: pwCur - marginL - marginR, lineBreak: false },
        );
        doc
          .font('Helvetica')
          .fontSize(7.5)
          .fillColor(ACCENT_PURPLE)
          .text(data.reportId, marginL, 18, {
            width: pwCur - marginL - marginR,
            align: 'right',
            lineBreak: false,
          });
      }

      doc
        .moveTo(marginL, phCur - 30)
        .lineTo(pwCur - marginR, phCur - 30)
        .lineWidth(0.5)
        .strokeColor(BORDER_LIGHT)
        .stroke();

      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor(SLATE_MUTED)
        .text(
          `Tekzow Enterprise Report  ·  Generated by ${data.generatedByAdmin.name}  ·  ${fmtTs(data.generatedAt, tz)}`,
          marginL,
          phCur - 23,
          { width: pwCur - marginL - marginR - 80, lineBreak: false },
        );

      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor(INK_BLACK)
        .text(`Page ${i + 1} of ${totalPages}`, marginL, phCur - 23, {
          width: pwCur - marginL - marginR,
          align: 'right',
          lineBreak: false,
        });
    }

    doc.end();
  });
}

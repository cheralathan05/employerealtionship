export type GoalEmailEventType =
  | 'GOAL_ASSIGNED'
  | 'GOAL_SUBMITTED'
  | 'GOAL_APPROVED'
  | 'GOAL_REJECTED';

export interface GoalEmailTemplateInput {
  eventType: GoalEmailEventType;
  organizationName: string;
  employeeName: string;
  goalTitle: string;
  goalDescription: string;
  successCriteria: string;
  deadlineFormatted: string;
  activeDurationMinutes: number;
  approvalStatusLabel: string;
  submissionDateFormatted?: string | null;
  evidenceNote?: string | null;
  managerComment?: string | null;
  portalUrl: string;
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDurationMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins === 0
    ? `${hrs} hour${hrs === 1 ? '' : 's'}`
    : `${hrs}h ${mins}m`;
}

export function renderGoalEmail(input: GoalEmailTemplateInput): {
  subject: string;
  html: string;
  text: string;
} {
  const metaMap: Record<
    GoalEmailEventType,
    {
      badge: string;
      heading: string;
      intro: string;
      ctaLabel: string;
      statusColor: string;
      subjectPrefix: string;
    }
  > = {
    GOAL_ASSIGNED: {
      badge: 'Goal Assigned & Active',
      heading: 'New Goal Assigned to You',
      intro: `Hello ${input.employeeName}, your manager has assigned and activated a new goal for you in ${input.organizationName}.`,
      ctaLabel: 'Open My Goals in Employee Portal',
      statusColor: '#7546FF',
      subjectPrefix: 'New Goal Assigned',
    },
    GOAL_SUBMITTED: {
      badge: 'Completion Submitted',
      heading: 'Employee Submitted Completed Goal',
      intro: `${input.employeeName} has marked a goal as completed and submitted completion evidence for your review.`,
      ctaLabel: 'Review Submission in Admin Portal',
      statusColor: '#7546FF',
      subjectPrefix: 'Goal Submitted for Approval',
    },
    GOAL_APPROVED: {
      badge: 'Achievement Unlocked',
      heading: 'Congratulations! Goal Approved & Completed',
      intro: `Congratulations, ${input.employeeName}! Your submitted goal has been approved and marked COMPLETED.`,
      ctaLabel: 'View Achievement in Employee Portal',
      statusColor: '#15803d',
      subjectPrefix: 'Goal Approved & Completed',
    },
    GOAL_REJECTED: {
      badge: 'Action Required',
      heading: 'Goal Submission Needs Revision',
      intro: `Hello ${input.employeeName}, your manager reviewed your goal submission and requested updates before approval.`,
      ctaLabel: 'Update & Resubmit in Employee Portal',
      statusColor: '#be123c',
      subjectPrefix: 'Goal Submission Revision Requested',
    },
  };

  const cfg = metaMap[input.eventType];
  const durationLabel = formatDurationMinutes(input.activeDurationMinutes);
  const subject = `${input.organizationName}: ${cfg.subjectPrefix} — ${input.goalTitle}`;

  const safeOrg = escapeHtml(input.organizationName);
  const safeName = escapeHtml(input.employeeName);
  const safeTitle = escapeHtml(input.goalTitle);
  const safeDesc = escapeHtml(input.goalDescription);
  const safeCrit = escapeHtml(input.successCriteria);
  const safeDeadline = escapeHtml(input.deadlineFormatted);
  const safeDuration = escapeHtml(durationLabel);
  const safeStatus = escapeHtml(input.approvalStatusLabel);
  const safeSubmitted = input.submissionDateFormatted
    ? escapeHtml(input.submissionDateFormatted)
    : null;
  const safeEvidence = input.evidenceNote ? escapeHtml(input.evidenceNote) : null;
  const safeComment = input.managerComment ? escapeHtml(input.managerComment) : null;
  const safeUrl = escapeHtml(input.portalUrl);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0a0a0a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f4f5;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border:2px solid #0a0a0a;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background-color:#0a0a0a;padding:24px 32px;border-bottom:3px solid #7546FF;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="display:inline-block;padding:4px 10px;border:1px solid #7546FF;border-radius:4px;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#c4b5fd;">
                      ${safeOrg} Goals
                    </span>
                    <h1 style="margin:12px 0 0 0;font-size:21px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">
                      ${escapeHtml(cfg.heading)}
                    </h1>
                  </td>
                  <td align="right" valign="top">
                    <span style="display:inline-block;background-color:#7546FF;color:#ffffff;font-size:11px;font-weight:700;padding:5px 10px;border-radius:4px;text-transform:uppercase;">
                      ${escapeHtml(cfg.badge)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#27272a;">
                ${escapeHtml(cfg.intro)}
              </p>

              <!-- Goal Highlight Box -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0a0a0a;border:2px solid #7546FF;border-radius:10px;margin-bottom:22px;">
                <tr>
                  <td style="padding:20px 24px;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#c4b5fd;">
                      Goal Title
                    </div>
                    <div style="margin-top:6px;font-size:20px;font-weight:800;color:#ffffff;">
                      ${safeTitle}
                    </div>
                    <div style="margin-top:8px;font-size:13px;line-height:1.5;color:#e4e4e7;">
                      ${safeDesc}
                    </div>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;margin-bottom:24px;">
                <tr>
                  <td style="padding:11px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;width:36%;">
                    Employee
                  </td>
                  <td style="padding:11px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;font-weight:600;color:#0a0a0a;">
                    ${safeName}
                  </td>
                </tr>
                <tr>
                  <td style="padding:11px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Success Criteria
                  </td>
                  <td style="padding:11px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;color:#18181b;">
                    ${safeCrit}
                  </td>
                </tr>
                <tr>
                  <td style="padding:11px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Active Duration
                  </td>
                  <td style="padding:11px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;font-weight:600;color:#0a0a0a;">
                    ${safeDuration}
                  </td>
                </tr>
                <tr>
                  <td style="padding:11px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Deadline
                  </td>
                  <td style="padding:11px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;font-weight:600;color:#0a0a0a;">
                    ${safeDeadline}
                  </td>
                </tr>
                ${
                  safeSubmitted
                    ? `<tr>
                  <td style="padding:11px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Submission Date
                  </td>
                  <td style="padding:11px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;font-weight:600;color:#0a0a0a;">
                    ${safeSubmitted}
                  </td>
                </tr>`
                    : ''
                }
                ${
                  safeEvidence
                    ? `<tr>
                  <td style="padding:11px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Completion Evidence
                  </td>
                  <td style="padding:11px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;color:#18181b;">
                    ${safeEvidence}
                  </td>
                </tr>`
                    : ''
                }
                ${
                  safeComment
                    ? `<tr>
                  <td style="padding:11px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Manager Note / Reason
                  </td>
                  <td style="padding:11px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;font-weight:600;color:#0a0a0a;">
                    ${safeComment}
                  </td>
                </tr>`
                    : ''
                }
                <tr>
                  <td style="padding:11px 16px;background-color:#fafafa;font-size:12px;color:#71717a;">
                    Approval Status
                  </td>
                  <td style="padding:11px 16px;background-color:#ffffff;font-size:13px;font-weight:700;color:${cfg.statusColor};">
                    ${safeStatus}
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center">
                    <a href="${safeUrl}" style="display:inline-block;background-color:#0a0a0a;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:13px 26px;border-radius:8px;border:2px solid #7546FF;">
                      ${escapeHtml(cfg.ctaLabel)}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="background-color:#fafafa;padding:16px 32px;border-top:1px solid #e4e4e7;font-size:11px;color:#71717a;text-align:center;">
              Sent automatically by ${safeOrg} Employee Goal Management System
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    cfg.heading,
    '',
    cfg.intro,
    '',
    `Employee: ${input.employeeName}`,
    `Goal: ${input.goalTitle}`,
    `Description: ${input.goalDescription}`,
    `Success Criteria: ${input.successCriteria}`,
    `Active Duration: ${durationLabel}`,
    `Deadline: ${input.deadlineFormatted}`,
    input.submissionDateFormatted ? `Submission Date: ${input.submissionDateFormatted}` : null,
    input.evidenceNote ? `Evidence: ${input.evidenceNote}` : null,
    input.managerComment ? `Manager Note / Reason: ${input.managerComment}` : null,
    `Approval Status: ${input.approvalStatusLabel}`,
    '',
    `Portal Link: ${input.portalUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, html, text };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderEmailShell(params: {
  preheader: string;
  eyebrow: string;
  title: string;
  bodyHtml: string;
  footerNote: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin:0;padding:0;background:#F7F5EE;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif;color:#111111;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(params.preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;background:#F7F5EE;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#FFFFFF;border:2px solid #0A0A0A;border-radius:12px;overflow:hidden;box-shadow:6px 6px 0 #0A0A0A;">
          <tr>
            <td style="padding:18px 24px;background:#0A0A0A;color:#FFFFFF;border-bottom:2px solid #0A0A0A;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="display:inline-block;padding:4px 8px;background:#7546FF;color:#FFFFFF;font-weight:700;font-size:12px;border-radius:4px;letter-spacing:0.08em;">TZ</span>
                    <span style="margin-left:10px;font-weight:700;font-size:15px;letter-spacing:0.06em;">TEKZOW</span>
                  </td>
                  <td align="right" style="font-size:11px;color:#A1A1AA;letter-spacing:0.08em;text-transform:uppercase;">
                    ${escapeHtml(params.eyebrow)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 22px 28px;">
              <h1 style="margin:0 0 14px 0;font-size:22px;line-height:1.25;color:#0A0A0A;">${escapeHtml(params.title)}</h1>
              ${params.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background:#F4F1E8;border-top:2px solid #0A0A0A;font-size:12px;line-height:1.5;color:#52525B;">
              ${params.footerNote}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildEmployeeInvitationEmail(params: {
  employeeName: string;
  invitedEmail: string;
  employeeCode: string;
  department: string;
  designation: string;
  organizationName: string;
  activateUrl: string;
  ttlHours: number;
  expiresAt: Date;
}) {
  const subject = `You're Invited to Join Tekzow — Activate Your Employee Account`;
  const expiresUtc = params.expiresAt.toUTCString();

  const text = [
    `Hello ${params.employeeName},`,
    ``,
    `You've been invited to join Tekzow by ${params.organizationName}.`,
    `Your employee account has been created by your organization. To get started, activate your account and create your personal password.`,
    ``,
    `Your account details:`,
    `Employee Name: ${params.employeeName}`,
    `Registered Email: ${params.invitedEmail}`,
    `Employee ID: ${params.employeeCode}`,
    `Department & Role: ${params.designation} (${params.department})`,
    `Organization: ${params.organizationName}`,
    ``,
    `Your registered email is fixed by your organization and cannot be changed during account activation.`,
    ``,
    `ACTIVATE MY ACCOUNT:`,
    params.activateUrl,
    ``,
    `This invitation link expires in ${params.ttlHours} hours (${expiresUtc}) and can only be used once.`,
    `This invitation is personal to you. Do not share your activation link with anyone.`,
    `If you were not expecting this invitation, please contact your organization administrator.`,
    ``,
    `Welcome to Tekzow.`,
    `Best regards,`,
    `Tekzow Team`,
  ].join('\n');

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">Hello <strong>${escapeHtml(params.employeeName)}</strong>,</p>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">You've been invited to join Tekzow by <strong>${escapeHtml(params.organizationName)}</strong>.</p>
    <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#3F3F46;">Your employee account has been created by your organization. To get started, activate your account and create your personal password.</p>
    <div style="margin:0 0 18px 0;padding:16px;background:#F9F7F1;border:2px solid #0A0A0A;border-radius:8px;">
      <div style="margin-bottom:8px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#52525B;">Your Account Details</div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:13px;line-height:1.6;">
        <tr><td style="padding:3px 0;color:#52525B;width:150px;">Employee Name:</td><td style="padding:3px 0;font-weight:600;color:#0A0A0A;">${escapeHtml(params.employeeName)}</td></tr>
        <tr><td style="padding:3px 0;color:#52525B;">Registered Email:</td><td style="padding:3px 0;font-weight:600;color:#0A0A0A;">${escapeHtml(params.invitedEmail)}</td></tr>
        <tr><td style="padding:3px 0;color:#52525B;">Employee ID:</td><td style="padding:3px 0;font-family:monospace;font-weight:700;color:#7546FF;">${escapeHtml(params.employeeCode)}</td></tr>
        <tr><td style="padding:3px 0;color:#52525B;">Role &amp; Dept:</td><td style="padding:3px 0;color:#0A0A0A;">${escapeHtml(params.designation)} · ${escapeHtml(params.department)}</td></tr>
        <tr><td style="padding:3px 0;color:#52525B;">Organization:</td><td style="padding:3px 0;font-weight:600;color:#0A0A0A;">${escapeHtml(params.organizationName)}</td></tr>
      </table>
    </div>
    <p style="margin:0 0 20px 0;padding:10px 12px;background:#FEF08A;border:1.5px solid #0A0A0A;border-radius:6px;font-size:12px;color:#0A0A0A;">
      Your registered email is fixed by your organization and cannot be changed during account activation.
    </p>
    <p style="margin:0 0 22px 0;text-align:center;">
      <a href="${escapeHtml(params.activateUrl)}" style="display:inline-block;padding:14px 26px;background:#8BAC0F;color:#0A0A0A;border:2px solid #0A0A0A;border-radius:8px;font-weight:700;font-size:13px;letter-spacing:0.06em;text-decoration:none;text-transform:uppercase;box-shadow:3px 3px 0 #0A0A0A;">ACTIVATE MY ACCOUNT</a>
    </p>
    <p style="margin:0 0 8px 0;font-size:12px;color:#52525B;word-break:break-all;">Or open this link: <a href="${escapeHtml(params.activateUrl)}" style="color:#7546FF;">${escapeHtml(params.activateUrl)}</a></p>
    <p style="margin:14px 0 0 0;font-size:13px;line-height:1.5;">Welcome to Tekzow.<br/>Best regards,<br/><strong>Tekzow Team</strong></p>
  `;

  const html = renderEmailShell({
    preheader: `Activate your Tekzow employee account for ${params.organizationName}.`,
    eyebrow: 'Employee Invitation',
    title: 'Activate Your Employee Account',
    bodyHtml,
    footerNote: `This invitation is personal to you and expires in <strong>${params.ttlHours} hours</strong> (${escapeHtml(expiresUtc)}). Do not share your activation link with anyone. If you were not expecting this invitation, please contact your organization administrator.`,
  });

  return { subject, html, text };
}

export function buildPasswordResetEmail(params: {
  userName: string;
  organizationName: string;
  resetUrl: string;
  portalLabel: string;
  expiresMinutes: number;
}) {
  const subject = `Reset Your Tekzow Account Password`;
  const text = [
    `Hello ${params.userName},`,
    ``,
    `We received a request to reset the password for your Tekzow account (${params.portalLabel} · ${params.organizationName}).`,
    `Click the link below to securely create a new password:`,
    params.resetUrl,
    ``,
    `This link is valid for ${params.expiresMinutes} minutes and can only be used once.`,
    `If you did not request this change, you can safely ignore this email.`,
    ``,
    `Tekzow Security Team`,
  ].join('\n');

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">Hello <strong>${escapeHtml(params.userName)}</strong>,</p>
    <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#3F3F46;">We received a request to reset the password for your Tekzow account (${escapeHtml(params.portalLabel)} · ${escapeHtml(params.organizationName)}).</p>
    <p style="margin:0 0 22px 0;text-align:center;">
      <a href="${escapeHtml(params.resetUrl)}" style="display:inline-block;padding:14px 26px;background:#7546FF;color:#FFFFFF;border:2px solid #0A0A0A;border-radius:8px;font-weight:700;font-size:13px;letter-spacing:0.06em;text-decoration:none;text-transform:uppercase;box-shadow:3px 3px 0 #0A0A0A;">RESET MY PASSWORD</a>
    </p>
    <p style="margin:0 0 10px 0;font-size:12px;color:#52525B;word-break:break-all;">Direct link: <a href="${escapeHtml(params.resetUrl)}" style="color:#7546FF;">${escapeHtml(params.resetUrl)}</a></p>
    <p style="margin:12px 0 0 0;font-size:13px;">Tekzow Security Team</p>
  `;

  const html = renderEmailShell({
    preheader: `Reset your Tekzow password within ${params.expiresMinutes} minutes.`,
    eyebrow: `${params.portalLabel} Security`,
    title: 'Reset Your Tekzow Account Password',
    bodyHtml,
    footerNote: `This link is valid for <strong>${params.expiresMinutes} minutes</strong> and can only be used once. If you did not request this change, you can safely ignore this email.`,
  });

  return { subject, html, text };
}

export function buildPasswordChangedEmail(params: {
  userName: string;
  organizationName: string;
  changedAt: Date;
}) {
  const subject = `Your Tekzow Account Password Was Changed`;
  const when = params.changedAt.toUTCString();
  const text = [
    `Hello ${params.userName},`,
    ``,
    `Your password for ${params.organizationName} on Tekzow was updated on ${when}.`,
    `For your security, all active browser and desktop sessions have been signed out.`,
    `If you did not perform this change, contact your organization administrator immediately.`,
    ``,
    `Tekzow Security Team`,
  ].join('\n');

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">Hello <strong>${escapeHtml(params.userName)}</strong>,</p>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#3F3F46;">Your password for <strong>${escapeHtml(params.organizationName)}</strong> on Tekzow was changed on <strong>${escapeHtml(when)}</strong>.</p>
    <p style="margin:0 0 14px 0;font-size:13px;line-height:1.6;color:#3F3F46;">For your security, all existing active sessions have been revoked. Please sign in again with your new password.</p>
    <p style="margin:12px 0 0 0;font-size:13px;">Tekzow Security Team</p>
  `;

  const html = renderEmailShell({
    preheader: `Security notice: Your Tekzow password was changed.`,
    eyebrow: 'Security Notification',
    title: 'Password Updated Successfully',
    bodyHtml,
    footerNote: `If you did not perform this password update, contact your organization administrator immediately.`,
  });

  return { subject, html, text };
}

export function buildOwnerProvisioningEmail(params: {
  organizationName: string;
  setupUrl: string;
  expiresAt: Date;
}) {
  const subject = `Tekzow — Authorized Owner Account Setup`;
  const expiresUtc = params.expiresAt.toUTCString();
  const text = [
    `Hello,`,
    ``,
    `You have been authorized to create an Owner/Administrator account for ${params.organizationName} on Tekzow.`,
    `Complete your setup using this one-time link before ${expiresUtc}:`,
    params.setupUrl,
    ``,
    `Do not share this provisioning link with anyone.`,
    `Tekzow Security Team`,
  ].join('\n');

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">You have been authorized to provision an Owner/Administrator account for <strong>${escapeHtml(params.organizationName)}</strong> on Tekzow.</p>
    <p style="margin:0 0 22px 0;text-align:center;">
      <a href="${escapeHtml(params.setupUrl)}" style="display:inline-block;padding:14px 26px;background:#7546FF;color:#FFFFFF;border:2px solid #0A0A0A;border-radius:8px;font-weight:700;font-size:13px;letter-spacing:0.06em;text-decoration:none;text-transform:uppercase;box-shadow:3px 3px 0 #0A0A0A;">COMPLETE OWNER SETUP</a>
    </p>
    <p style="margin:0 0 10px 0;font-size:12px;color:#52525B;word-break:break-all;">Setup link: <a href="${escapeHtml(params.setupUrl)}" style="color:#7546FF;">${escapeHtml(params.setupUrl)}</a></p>
  `;

  const html = renderEmailShell({
    preheader: `Authorized Tekzow Owner setup link for ${params.organizationName}.`,
    eyebrow: 'Owner Provisioning',
    title: 'Authorized Owner Setup',
    bodyHtml,
    footerNote: `This single-use provisioning token expires on <strong>${escapeHtml(expiresUtc)}</strong>. Never share administrator setup credentials.`,
  });

  return { subject, html, text };
}

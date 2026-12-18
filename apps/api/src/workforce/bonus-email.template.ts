export interface BonusEmailTemplateInput {
  organizationName: string;
  employeeName: string;
  amountFormatted: string;
  categoryLabel: string;
  reason?: string | null;
  paymentDateFormatted: string;
  transactionCode: string;
  providerTransactionId?: string | null;
  paymentStatusLabel: string;
  portalUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderBonusPaidEmail(input: BonusEmailTemplateInput): {
  subject: string;
  html: string;
  text: string;
} {
  const safeOrg = escapeHtml(input.organizationName);
  const safeName = escapeHtml(input.employeeName);
  const safeAmount = escapeHtml(input.amountFormatted);
  const safeCategory = escapeHtml(input.categoryLabel);
  const safeReason = escapeHtml(
    input.reason?.trim() || 'Recognized for valued contribution and execution.',
  );
  const safeDate = escapeHtml(input.paymentDateFormatted);
  const safeTxn = escapeHtml(input.transactionCode);
  const safeProviderTxn = input.providerTransactionId
    ? escapeHtml(input.providerTransactionId)
    : null;
  const safeStatus = escapeHtml(input.paymentStatusLabel);
  const safeUrl = escapeHtml(input.portalUrl);

  const subject = `${input.organizationName}: Bonus Confirmed — ${input.amountFormatted} (${input.categoryLabel})`;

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
          <!-- Header -->
          <tr>
            <td style="background-color:#0a0a0a;padding:24px 32px;border-bottom:3px solid #D4AF37;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="display:inline-block;padding:4px 10px;border:1px solid #D4AF37;border-radius:4px;font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#D4AF37;">
                      ${safeOrg} Rewards
                    </span>
                    <h1 style="margin:12px 0 0 0;font-size:22px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">
                      Bonus Payment Confirmed
                    </h1>
                  </td>
                  <td align="right" valign="top">
                    <span style="display:inline-block;background-color:#D4AF37;color:#0a0a0a;font-size:11px;font-weight:800;letter-spacing:0.8px;padding:5px 10px;border-radius:4px;text-transform:uppercase;">
                      ${safeStatus}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Greeting + Highlighted Gold Bonus Card -->
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#18181b;">
                Congratulations, <strong>${safeName}</strong>!
              </p>
              <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#3f3f46;">
                Your bonus payout has been verified and confirmed. Thank you for your commitment and impact across ${safeOrg}.
              </p>

              <!-- Highlighted Bonus Amount Box -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0a0a0a;border:2px solid #D4AF37;border-radius:10px;margin-bottom:24px;">
                <tr>
                  <td align="center" style="padding:28px 20px;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;color:#D4AF37;margin-bottom:8px;">
                      ${safeCategory}
                    </div>
                    <div style="font-size:36px;font-weight:800;color:#ffffff;letter-spacing:-0.8px;line-height:1.1;">
                      ${safeAmount}
                    </div>
                    <div style="margin-top:10px;font-size:12px;color:#e4e4e7;">
                      Payment confirmed on ${safeDate}
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Transaction Breakdown -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;margin-bottom:28px;">
                <tr>
                  <td style="padding:12px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;width:40%;">
                    Category
                  </td>
                  <td style="padding:12px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;font-weight:600;color:#0a0a0a;">
                    ${safeCategory}
                  </td>
                </tr>
                <tr>
                  <td style="padding:12px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Reason
                  </td>
                  <td style="padding:12px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;color:#18181b;">
                    ${safeReason}
                  </td>
                </tr>
                <tr>
                  <td style="padding:12px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Payment Date
                  </td>
                  <td style="padding:12px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-size:13px;font-weight:600;color:#0a0a0a;">
                    ${safeDate}
                  </td>
                </tr>
                <tr>
                  <td style="padding:12px 16px;background-color:#fafafa;border-bottom:1px solid #e4e4e7;font-size:12px;color:#71717a;">
                    Transaction ID
                  </td>
                  <td style="padding:12px 16px;background-color:#ffffff;border-bottom:1px solid #e4e4e7;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-weight:700;color:#0a0a0a;">
                    ${safeTxn}${safeProviderTxn ? `<br /><span style="font-weight:400;color:#71717a;">Ref: ${safeProviderTxn}</span>` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding:12px 16px;background-color:#fafafa;font-size:12px;color:#71717a;">
                    Payment Status
                  </td>
                  <td style="padding:12px 16px;background-color:#ffffff;font-size:13px;font-weight:700;color:#15803d;">
                    ${safeStatus}
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center">
                    <a href="${safeUrl}" style="display:inline-block;background-color:#0a0a0a;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:13px 28px;border-radius:8px;border:2px solid #D4AF37;">
                      View My Bonuses in Employee Portal
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#fafafa;padding:18px 32px;border-top:1px solid #e4e4e7;font-size:11px;color:#71717a;text-align:center;">
              Sent automatically by ${safeOrg} Workforce Compensation System · Transaction ${safeTxn}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `Congratulations, ${input.employeeName}!`,
    ``,
    `Your ${input.categoryLabel} payment of ${input.amountFormatted} has been confirmed.`,
    `Reason: ${input.reason?.trim() || 'Recognized for valued contribution and execution.'}`,
    `Payment Date: ${input.paymentDateFormatted}`,
    `Transaction ID: ${input.transactionCode}`,
    input.providerTransactionId ? `Provider Reference: ${input.providerTransactionId}` : null,
    `Payment Status: ${input.paymentStatusLabel}`,
    ``,
    `View details in your Employee Portal: ${input.portalUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, html, text };
}

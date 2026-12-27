import nodemailer from 'nodemailer';
import { getSmtpSettings } from '../config.js';
import { redactSecrets } from '../security/crypto.js';

export interface MailDeliveryResult {
  delivered: boolean;
  skipped: boolean;
  messageId?: string;
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function redactEmailForLog(email: string): string {
  const at = email.indexOf('@');
  if (at <= 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

function logMailEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  details: Record<string, unknown>,
): void {
  const payload = JSON.stringify({
    level,
    event,
    ...details,
    timestamp: new Date().toISOString(),
  });
  if (level === 'error') {
    console.error(payload);
  } else if (level === 'warn') {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}

async function sendMail(params: {
  emailType: 'verification' | 'password_reset';
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<MailDeliveryResult> {
  const smtp = getSmtpSettings();
  if (!smtp.configured) {
    logMailEvent('warn', 'email.skipped_unconfigured', {
      emailType: params.emailType,
      recipient: redactEmailForLog(params.to),
      reason: 'SMTP_HOST or SMTP_FROM is not configured.',
    });
    return {
      delivered: false,
      skipped: true,
      error: 'SMTP delivery is not configured on this server.',
    };
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    pool: false,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    tls: {
      rejectUnauthorized: smtp.tlsRejectUnauthorized,
    },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 12_000,
  });

  try {
    const info = await transporter.sendMail({
      from: smtp.from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    if (
      Array.isArray(info.rejected) &&
      info.rejected.length > 0 &&
      (!Array.isArray(info.accepted) || info.accepted.length === 0)
    ) {
      throw new Error(`Upstream SMTP rejected recipient (${info.response || 'rejected'}).`);
    }
    logMailEvent('info', 'email.delivered', {
      emailType: params.emailType,
      recipient: redactEmailForLog(params.to),
      smtpHost: smtp.host,
      smtpPort: smtp.port,
      messageId: info.messageId || null,
      acceptedCount: Array.isArray(info.accepted) ? info.accepted.length : 1,
    });
    return {
      delivered: true,
      skipped: false,
      messageId: info.messageId || undefined,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'SMTP transport failure';
    const errCode = (err as { code?: string; responseCode?: number })?.code ||
      (err as { responseCode?: number })?.responseCode ||
      'SMTP_ERROR';
    logMailEvent('error', 'email.delivery_failed', {
      emailType: params.emailType,
      recipient: redactEmailForLog(params.to),
      smtpHost: smtp.host,
      smtpPort: smtp.port,
      errorCode: errCode,
      error: redactSecrets(rawMsg).slice(0, 240),
    });
    return {
      delivered: false,
      skipped: false,
      error: 'Email delivery failed due to an upstream SMTP error.',
    };
  } finally {
    transporter.close();
  }
}

export async function verifySmtpConnection(): Promise<{ ok: boolean; error?: string }> {
  const smtp = getSmtpSettings();
  if (!smtp.configured) {
    return { ok: false, error: 'SMTP is not configured.' };
  }
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    pool: false,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    tls: {
      rejectUnauthorized: smtp.tlsRejectUnauthorized,
    },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 12_000,
  });
  try {
    await transporter.verify();
    return { ok: true };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'SMTP verification failed';
    logMailEvent('error', 'email.smtp_verify_failed', {
      smtpHost: smtp.host,
      smtpPort: smtp.port,
      error: redactSecrets(rawMsg).slice(0, 240),
    });
    return { ok: false, error: 'SMTP server unavailable.' };
  } finally {
    transporter.close();
  }
}

export async function sendVerificationEmail(params: {
  to: string;
  fullName: string;
  token: string;
  appBaseUrl: string;
  expiresHours?: number;
}): Promise<MailDeliveryResult> {
  const expiresHours = params.expiresHours ?? 24;
  const verifyUrl = `${params.appBaseUrl.replace(/\/+$/, '')}/verify-email?token=${encodeURIComponent(params.token)}`;
  const safeName = escapeHtml(params.fullName || 'Engineer');

  const text = [
    `Hello ${params.fullName || 'Engineer'},`,
    '',
    'Confirm your email address for SYSTEMOPTIMA by opening the single-use verification link below:',
    verifyUrl,
    '',
    `This link expires in ${expiresHours} hours and can only be used once.`,
    'If you did not create a SYSTEMOPTIMA account, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; line-height: 1.6; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 12px; font-size: 20px;">Verify your SYSTEMOPTIMA email</h2>
      <p style="margin: 0 0 16px;">Hello ${safeName},</p>
      <p style="margin: 0 0 20px;">Confirm your email address to activate full workspace collaboration and security recovery controls.</p>
      <p style="margin: 0 0 24px;">
        <a href="${escapeHtml(verifyUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; padding: 11px 20px; border-radius: 6px;">Verify Email Address</a>
      </p>
      <p style="margin: 0 0 12px; font-size: 13px; color: #475569;">If the button does not work, copy and paste this URL into your browser:</p>
      <p style="margin: 0 0 20px; font-size: 12px; color: #334155; word-break: break-all;">${escapeHtml(verifyUrl)}</p>
      <p style="margin: 0; font-size: 12px; color: #64748b;">This single-use link expires in ${expiresHours} hours. If you did not register for SYSTEMOPTIMA, ignore this message.</p>
    </div>
  `.trim();

  return sendMail({
    emailType: 'verification',
    to: params.to,
    subject: 'Verify your SYSTEMOPTIMA email address',
    text,
    html,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  fullName: string;
  token: string;
  appBaseUrl: string;
  expiresMinutes?: number;
}): Promise<MailDeliveryResult> {
  const expiresMinutes = params.expiresMinutes ?? 30;
  const resetUrl = `${params.appBaseUrl.replace(/\/+$/, '')}/reset-password?token=${encodeURIComponent(params.token)}`;
  const safeName = escapeHtml(params.fullName || 'Engineer');

  const text = [
    `Hello ${params.fullName || 'Engineer'},`,
    '',
    'A password reset was requested for your SYSTEMOPTIMA account.',
    'Open the single-use link below to choose a new password:',
    resetUrl,
    '',
    `This link expires in ${expiresMinutes} minutes and revokes all active sessions once completed.`,
    'If you did not request a password reset, no action is needed and your current password remains unchanged.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; line-height: 1.6; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 12px; font-size: 20px;">Reset your SYSTEMOPTIMA password</h2>
      <p style="margin: 0 0 16px;">Hello ${safeName},</p>
      <p style="margin: 0 0 20px;">We received a request to reset your password. Use the link below to set a new password and revoke active sessions:</p>
      <p style="margin: 0 0 24px;">
        <a href="${escapeHtml(resetUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; padding: 11px 20px; border-radius: 6px;">Reset Password</a>
      </p>
      <p style="margin: 0 0 12px; font-size: 13px; color: #475569;">If the button does not work, copy and paste this URL into your browser:</p>
      <p style="margin: 0 0 20px; font-size: 12px; color: #334155; word-break: break-all;">${escapeHtml(resetUrl)}</p>
      <p style="margin: 0; font-size: 12px; color: #64748b;">This single-use link expires in ${expiresMinutes} minutes. If you did not request this reset, you can safely ignore this email.</p>
    </div>
  `.trim();

  return sendMail({
    emailType: 'password_reset',
    to: params.to,
    subject: 'Reset your SYSTEMOPTIMA password',
    text,
    html,
  });
}

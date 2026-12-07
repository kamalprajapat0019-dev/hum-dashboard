import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

export interface DispatchChannelResult {
  sent: boolean;
  recipient: string;
  status: 'sent' | 'failed' | 'not_configured';
  messageId?: string;
  error?: string;
  provider?: string;
}

export interface DispatchResult {
  email: DispatchChannelResult;
  whatsapp: DispatchChannelResult;
}

export interface SignUpLinkPayload {
  centreName: string;
  email: string;
  whatsappNumber: string;
  token: string;
  registrationUrl: string;
  expiresAt: Date;
}

export interface DispatchOtpPayload {
  to: string;
  centreName: string;
  otpCode: string;
  channel: 'WHATSAPP' | 'EMAIL';
  expiresInMinutes?: number;
}

/**
 * Format mobile number to valid Indian E.164 without leading '+' (e.g., 91XXXXXXXXXX)
 */
export function formatWhatsAppNumber(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits;
  }
  return digits;
}

export class NotificationService {
  /**
   * Resolve absolute frontend registration URL
   */
  static getFullRegistrationUrl(registrationUrl: string): string {
    if (registrationUrl.startsWith('http://') || registrationUrl.startsWith('https://')) {
      return registrationUrl;
    }
    const baseUrl = (env.FRONTEND_URL || env.CORS_ORIGIN || 'http://localhost:5173').replace(/\/+$/, '');
    const path = registrationUrl.startsWith('/') ? registrationUrl : `/${registrationUrl}`;
    return `${baseUrl}${path}`;
  }

  /**
   * Dispatch 72-hour sign-up link to both Email and WhatsApp
   */
  static async dispatchSignUpLink(payload: SignUpLinkPayload): Promise<DispatchResult> {
    const cleanEmail = payload.email.trim().toLowerCase();
    const formattedPhone = formatWhatsAppNumber(payload.whatsappNumber);
    const fullUrl = this.getFullRegistrationUrl(payload.registrationUrl);
    const centreLabel = payload.centreName.trim() || 'Centre Superintendent / Partner';
    const expiryStr = payload.expiresAt.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const [emailRes, whatsappRes] = await Promise.all([
      this.sendEmail({
        to: cleanEmail,
        centreName: payload.centreName?.trim() || 'Centre',
        fullUrl,
        expiresAtStr: expiryStr,
      }),
      this.sendWhatsApp({
        to: formattedPhone,
        centreName: centreLabel,
        fullUrl,
        expiresAtStr: expiryStr,
      }),
    ]);

    return {
      email: emailRes,
      whatsapp: whatsappRes,
    };
  }

  /**
   * Dispatch 6-digit verification OTP to WhatsApp or Email
   */
  static async dispatchOtp(params: DispatchOtpPayload): Promise<DispatchChannelResult> {
    const { to, centreName, otpCode, channel, expiresInMinutes = 15 } = params;

    if (channel === 'WHATSAPP') {
      const formattedPhone = formatWhatsAppNumber(to);
      const expiryText = `Valid for ${expiresInMinutes} minutes`;
      const messageText = `*OECM Portal Verification OTP*\n\nDear *${centreName}*,\nYour 6-digit WhatsApp verification OTP to activate your account is: *${otpCode}*.\n\n⚠️ ${expiryText}. Single-use only. Do not share this code with anyone.`;

      // 1. Meta WhatsApp Cloud API
      if (env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) {
        try {
          const apiVersion = env.WHATSAPP_API_VERSION || 'v25.0';
          const metaUrl = `https://graph.facebook.com/${apiVersion}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

          let payload: any;
          if (env.WHATSAPP_TEMPLATE_NAME) {
            payload = {
              messaging_product: 'whatsapp',
              to: formattedPhone,
              type: 'template',
              template: {
                name: env.WHATSAPP_TEMPLATE_NAME,
                language: { code: env.WHATSAPP_TEMPLATE_LANG || 'en_US' },
                components: [
                  {
                    type: 'body',
                    parameters: [
                      { type: 'text', text: centreName.slice(0, 100) },
                      { type: 'text', text: `Your WhatsApp OTP is: ${otpCode}` },
                      { type: 'text', text: expiryText },
                    ],
                  },
                ],
              },
            };
          } else {
            payload = {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: formattedPhone,
              type: 'text',
              text: { preview_url: false, body: messageText },
            };
          }

          const res = await fetch(metaUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
            },
            body: JSON.stringify(payload),
          });

          const data: any = await res.json();
          if (!res.ok) {
            throw new Error(data?.error?.message || `Meta API HTTP ${res.status}`);
          }

          return {
            sent: true,
            recipient: formattedPhone,
            status: 'sent',
            messageId: data?.messages?.[0]?.id,
            provider: 'meta_cloud_api',
          };
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Meta WhatsApp Cloud API OTP delivery failed';
          console.error(`[DISPATCH:ERROR:OTP:WHATSAPP] Failed to send to ${formattedPhone}:`, msg);
          return {
            sent: false,
            recipient: formattedPhone,
            status: 'failed',
            error: msg,
            provider: 'meta_cloud_api',
          };
        }
      }

      if (env.NODE_ENV !== 'production') {
        console.log(`[DISPATCH:SIMULATED:OTP:WHATSAPP] Recipient: +${formattedPhone} | OTP: ${otpCode}`);
      }

      return {
        sent: false,
        recipient: formattedPhone,
        status: 'not_configured',
        error: 'WhatsApp provider not configured in environment',
      };
    } else {
      // Channel === EMAIL
      const cleanEmail = to.trim().toLowerCase();
      if (!env.SMTP_HOST || !env.SMTP_USER) {
        if (env.NODE_ENV !== 'production') {
          console.log(`[DISPATCH:SIMULATED:OTP:EMAIL] Recipient: ${cleanEmail} | OTP: ${otpCode}`);
        }
        return {
          sent: false,
          recipient: cleanEmail,
          status: 'not_configured',
          error: 'SMTP credentials not configured in environment',
        };
      }

      try {
        const transporter = nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT || (env.SMTP_SECURE ? 465 : 587),
          secure: env.SMTP_SECURE || false,
          auth: {
            user: env.SMTP_USER,
            pass: env.SMTP_PASS,
          },
        });

        const subject = `Your OECM Account Verification OTP: ${otpCode}`;
        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px;">
            <h2 style="color: #1e3a8a; margin-top: 0; font-size: 20px;">OECM Account Verification</h2>
            <p style="font-size: 14px; color: #334155;">Dear <strong>${centreName}</strong>,</p>
            <p style="font-size: 14px; color: #334155;">Your 6-digit one-time verification code (OTP) to activate your Centre User account is:</p>
            <div style="font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #2563eb; background: #eff6ff; padding: 16px; text-align: center; border-radius: 8px; margin: 20px 0;">
              ${otpCode}
            </div>
            <p style="font-size: 13px; color: #64748b;">This OTP is valid for ${expiresInMinutes} minutes. Single-use only. Do not disclose this OTP to anyone.</p>
          </div>
        `;

        const info = await transporter.sendMail({
          from: env.SMTP_FROM || env.SMTP_USER,
          to: cleanEmail,
          subject,
          text: `Your OECM verification OTP is: ${otpCode}. Valid for ${expiresInMinutes} minutes.`,
          html,
        });

        return {
          sent: true,
          recipient: cleanEmail,
          status: 'sent',
          messageId: info.messageId,
          provider: 'smtp',
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'SMTP OTP delivery failed';
        console.error(`[DISPATCH:ERROR:OTP:EMAIL] Failed to send to ${cleanEmail}:`, msg);
        return {
          sent: false,
          recipient: cleanEmail,
          status: 'failed',
          error: msg,
          provider: 'smtp',
        };
      }
    }
  }

  /**
   * Send Email with HTML + plain text fallback
   */
  private static async sendEmail(params: {
    to: string;
    centreName: string;
    fullUrl: string;
    expiresAtStr: string;
  }): Promise<DispatchChannelResult> {
    const { to, centreName, fullUrl, expiresAtStr } = params;
    const displayCentreName = (centreName || '').trim() || 'Centre';
    const greetingLine = `Hello ${displayCentreName},`;

    // Check if SMTP is configured
    if (!env.SMTP_HOST || !env.SMTP_USER) {
      if (env.NODE_ENV !== 'production') {
        console.log(`[DISPATCH:SIMULATED:EMAIL] Recipient: ${to} | URL: ${fullUrl} | Expiry: ${expiresAtStr}`);
      }
      return {
        sent: false,
        recipient: to,
        status: 'not_configured',
        error: 'SMTP credentials not configured in environment (.env: SMTP_HOST, SMTP_USER, SMTP_PASS)',
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT || (env.SMTP_SECURE ? 465 : 587),
        secure: env.SMTP_SECURE || false,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
      });

      const subject = `New Centre Onboarding & Registration - Assessinfra Technology Pvt. Ltd.`;
      const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>New Centre Onboarding &amp; Registration - Assessinfra Technology Pvt. Ltd.</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 640px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
    <tr>
      <td style="background: #1e40af; padding: 24px 32px; text-align: left;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.02em;">Assessinfra Technology Pvt. Ltd.</h1>
        <p style="color: #bfdbfe; margin: 4px 0 0; font-size: 13px;">OECM Portal — Operations &amp; Examination Management</p>
      </td>
    </tr>
    <tr>
      <td style="padding: 32px;">
        <p style="font-size: 14px; line-height: 1.6; color: #0f172a; margin-top: 0; margin-bottom: 16px;">${greetingLine}</p>
        <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 16px;">
          Greetings from <strong>Assessinfra Technology Pvt. Ltd.</strong>!
        </p>
        <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 16px;">
          We are pleased to inform you that your examination venue has been identified and shortlisted for consideration for the upcoming Examination.
        </p>
        <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 24px;">
          As part of our centre onboarding and verification process, we request you to complete the registration of your examination venue through our official Centre Portal.
        </p>

        <h3 style="font-size: 15px; color: #0f172a; margin: 0 0 8px;">Centre Registration Details</h3>
        <p style="font-size: 14px; line-height: 1.6; color: #334155; margin: 0 0 10px;">
          Please use the following link to access the portal and submit the required information:
        </p>
        <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 20px; word-break: break-all;">
          <strong>Centre Registration Link:</strong> <a href="${fullUrl}" style="color: #2563eb;">${fullUrl}</a>
        </p>

        <div style="text-align: center; margin: 26px 0;">
          <a href="${fullUrl}" style="background-color: #2563eb; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block; box-shadow: 0 2px 4px rgba(37, 99, 235, 0.2);">
            Complete Centre Registration &rarr;
          </a>
        </div>

        <div style="background-color: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 14px 18px; margin: 24px 0;">
          <p style="margin: 0; font-size: 13px; color: #92400e; line-height: 1.6;">
            <strong>Important:</strong> The registration link will remain valid for 72 hours from the time of issuance. You are requested to complete the registration process within the specified validity period. Please note that this registration link is intended exclusively for your centre. You are requested not to share, forward, or disclose this link to any other individual or organisation.
          </p>
        </div>

        <h3 style="font-size: 15px; color: #0f172a; margin: 24px 0 10px;">Registration Instructions:</h3>
        <ol style="font-size: 14px; line-height: 1.7; color: #334155; margin: 0 0 20px; padding-left: 20px;">
          <li>Open the registration link provided above.</li>
          <li>Enter the required centre details in the registration form.</li>
          <li>Provide complete and accurate information regarding infrastructure, seating capacity, technical facilities, and other relevant arrangements.</li>
          <li>Review all the details before submitting the form.</li>
          <li>Submit the registration form along with the required supporting documents, wherever applicable.</li>
        </ol>

        <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 16px;">
          Please note that the submitted details will be carefully reviewed to assess the centre's eligibility, infrastructure, facilities, and compliance with the applicable examination requirements. Further consideration of your centre will be based on the outcome of this verification process.
        </p>
        <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 16px;">
          We request your timely cooperation in completing the registration process.
        </p>
        <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 24px;">
          For any queries or assistance, please contact our team.
        </p>

        <p style="font-size: 14px; line-height: 1.6; color: #0f172a; margin: 0;">
          Best Regards,<br>
          <strong>Team Assessinfra Technology Pvt. Ltd.</strong>
        </p>

        <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0;">
          If the button above does not work, copy and paste this link into your browser (expires on ${expiresAtStr}):<br>
          <a href="${fullUrl}" style="color: #2563eb; word-break: break-all;">${fullUrl}</a>
        </p>
      </td>
    </tr>
    <tr>
      <td style="background-color: #f8fafc; padding: 18px 32px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
        Assessinfra Technology Pvt. Ltd. &bull; OECM Portal &bull; Automated Dispatch Notification
      </td>
    </tr>
  </table>
</body>
</html>`;

      const text = `${greetingLine}

Greetings from Assessinfra Technology Pvt. Ltd.!

We are pleased to inform you that your examination venue has been identified and shortlisted for consideration for the upcoming Examination.

As part of our centre onboarding and verification process, we request you to complete the registration of your examination venue through our official Centre Portal.

Centre Registration Details
Please use the following link to access the portal and submit the required information:
Centre Registration Link: ${fullUrl}

Important: The registration link will remain valid for 72 hours from the time of issuance. You are requested to complete the registration process within the specified validity period. Please note that this registration link is intended exclusively for your centre. You are requested not to share, forward, or disclose this link to any other individual or organisation.

Registration Instructions:
1. Open the registration link provided above.
2. Enter the required centre details in the registration form.
3. Provide complete and accurate information regarding infrastructure, seating capacity, technical facilities, and other relevant arrangements.
4. Review all the details before submitting the form.
5. Submit the registration form along with the required supporting documents, wherever applicable.

Please note that the submitted details will be carefully reviewed to assess the centre's eligibility, infrastructure, facilities, and compliance with the applicable examination requirements. Further consideration of your centre will be based on the outcome of this verification process.

We request your timely cooperation in completing the registration process.

For any queries or assistance, please contact our team.

Best Regards,
Team Assessinfra Technology Pvt. Ltd.`;

      const info = await transporter.sendMail({
        from: env.SMTP_FROM,
        to,
        subject,
        text,
        html,
      });

      return {
        sent: true,
        recipient: to,
        status: 'sent',
        messageId: info.messageId,
        provider: 'smtp',
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'SMTP delivery failed';
      console.error(`[DISPATCH:ERROR:EMAIL] Failed to send to ${to}:`, msg);
      return {
        sent: false,
        recipient: to,
        status: 'failed',
        error: msg,
        provider: 'smtp',
      };
    }
  }

  /**
   * Send WhatsApp Message via Meta Cloud API, Twilio, or generic webhook
   */
  private static async sendWhatsApp(params: {
    to: string;
    centreName: string;
    fullUrl: string;
    expiresAtStr: string;
  }): Promise<DispatchChannelResult> {
    const { to, centreName, fullUrl, expiresAtStr } = params;
    const displayCentreName = (centreName || '').trim() || 'Centre';
    const greetingLine = `Hello ${displayCentreName},`;

    const messageText = `*Assessinfra Technology Pvt. Ltd. — OECM Portal*

Dear *${centreName}*,
Greetings from *Assessinfra Technology Pvt. Ltd.* You have been invited to register your examination centre on the OECM Portal.

🔗 *72-Hour Sign-Up Link:*
${fullUrl}

⚠️ *Validity Notice:* This secure link is single-use and valid for *72 hours* only (expires on *${expiresAtStr}*).
Complete your registration and OTP verification promptly.`;

    // 1. Meta WhatsApp Cloud API
    if (env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) {
      try {
        const apiVersion = env.WHATSAPP_API_VERSION || 'v25.0';
        const metaUrl = `https://graph.facebook.com/${apiVersion}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

        // Format payload: Prefer approved template if configured
        let payload: any;
        if (env.WHATSAPP_TEMPLATE_NAME) {
          payload = {
            messaging_product: 'whatsapp',
            to,
            type: 'template',
            template: {
              name: env.WHATSAPP_TEMPLATE_NAME,
              language: { code: env.WHATSAPP_TEMPLATE_LANG || 'en_US' },
              components: [
                {
                  type: 'body',
                  parameters: [
                    { type: 'text', text: centreName },
                    { type: 'text', text: fullUrl },
                    { type: 'text', text: expiresAtStr },
                  ],
                },
              ],
            },
          };
        } else {
          payload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'text',
            text: { preview_url: true, body: messageText },
          };
        }

        const res = await fetch(metaUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
          },
          body: JSON.stringify(payload),
        });

        const data: any = await res.json();
        if (!res.ok) {
          throw new Error(data?.error?.message || `Meta API HTTP ${res.status}`);
        }

        return {
          sent: true,
          recipient: to,
          status: 'sent',
          messageId: data?.messages?.[0]?.id,
          provider: 'meta_cloud_api',
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Meta WhatsApp Cloud API delivery failed';
        console.error(`[DISPATCH:ERROR:WHATSAPP] Failed to send to ${to}:`, msg);
        return {
          sent: false,
          recipient: to,
          status: 'failed',
          error: msg,
          provider: 'meta_cloud_api',
        };
      }
    }

    // 2. Twilio WhatsApp
    if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_WHATSAPP_FROM) {
      try {
        const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`;
        const credentials = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
        const bodyParams = new URLSearchParams();
        bodyParams.append('From', env.TWILIO_WHATSAPP_FROM.startsWith('whatsapp:') ? env.TWILIO_WHATSAPP_FROM : `whatsapp:${env.TWILIO_WHATSAPP_FROM}`);
        bodyParams.append('To', `whatsapp:+${to}`);
        bodyParams.append('Body', messageText);

        const res = await fetch(twilioUrl, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: bodyParams.toString(),
        });

        const data: any = await res.json();
        if (!res.ok) {
          throw new Error(data?.message || `Twilio HTTP ${res.status}`);
        }

        return {
          sent: true,
          recipient: to,
          status: 'sent',
          messageId: data?.sid,
          provider: 'twilio',
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Twilio delivery failed';
        console.error(`[DISPATCH:ERROR:WHATSAPP:TWILIO] Failed to send to ${to}:`, msg);
        return {
          sent: false,
          recipient: to,
          status: 'failed',
          error: msg,
          provider: 'twilio',
        };
      }
    }

    // 3. Generic WhatsApp HTTP Webhook Gateway (Gupshup / Custom)
    if (env.WHATSAPP_API_URL) {
      try {
        const res = await fetch(env.WHATSAPP_API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(env.WHATSAPP_API_KEY ? { Authorization: `Bearer ${env.WHATSAPP_API_KEY}` } : {}),
          },
          body: JSON.stringify({
            to,
            phone: to,
            message: messageText,
            url: fullUrl,
            centreName,
          }),
        });

        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.message || `Webhook HTTP ${res.status}`);
        }

        return {
          sent: true,
          recipient: to,
          status: 'sent',
          messageId: data?.id || data?.messageId,
          provider: 'custom_gateway',
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Generic WhatsApp gateway delivery failed';
        console.error(`[DISPATCH:ERROR:WHATSAPP:GATEWAY] Failed to send to ${to}:`, msg);
        return {
          sent: false,
          recipient: to,
          status: 'failed',
          error: msg,
          provider: 'custom_gateway',
        };
      }
    }

    // 4. Not Configured (Log simulation in dev/test)
    if (env.NODE_ENV !== 'production') {
      console.log(`[DISPATCH:SIMULATED:WHATSAPP] Recipient: +${to} | URL: ${fullUrl} | Expiry: ${expiresAtStr}`);
    }

    return {
      sent: false,
      recipient: to,
      status: 'not_configured',
      error: 'WhatsApp provider not configured in environment (.env: WHATSAPP_API_URL, WHATSAPP_TOKEN, or TWILIO_*)',
    };
  }
}

export default NotificationService;

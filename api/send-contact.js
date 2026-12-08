import nodemailer from 'nodemailer';

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  body = body && typeof body === 'object' ? body : {};

  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim();
  const role = String(body.role || 'general').trim();
  const message = String(body.message || '').trim();

  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5) {
    return res.status(400).json({ ok: false, error: 'Invalid contact payload' });
  }

  const receiverEmail = (
    process.env.CONTACT_RECEIVER_EMAIL || 'NourishNet123@gmail.com'
  ).trim();
  const smtpUser = (process.env.SMTP_USER || receiverEmail).trim();
  const smtpPass = (process.env.SMTP_APP_PASSWORD || '').trim();
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const resendFrom = (
    process.env.RESEND_FROM_EMAIL || 'RE:PLATE Contact <onboarding@resend.dev>'
  ).trim();

  const subject = `[RE:PLATE Contact] New message from ${name} (${role})`;
  const textBody = [
    'RE:PLATE — New Contact Us Message',
    '',
    `Name: ${name}`,
    `Email: ${email}`,
    `Topic / Role: ${role}`,
    `Time: ${new Date().toISOString()}`,
    '',
    'Message:',
    message,
  ].join('\n');

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #d9e6d5;border-radius:14px;overflow:hidden;">
      <div style="background:#174c31;color:#fff;padding:16px 22px;">
        <h2 style="margin:0;font-size:18px;">🌿 RE:PLATE · New Contact Message</h2>
      </div>
      <div style="padding:20px 22px;color:#173022;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 8px;"><strong>Name:</strong> ${escapeHtml(name)}</p>
        <p style="margin:0 0 8px;"><strong>Sender Email:</strong> ${escapeHtml(email)}</p>
        <p style="margin:0 0 14px;"><strong>Role / Topic:</strong> ${escapeHtml(role)}</p>
        <div style="background:#f5f9f2;border-left:4px solid #1f643a;padding:12px 14px;border-radius:8px;white-space:pre-wrap;">${escapeHtml(message)}</div>
      </div>
    </div>
  `;

  if (resendKey && resendKey !== 'your_resend_api_key_here') {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [receiverEmail],
          reply_to: email,
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      if (resendRes.ok) {
        return res.status(200).json({ ok: true, emailSent: true, mode: 'vercel_resend' });
      }
    } catch {
      // Fall through to Gmail SMTP check
    }
  }

  if (!smtpPass || smtpPass === 'your_16_char_gmail_app_password_here') {
    return res.status(200).json({
      ok: true,
      emailSent: false,
      mode: 'smtp_not_configured',
    });
  }

  try {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    await transporter.sendMail({
      from: `"RE:PLATE Contact" <${smtpUser}>`,
      to: receiverEmail,
      replyTo: email,
      subject,
      text: textBody,
      html: htmlBody,
    });

    return res.status(200).json({ ok: true, emailSent: true, mode: 'vercel_gmail_smtp' });
  } catch (err) {
    return res.status(200).json({
      ok: true,
      emailSent: false,
      mode: `smtp_error:${err?.code || err?.name || 'unknown'}`,
    });
  }
}

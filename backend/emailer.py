import html
import os
import smtplib
import threading
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path
from typing import Optional

import httpx
from dotenv import load_dotenv

ENV_PATH = Path(__file__).resolve().parent / ".env"


def _load_env() -> None:
    load_dotenv(ENV_PATH)
    load_dotenv()


def get_resend_config() -> tuple[str, str]:
    _load_env()
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    from_email = os.getenv("RESEND_FROM_EMAIL", "").strip() or "onboarding@resend.dev"
    return api_key, from_email


def is_resend_configured() -> bool:
    api_key, _ = get_resend_config()
    return bool(api_key and api_key != "your_resend_api_key_here")


def get_smtp_credentials() -> tuple[str, str]:
    _load_env()
    contact_receiver = (
        os.getenv("CONTACT_RECEIVER_EMAIL", "NourishNet123@gmail.com").strip()
        or "NourishNet123@gmail.com"
    )
    smtp_user = os.getenv("SMTP_USER", contact_receiver).strip() or contact_receiver
    smtp_password = os.getenv("SMTP_APP_PASSWORD", "").strip()
    return smtp_user, smtp_password


def is_smtp_configured() -> bool:
    smtp_user, smtp_password = get_smtp_credentials()
    return bool(
        smtp_user
        and smtp_password
        and smtp_password != "your_16_char_gmail_app_password_here"
    )


def send_via_resend(
    to_email: str,
    subject: str,
    text_body: str,
    html_body: Optional[str] = None,
    reply_to: Optional[str] = None,
    from_label: str = "RE:PLATE Food Rescue",
) -> tuple[bool, str]:
    api_key, from_email = get_resend_config()
    if not api_key or api_key == "your_resend_api_key_here":
        return False, "resend_not_configured"

    sender = from_email if "<" in from_email else f"{from_label} <{from_email}>"
    payload: dict[str, object] = {
        "from": sender,
        "to": [to_email.strip()],
        "subject": subject,
        "text": text_body,
    }
    if html_body:
        payload["html"] = html_body
    if reply_to:
        payload["reply_to"] = reply_to.strip()

    try:
        res = httpx.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=10.0,
        )
        if 200 <= res.status_code < 300:
            return True, "resend_api"
        return False, f"resend_http_{res.status_code}"
    except Exception as exc:
        return False, f"resend_error:{type(exc).__name__}"


def send_gmail_smtp(
    to_email: str,
    subject: str,
    text_body: str,
    html_body: Optional[str] = None,
    reply_to: Optional[str] = None,
    from_label: str = "RE:PLATE Food Rescue",
) -> tuple[bool, str]:
    recipient = (to_email or "").strip()
    if not recipient or "@" not in recipient:
        return False, "invalid_recipient"

    if is_resend_configured():
        ok, mode = send_via_resend(
            to_email=recipient,
            subject=subject,
            text_body=text_body,
            html_body=html_body,
            reply_to=reply_to,
            from_label=from_label,
        )
        if ok:
            return True, mode

    smtp_user, smtp_password = get_smtp_credentials()
    if not smtp_password or smtp_password == "your_16_char_gmail_app_password_here":
        return False, "smtp_not_configured"

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{from_label} <{smtp_user}>"
    msg["To"] = recipient
    if reply_to:
        msg["Reply-To"] = reply_to.strip()

    msg.set_content(text_body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")

    smtp_timeout = 3 if os.getenv("RENDER") else 12
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=smtp_timeout) as server:
            server.login(smtp_user, smtp_password)
            server.send_message(msg)
        return True, "gmail_smtp"
    except Exception as exc:
        return False, f"smtp_error:{type(exc).__name__}"


def build_otp_email_content(
    *,
    otp_kind: str,
    otp_code: str,
    recipient_email: str,
    recipient_name: str,
    volunteer_name: str,
    food_name: str,
    quantity: int | str,
    location: str,
    ngo_name: str = "",
) -> tuple[str, str, str]:
    is_pickup = otp_kind == "pickup"
    safe_volunteer = (volunteer_name or "RE:PLATE Volunteer").strip()
    safe_recipient = (recipient_name or ("RE:PLATE Donor" if is_pickup else "Partner NGO")).strip()
    safe_food = (food_name or "Food Donation").strip()
    safe_loc = (location or "Scheduled RE:PLATE Address").strip()
    safe_ngo = (ngo_name or "Partner NGO").strip()
    safe_otp = str(otp_code or "").strip()
    timestamp = datetime.now().strftime("%d %b %Y, %I:%M %p")

    if is_pickup:
        badge = "PICKUP VERIFICATION OTP"
        subject = f"[RE:PLATE] Pickup OTP: {safe_otp} — Volunteer {safe_volunteer} is coming for pickup"
        summary_line = (
            f"RE:PLATE Volunteer {safe_volunteer} is on the way to pick up your food donation."
        )
        instruction_line = (
            f"Please share this Pickup OTP only with {safe_volunteer} when handing over the food."
        )
        route_label = "Pickup Location"
        route_value = safe_loc
    else:
        badge = "DELIVERY VERIFICATION OTP"
        subject = f"[RE:PLATE] Delivery OTP: {safe_otp} — Volunteer {safe_volunteer} is delivering to {safe_ngo}"
        summary_line = (
            f"RE:PLATE Volunteer {safe_volunteer} has picked up the food and is heading to deliver it to {safe_ngo}."
        )
        instruction_line = (
            f"Please share this Delivery OTP only with {safe_volunteer} when receiving the food delivery."
        )
        route_label = "Delivery To"
        route_value = safe_ngo if safe_ngo else safe_loc

    warning_line = (
        "Do NOT share this OTP with anyone else over phone, chat, or outside the verified "
        "RE:PLATE volunteer handover."
    )

    text_body = (
        "==================================================\n"
        "RE:PLATE — Official Message from RE:PLATE\n"
        "==================================================\n\n"
        f"{badge}\n\n"
        f"Hello {safe_recipient},\n\n"
        f"{summary_line}\n"
        f"{instruction_line}\n\n"
        f"Volunteer Name : {safe_volunteer}\n"
        f"Food Item      : {safe_food} ({quantity} plates)\n"
        f"{route_label:<15}: {route_value}\n"
        f"Your OTP       : {safe_otp}\n"
        f"Sent At        : {timestamp}\n\n"
        f"SECURITY WARNING: {warning_line}\n\n"
        f"This message was sent to your RE:PLATE login email ({recipient_email}).\n"
    )

    esc = html.escape
    spaced_otp = " ".join(list(safe_otp))
    html_body = f"""<!DOCTYPE html>
<html>
  <body style="margin:0;padding:24px;background:#f4f7f1;font-family:Arial,Helvetica,sans-serif;color:#163022;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #d9e6d5;">
      <tr>
        <td style="background:#174c31;padding:20px 26px;color:#ffffff;">
          <div style="font-size:20px;font-weight:800;letter-spacing:0.6px;">🌿 RE:PLATE</div>
          <div style="font-size:12px;color:#d6f0de;margin-top:4px;">Official Message from RE:PLATE · Food Rescue Verification</div>
        </td>
      </tr>
      <tr>
        <td style="padding:26px;">
          <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:#e8f5ec;color:#174c31;font-size:11px;font-weight:700;letter-spacing:0.6px;">
            {esc(badge)}
          </span>
          <h2 style="margin:14px 0 10px;font-size:20px;color:#143c27;">Hello {esc(safe_recipient)},</h2>
          <p style="margin:0 0 10px;font-size:14.5px;line-height:1.6;color:#2e4839;">
            {esc(summary_line)}
          </p>
          <p style="margin:0 0 18px;font-size:14.5px;line-height:1.6;color:#2e4839;">
            {esc(instruction_line)}
          </p>

          <div style="background:#f5faf5;border:1.5px dashed #2e7d4f;border-radius:14px;padding:18px;text-align:center;margin:18px 0;">
            <div style="font-size:11.5px;text-transform:uppercase;letter-spacing:1px;color:#4a6b57;font-weight:700;">
              {"Pickup OTP" if is_pickup else "Delivery OTP"}
            </div>
            <div style="font-size:34px;font-weight:800;letter-spacing:8px;color:#174c31;margin-top:6px;font-family:'Courier New',monospace;">
              {esc(spaced_otp)}
            </div>
          </div>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="6" style="font-size:13.5px;background:#fbfcf8;border:1px solid #e6ece0;border-radius:12px;padding:10px 14px;">
            <tr>
              <td style="color:#5c6f63;width:36%;"><strong>Volunteer Name</strong></td>
              <td style="color:#163022;font-weight:700;">🚴 {esc(safe_volunteer)}</td>
            </tr>
            <tr>
              <td style="color:#5c6f63;"><strong>Food Item</strong></td>
              <td style="color:#163022;">🍱 {esc(safe_food)} ({esc(str(quantity))} plates)</td>
            </tr>
            <tr>
              <td style="color:#5c6f63;"><strong>{esc(route_label)}</strong></td>
              <td style="color:#163022;">📍 {esc(route_value)}</td>
            </tr>
          </table>

          <div style="margin-top:18px;padding:12px 14px;border-radius:12px;background:#fff4e6;border:1px solid #f4c790;color:#8a4500;font-size:13px;line-height:1.5;">
            <strong>🔒 Do Not Share:</strong> {esc(warning_line)}
          </div>
        </td>
      </tr>
      <tr>
        <td style="background:#f5f7ee;padding:14px 26px;font-size:12px;color:#5a6e61;border-top:1px solid #e4ebdd;">
          Sent by <strong>RE:PLATE</strong> to your login email ({esc(recipient_email)}) · {esc(timestamp)}
        </td>
      </tr>
    </table>
  </body>
</html>
"""
    return subject, text_body, html_body


def send_otp_email(
    *,
    otp_kind: str,
    otp_code: str,
    recipient_email: str,
    recipient_name: str,
    volunteer_name: str,
    food_name: str,
    quantity: int | str,
    location: str,
    ngo_name: str = "",
) -> tuple[bool, str]:
    subject, text_body, html_body = build_otp_email_content(
        otp_kind=otp_kind,
        otp_code=otp_code,
        recipient_email=recipient_email,
        recipient_name=recipient_name,
        volunteer_name=volunteer_name,
        food_name=food_name,
        quantity=quantity,
        location=location,
        ngo_name=ngo_name,
    )
    return send_gmail_smtp(
        to_email=recipient_email,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
    )


def send_otp_email_async(**kwargs) -> None:
    def _worker() -> None:
        ok, status = send_otp_email(**kwargs)
        kind = kwargs.get("otp_kind", "otp")
        to_email = kwargs.get("recipient_email", "")
        print(f"[RE:PLATE OTP Email] kind={kind} to={to_email} sent={ok} mode={status}")

    threading.Thread(target=_worker, daemon=True).start()


ROLE_DESCRIPTIONS = {
    "Donor": "Donor (Donate surplus meals to communities)",
    "NGO": "Partner NGO (Accept & distribute rescued food)",
    "Volunteer": "Rescue Volunteer (Pick up & deliver food safely)",
}


def build_verification_email_content(
    *,
    recipient_email: str,
    recipient_name: str,
    role: str,
    verify_url: str,
) -> tuple[str, str, str]:
    safe_role = role if role in ROLE_DESCRIPTIONS else "Donor"
    role_desc = ROLE_DESCRIPTIONS.get(safe_role, safe_role)
    safe_name = (recipient_name or recipient_email.split("@")[0] or "RE:PLATE User").strip()
    timestamp = datetime.now().strftime("%d %b %Y, %I:%M %p")

    subject = f"[RE:PLATE] Verify your email for RE:PLATE ({safe_role} Account)"

    text_body = (
        "==================================================\n"
        "RE:PLATE — Official Account Verification from RE:PLATE\n"
        "==================================================\n\n"
        f"Hello {safe_name},\n\n"
        "This email verification request was sent from RE:PLATE.\n"
        f"Are you registering or signing in on RE:PLATE to use the {role_desc} portal?\n\n"
        f"Selected Role : {safe_role}\n"
        f"Login Email   : {recipient_email}\n"
        f"Requested At  : {timestamp}\n\n"
        "Verify your email by opening the link below (once verified, RE:PLATE will confirm your verification is successful so you can log in):\n"
        f"{verify_url}\n\n"
        "--------------------------------------------------\n"
        f"SECURITY NOTICE: If this wasn't you — or if you did NOT try to sign up / log in as a {safe_role} on RE:PLATE — "
        "please do NOT click the verification link above and safely ignore this email.\n"
    )

    esc = html.escape
    html_body = f"""<!DOCTYPE html>
<html>
  <body style="margin:0;padding:24px;background:#f4f7f1;font-family:Arial,Helvetica,sans-serif;color:#163022;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #d9e6d5;">
      <tr>
        <td style="background:#174c31;padding:22px 26px;color:#ffffff;">
          <div style="font-size:21px;font-weight:800;letter-spacing:0.6px;">🌿 RE:PLATE</div>
          <div style="font-size:12.5px;color:#d6f0de;margin-top:4px;">Official Email Verification Message from RE:PLATE</div>
        </td>
      </tr>
      <tr>
        <td style="padding:26px;">
          <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:#e8f5ec;color:#174c31;font-size:11px;font-weight:700;letter-spacing:0.6px;">
            ACCOUNT EMAIL VERIFICATION
          </span>
          <h2 style="margin:14px 0 10px;font-size:20px;color:#143c27;">Hello {esc(safe_name)},</h2>
          <p style="margin:0 0 12px;font-size:14.5px;line-height:1.65;color:#2e4839;">
            This verification email was sent by <strong>RE:PLATE</strong>.
          </p>
          <p style="margin:0 0 18px;font-size:14.5px;line-height:1.65;color:#183a27;background:#f5faf5;border-left:4px solid #1f643a;padding:12px 14px;border-radius:8px;">
            Are you signing up or logging in to use <strong>RE:PLATE</strong> with the role:
            <strong>{esc(role_desc)}</strong>?
          </p>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="6" style="font-size:13.5px;background:#fbfcf8;border:1px solid #e6ece0;border-radius:12px;padding:10px 14px;margin-bottom:20px;">
            <tr>
              <td style="color:#5c6f63;width:36%;"><strong>Platform</strong></td>
              <td style="color:#163022;font-weight:700;">🌿 RE:PLATE</td>
            </tr>
            <tr>
              <td style="color:#5c6f63;"><strong>Selected Role</strong></td>
              <td style="color:#163022;font-weight:700;">{esc(safe_role)}</td>
            </tr>
            <tr>
              <td style="color:#5c6f63;"><strong>Account Email</strong></td>
              <td style="color:#163022;">{esc(recipient_email)}</td>
            </tr>
          </table>

          <div style="text-align:center;margin:24px 0;">
            <a href="{esc(verify_url)}" style="display:inline-block;background:#1f643a;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:14px 28px;border-radius:999px;box-shadow:0 6px 18px rgba(31,100,58,0.28);">
              ✅ Verify My {esc(safe_role)} Email
            </a>
          </div>

          <p style="margin:0 0 14px;font-size:12.5px;color:#52675b;line-height:1.55;text-align:center;">
            Once verified, RE:PLATE will immediately confirm that your verification is successful so you can sign in to your {esc(safe_role)} dashboard.
          </p>

          <p style="margin:0 0 18px;font-size:12px;color:#5c6f63;word-break:break-all;">
            Or copy and open this link in your browser:<br />
            <a href="{esc(verify_url)}" style="color:#1f643a;">{esc(verify_url)}</a>
          </p>

          <div style="margin-top:18px;padding:13px 15px;border-radius:12px;background:#fff4e6;border:1px solid #f4c790;color:#8a4500;font-size:13px;line-height:1.55;">
            <strong>⚠️ Not You? Do Not Verify:</strong> If you did NOT create a RE:PLATE {esc(safe_role)} account or request this verification link, please <strong>do NOT click the verify button</strong> and safely ignore this email.
          </div>
        </td>
      </tr>
      <tr>
        <td style="background:#f5f7ee;padding:14px 26px;font-size:12px;color:#5a6e61;border-top:1px solid #e4ebdd;">
          Sent by <strong>RE:PLATE</strong> · {esc(timestamp)}
        </td>
      </tr>
    </table>
  </body>
</html>
"""
    return subject, text_body, html_body


def send_verification_email(
    *,
    recipient_email: str,
    recipient_name: str,
    role: str,
    verify_url: str,
) -> tuple[bool, str]:
    subject, text_body, html_body = build_verification_email_content(
        recipient_email=recipient_email,
        recipient_name=recipient_name,
        role=role,
        verify_url=verify_url,
    )
    return send_gmail_smtp(
        to_email=recipient_email,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
        from_label="RE:PLATE Verification",
    )

import base64
import json
import os
import re
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Literal, Optional

import cv2
import httpx
import numpy as np
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from database import (
    archive_donation_for_donor,
    archive_donation_for_ngo,
    clear_notifications,
    compute_impact,
    create_donation,
    create_email_verification_token,
    create_ngo_request,
    create_notification,
    delete_donation,
    delete_ngo_request,
    delete_notification,
    dismiss_ngo_request,
    get_archived_donation_ids,
    get_archived_ngo_donation_ids,
    get_capacity,
    get_db_status,
    init_db,
    is_email_verified_in_backend,
    list_donations,
    list_ngo_requests,
    list_notifications,
    list_users,
    mark_all_notifications_read,
    mark_notification_read,
    migrate_sqlite_to_supabase,
    save_contact_message,
    set_capacity,
    update_donation,
    update_ngo_request,
    upsert_user,
    verify_email_token,
)
from emailer import (
    is_resend_configured,
    is_smtp_configured,
    send_gmail_smtp,
    send_verification_email,
)
from matching import match_ngos_for_donation, recommend_donations_for_ngo
from route_optimizer import compute_pickup_delivery_preview, optimize_pickup_routes
from supabase_db import is_supabase_configured
from vision_yolo import analyze_food_with_yolo_opencv

load_dotenv(Path(__file__).resolve().parent / ".env")
load_dotenv()
init_db()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_VISION_MODEL", "gemini-2.5-flash").strip()
CONTACT_RECEIVER_EMAIL = (
    os.getenv("CONTACT_RECEIVER_EMAIL", "NourishNet123@gmail.com").strip()
    or "NourishNet123@gmail.com"
)
ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv(
        "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
ALLOWED_ORIGIN_REGEX = os.getenv(
    "ALLOWED_ORIGIN_REGEX", r"https://.*\.vercel\.app"
).strip()

# Validated conservative safe hours by (food category, storage condition).
# AI must NEVER independently decide food safety from an image.
SAFETY_RULES_HOURS = {
    "Cooked Food": {
        "Room Temperature": 2,
        "Hot Box / Insulated": 4,
        "Refrigerated / Chilled": 12,
    },
    "Packed Food": {
        "Room Temperature": 12,
        "Hot Box / Insulated": 12,
        "Refrigerated / Chilled": 24,
    },
    "Raw Food": {
        "Room Temperature": 8,
        "Hot Box / Insulated": 8,
        "Refrigerated / Chilled": 24,
    },
}

app = FastAPI(
    title="RE:PLATE AI, Sync & Route Optimization API",
    description="YOLOv8 + OpenCV food detection, rule-based safety engine, SQLite multi-device sync, and pickup route optimization.",
    version="3.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS or ["*"],
    allow_origin_regex=ALLOWED_ORIGIN_REGEX or None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AnalyzeFoodRequest(BaseModel):
    imageDataUrl: str = Field(..., description="Base64 image data URL (data:image/...;base64,...)")
    hint: Optional[str] = Field(default="", description="Optional donor context about trays or dishes")


class AnalyzeFoodResponse(BaseModel):
    foodName: str
    category: Literal["Cooked Food", "Packed Food", "Raw Food"]
    dietary: Literal["Vegetarian", "Non-Vegetarian", "Jain"]
    estimatedPlates: int
    containerSummary: str
    confidence: Literal["High", "Medium", "Low"]
    detectedItems: list[str] = []
    notes: str
    provider: str


class SafetyRequest(BaseModel):
    cookingTime: str
    category: Literal["Cooked Food", "Packed Food", "Raw Food"]
    storage: Literal["Room Temperature", "Hot Box / Insulated", "Refrigerated / Chilled"]


class CapacityPayload(BaseModel):
    capacity: int = Field(..., ge=0)
    email: str = Field(default="")


class RouteOptimizeRequest(BaseModel):
    originAddress: str = "NGO Distribution Hub"
    maxBatchSize: int = Field(default=4, ge=1, le=10)


class ContactMessageRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=3, max_length=160)
    role: str = Field(default="general", max_length=60)
    message: str = Field(..., min_length=5, max_length=4000)


class VerificationEmailRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=160)
    name: str = Field(default="", max_length=120)
    role: Literal["Donor", "NGO", "Volunteer"] = "Donor"
    origin: str = Field(default="http://localhost:5173", max_length=300)


class VerifyTokenRequest(BaseModel):
    token: str = Field(..., min_length=8, max_length=300)


def _send_contact_gmail_smtp(payload: ContactMessageRequest) -> tuple[bool, str]:
    subject = f"[RE:PLATE Contact] New message from {payload.name.strip()} ({payload.role})"
    body = (
        f"New Contact Us message received on RE:PLATE\n\n"
        f"Name: {payload.name.strip()}\n"
        f"Email: {payload.email.strip()}\n"
        f"Role / Topic: {payload.role}\n"
        f"Time: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n\n"
        f"Message:\n{payload.message.strip()}\n"
    )
    return send_gmail_smtp(
        to_email=CONTACT_RECEIVER_EMAIL,
        subject=subject,
        text_body=body,
        reply_to=payload.email.strip(),
        from_label="RE:PLATE Contact",
    )


def _parse_data_url(data_url: str) -> tuple[str, str, np.ndarray]:
    match = re.match(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", data_url.strip(), re.DOTALL)
    if not match:
        raise HTTPException(status_code=400, detail="Invalid image data URL format.")
    mime_type, b64_payload = match.group(1), match.group(2)
    try:
        raw_bytes = base64.b64decode(b64_payload, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Corrupt base64 image payload.") from exc

    np_arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    image = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if image is None:
        raise HTTPException(status_code=400, detail="Could not decode image with OpenCV.")

    return mime_type, b64_payload, image


async def _try_gemini_enrichment(
    mime_type: str,
    b64_payload: str,
    hint: str,
    yolo_summary: dict,
) -> Optional[dict]:
    if not GEMINI_API_KEY or GEMINI_API_KEY == "your_gemini_api_key_here":
        return None

    prompt = (
        "You are an AI food rescue assistant for RE:PLATE.\n"
        f"Local YOLOv8+OpenCV analysis already observed: {yolo_summary.get('containerSummary')}. "
        f"Detected objects: {yolo_summary.get('detectedItems')}.\n"
        "Identify the dish and refine the approximate plate count if needed. Return ONLY valid JSON:\n"
        "foodName, category ('Cooked Food'|'Packed Food'|'Raw Food'), "
        "dietary ('Vegetarian'|'Non-Vegetarian'|'Jain'), estimatedPlates (int), "
        "containerSummary, confidence ('High'|'Medium'|'Low'), notes.\n"
    )
    if hint:
        prompt += f"Donor hint: {hint}"

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    request_body = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inlineData": {"mimeType": mime_type, "data": b64_payload}},
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
        },
    }

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.post(
                url,
                headers={"x-goog-api-key": GEMINI_API_KEY, "Content-Type": "application/json"},
                json=request_body,
            )
        if res.status_code >= 400:
            return None
        data = res.json()
        raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(raw_text)
    except Exception:
        return None


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "yoloEngine": "YOLOv8n (ONNX) + OpenCV",
        "database": "Supabase Postgres" if is_supabase_configured() else "SQLite (replate.db)",
        "supabaseConfigured": is_supabase_configured(),
        "resendConfigured": is_resend_configured(),
        "smtpConfigured": is_smtp_configured(),
        "geminiConfigured": bool(GEMINI_API_KEY and GEMINI_API_KEY != "your_gemini_api_key_here"),
    }


@app.get("/api/db-status")
def api_db_status():
    return get_db_status()


@app.post("/api/migrate-to-supabase")
def api_migrate_to_supabase():
    try:
        return migrate_sqlite_to_supabase()
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/auth/send-verification")
def api_send_verification(payload: VerificationEmailRequest):
    clean_email = payload.email.strip().lower()
    base_origin = (payload.origin or "http://localhost:5173").strip().rstrip("/")
    record = create_email_verification_token(
        email=clean_email,
        name=payload.name.strip(),
        role=payload.role,
    )
    verify_url = (
        f"{base_origin}/?verifyToken={record['token']}"
        f"&role={payload.role}"
    )
    email_sent, delivery_mode = send_verification_email(
        recipient_email=clean_email,
        recipient_name=record["name"],
        role=payload.role,
        verify_url=verify_url,
    )
    return {
        "ok": True,
        "emailSent": email_sent,
        "deliveryMode": delivery_mode,
    }


@app.post("/api/auth/verify-token")
def api_verify_token(payload: VerifyTokenRequest):
    return verify_email_token(payload.token)


@app.get("/api/auth/verification-status")
def api_verification_status(email: str = ""):
    return {"verified": is_email_verified_in_backend(email)}


@app.post("/api/contact")
def api_submit_contact(payload: ContactMessageRequest):
    save_contact_message(
        name=payload.name,
        email=payload.email,
        role=payload.role,
        message=payload.message,
    )
    email_sent, delivery_mode = _send_contact_gmail_smtp(payload)
    return {
        "ok": True,
        "emailSent": email_sent,
        "deliveryMode": delivery_mode,
    }


@app.post("/api/safety-deadline")
def calculate_safety_deadline(payload: SafetyRequest):
    try:
        cooked_dt = datetime.fromisoformat(payload.cookingTime)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid ISO cookingTime format.") from exc

    hours = SAFETY_RULES_HOURS.get(payload.category, {}).get(payload.storage, 4)
    safe_until = cooked_dt + timedelta(hours=hours)
    return {
        "safeHours": hours,
        "safeUntil": safe_until.isoformat(timespec="minutes"),
        "ruleSummary": f"{payload.category} stored at {payload.storage} has a conservative {hours}-hour safe pickup window.",
    }


@app.post("/api/analyze-food", response_model=AnalyzeFoodResponse)
async def analyze_food(payload: AnalyzeFoodRequest):
    mime_type, b64_payload, image = _parse_data_url(payload.imageDataUrl)
    yolo_result = analyze_food_with_yolo_opencv(image, hint=payload.hint or "")

    gemini_data = await _try_gemini_enrichment(
        mime_type, b64_payload, payload.hint or "", yolo_result
    )

    if gemini_data:
        return AnalyzeFoodResponse(
            foodName=str(gemini_data.get("foodName", yolo_result["foodName"])).strip(),
            category=gemini_data.get("category", yolo_result["category"]),
            dietary=gemini_data.get("dietary", yolo_result["dietary"]),
            estimatedPlates=max(1, int(gemini_data.get("estimatedPlates", yolo_result["estimatedPlates"]))),
            containerSummary=str(gemini_data.get("containerSummary", yolo_result["containerSummary"])).strip(),
            confidence=gemini_data.get("confidence", yolo_result["confidence"]),
            detectedItems=yolo_result.get("detectedItems", []),
            notes=str(gemini_data.get("notes", yolo_result["notes"])).strip(),
            provider=f"YOLOv8n + OpenCV + Gemini ({GEMINI_MODEL})",
        )

    return AnalyzeFoodResponse(**yolo_result)


# ---------------- REAL-TIME MULTI-DEVICE SYNC ENDPOINTS ----------------

def _with_route_preview(donation: dict[str, Any]) -> dict[str, Any]:
    delivery_addr = str(donation.get("acceptedByAddress") or "").strip()
    preview = compute_pickup_delivery_preview(
        pickup_address=str(donation.get("location") or ""),
        delivery_address=delivery_addr,
    )
    return {**donation, "routePreview": preview}


@app.get("/api/donations")
def api_list_donations():
    return {"donations": [_with_route_preview(d) for d in list_donations()]}


@app.post("/api/donations")
def api_create_donation(payload: dict[str, Any]):
    if not payload.get("foodName") or not payload.get("location"):
        raise HTTPException(status_code=400, detail="foodName and location are required.")
    created = create_donation(payload)
    return {"donation": _with_route_preview(created)}


@app.patch("/api/donations/{donation_id}")
def api_update_donation(donation_id: int, changes: dict[str, Any]):
    updated = update_donation(donation_id, changes)
    if not updated:
        raise HTTPException(status_code=404, detail="Donation not found.")
    return {"donation": _with_route_preview(updated)}


@app.get("/api/route-preview")
def api_route_preview(pickup: str = "", dropoff: str = ""):
    if not pickup.strip():
        raise HTTPException(status_code=400, detail="pickup address is required.")
    return compute_pickup_delivery_preview(pickup_address=pickup, delivery_address=dropoff)


@app.get("/api/donations/archived")
def api_get_archived_donations(email: str = ""):
    return {"archivedIds": get_archived_donation_ids(email=email)}


@app.post("/api/donations/{donation_id}/archive")
def api_archive_donation(donation_id: int, email: str = ""):
    archived = archive_donation_for_donor(donation_id, email=email)
    return {"archived": archived}


@app.get("/api/donations/archived-ngo")
def api_get_archived_ngo_donations(email: str = ""):
    return {"archivedIds": get_archived_ngo_donation_ids(email=email)}


@app.post("/api/donations/{donation_id}/archive-ngo")
def api_archive_ngo_donation(donation_id: int, email: str = ""):
    archived = archive_donation_for_ngo(donation_id, email=email)
    return {"archived": archived}


@app.delete("/api/donations/{donation_id}")
def api_delete_donation(donation_id: int):
    deleted = delete_donation(donation_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Donation not found.")
    return {"deleted": True}


@app.get("/api/ngo-capacity")
def api_get_capacity(email: str = ""):
    return {"capacity": get_capacity(email=email)}


@app.put("/api/ngo-capacity")
def api_set_capacity(payload: CapacityPayload):
    return {"capacity": set_capacity(payload.capacity, email=payload.email)}


@app.get("/api/users")
def api_list_users():
    return {"users": list_users()}


@app.post("/api/users")
def api_upsert_user(payload: dict[str, Any]):
    try:
        user = upsert_user(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"user": user}


@app.get("/api/impact")
def api_get_impact():
    return compute_impact()


@app.post("/api/optimize-route")
def api_optimize_route(payload: RouteOptimizeRequest):
    donations = list_donations()
    return optimize_pickup_routes(
        donations,
        origin_address=payload.originAddress,
        max_batch_size=payload.maxBatchSize,
    )


@app.get("/api/match-ngos/{donation_id}")
def api_match_ngos_by_id(donation_id: int):
    donations = list_donations()
    target = next((d for d in donations if int(d.get("id", 0)) == donation_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Donation not found.")
    return match_ngos_for_donation(target)


@app.post("/api/match-ngos")
def api_match_ngos_payload(donation: dict[str, Any]):
    if not donation.get("location"):
        raise HTTPException(status_code=400, detail="Donation location is required for matching.")
    return match_ngos_for_donation(donation)


@app.get("/api/ngo-recommendations")
def api_ngo_recommendations(
    ngoName: str = "Partner NGO",
    ngoAddress: str = "Noida",
    dietaryPreference: str = "Both Veg & Non-Veg",
    remainingCapacity: int = 100,
):
    return recommend_donations_for_ngo(
        ngo_name=ngoName,
        ngo_address=ngoAddress,
        dietary_preference=dietaryPreference,
        remaining_capacity=remainingCapacity,
    )


@app.get("/api/notifications")
def api_list_notifications(role: str = "All", email: str = "", since: int = 0):
    return list_notifications(role=role, email=email, since=since)


@app.post("/api/notifications/{notif_id}/read")
def api_mark_notification_read(notif_id: int, email: str = ""):
    updated = mark_notification_read(notif_id, email=email)
    if not updated:
        raise HTTPException(status_code=404, detail="Notification not found.")
    return {"ok": True}


@app.post("/api/notifications/read-all")
def api_mark_all_notifications_read(role: str = "All", email: str = ""):
    count = mark_all_notifications_read(role=role, email=email)
    return {"markedRead": count}


@app.delete("/api/notifications/{notif_id}")
def api_delete_notification(notif_id: int, email: str = ""):
    deleted = delete_notification(notif_id, email=email)
    if not deleted:
        raise HTTPException(status_code=404, detail="Notification not found.")
    return {"deleted": True}


@app.delete("/api/notifications")
def api_clear_notifications(role: str = "All", email: str = ""):
    count = clear_notifications(role=role, email=email)
    return {"cleared": count}


@app.get("/api/ngo-requests")
def api_list_ngo_requests(email: str = ""):
    return {"requests": list_ngo_requests(email=email)}


@app.post("/api/ngo-requests/{req_id}/dismiss")
def api_dismiss_ngo_request(req_id: int, email: str = ""):
    dismissed = dismiss_ngo_request(req_id, email=email)
    return {"dismissed": dismissed}


@app.post("/api/ngo-requests")
def api_create_ngo_request(payload: dict[str, Any]):
    if not payload.get("location") or not payload.get("quantity"):
        raise HTTPException(status_code=400, detail="location and quantity are required.")
    created = create_ngo_request(payload)
    return {"request": created}


@app.patch("/api/ngo-requests/{req_id}")
def api_update_ngo_request(req_id: int, changes: dict[str, Any]):
    updated = update_ngo_request(req_id, changes)
    if not updated:
        raise HTTPException(status_code=404, detail="NGO request not found.")
    return {"request": updated}


@app.delete("/api/ngo-requests/{req_id}")
def api_delete_ngo_request(req_id: int):
    deleted = delete_ngo_request(req_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="NGO request not found.")
    return {"deleted": True}

import json
import random
import re
import secrets
import sqlite3
import time
from pathlib import Path
from typing import Any, Optional

from emailer import send_otp_email_async
from supabase_db import (
    check_supabase_status,
    delete_rows as sb_delete_rows,
    insert_row as sb_insert_row,
    is_supabase_configured,
    patch_rows as sb_patch_rows,
    select_rows as sb_select_rows,
    upsert_many as sb_upsert_many,
    upsert_row as sb_upsert_row,
)

DB_PATH = Path(__file__).resolve().parent / "replate.db"

DEFAULT_CAPACITY = 100


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS donations (
                id INTEGER PRIMARY KEY,
                foodName TEXT NOT NULL,
                quantity INTEGER NOT NULL,
                category TEXT NOT NULL,
                dietary TEXT DEFAULT 'Vegetarian',
                storage TEXT DEFAULT 'Hot Box / Insulated',
                donorOrg TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                location TEXT NOT NULL,
                cookingTime TEXT NOT NULL,
                pickupDeadline TEXT NOT NULL,
                photoURL TEXT NOT NULL,
                status TEXT DEFAULT 'Available',
                pickupOTP TEXT NOT NULL,
                deliveryOTP TEXT NOT NULL,
                rejected INTEGER DEFAULT 0,
                acceptedAt INTEGER,
                acceptedBy TEXT,
                acceptedByAddress TEXT DEFAULT '',
                volunteer INTEGER DEFAULT 0,
                proofPhoto TEXT,
                deliveredAt INTEGER,
                aiEstimatedPlates INTEGER,
                aiCorrected INTEGER DEFAULT 0,
                aiProvider TEXT,
                createdAt INTEGER NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                uid TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                phone TEXT DEFAULT '',
                city TEXT DEFAULT '',
                role TEXT NOT NULL,
                roleDetails TEXT DEFAULT '{}',
                createdAt TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('ngo_capacity', ?)",
            (str(DEFAULT_CAPACITY),),
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS notifications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                targetRole TEXT NOT NULL,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                donationId INTEGER,
                type TEXT DEFAULT 'info',
                isRead INTEGER DEFAULT 0,
                createdAt INTEGER NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS ngo_requests (
                id INTEGER PRIMARY KEY,
                ngoName TEXT NOT NULL,
                quantity INTEGER NOT NULL,
                category TEXT DEFAULT 'Cooked Food',
                dietary TEXT DEFAULT 'Vegetarian',
                location TEXT NOT NULL,
                neededBy TEXT DEFAULT '',
                contactPhone TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                status TEXT DEFAULT 'Open',
                acceptedByDonor TEXT,
                acceptedAt INTEGER,
                createdAt INTEGER NOT NULL
            )
            """
        )
        existing_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(donations)").fetchall()
        }
        if "targetNgo" not in existing_cols:
            conn.execute("ALTER TABLE donations ADD COLUMN targetNgo TEXT DEFAULT ''")
        if "ngoRequestId" not in existing_cols:
            conn.execute("ALTER TABLE donations ADD COLUMN ngoRequestId INTEGER")
        if "acceptedByAddress" not in existing_cols:
            conn.execute("ALTER TABLE donations ADD COLUMN acceptedByAddress TEXT DEFAULT ''")


def _make_otp() -> str:
    return str(random.randint(1000, 9999))


def _normalize_user(raw: dict[str, Any]) -> dict[str, Any]:
    out = dict(raw)
    rd = out.get("roleDetails")
    if isinstance(rd, str):
        try:
            out["roleDetails"] = json.loads(rd or "{}")
        except json.JSONDecodeError:
            out["roleDetails"] = {}
    elif not isinstance(rd, dict):
        out["roleDetails"] = {}
    return out


def _normalize_donation(raw: dict[str, Any]) -> dict[str, Any]:
    data = dict(raw)
    data["rejected"] = bool(data.get("rejected"))
    data["volunteer"] = bool(data.get("volunteer"))
    data["aiCorrected"] = bool(data.get("aiCorrected"))
    return data


def _build_ngo_address_lookup_from_rows(
    ngo_reqs: list[dict[str, Any]],
    users: list[dict[str, Any]],
) -> tuple[dict[int, str], dict[str, str], dict[str, Any]]:
    req_by_id: dict[int, str] = {}
    addr_by_name: dict[str, str] = {}
    vol_by_email: dict[str, dict[str, str]] = {}
    users_by_email: dict[str, dict[str, str]] = {}
    donor_phone_by_org: dict[str, str] = {}
    ngo_phone_by_name: dict[str, str] = {}
    req_phone_by_id: dict[int, str] = {}

    for row in ngo_reqs:
        loc = str(row.get("location") or "").strip()
        phone = str(row.get("contactPhone") or "").strip()
        try:
            rid = int(row["id"])
        except (TypeError, ValueError, KeyError):
            rid = None
        if rid is not None:
            if loc:
                req_by_id[rid] = loc
            if phone:
                req_phone_by_id[rid] = phone
        name_key = str(row.get("ngoName") or "").strip().lower()
        if name_key and loc and name_key not in addr_by_name:
            addr_by_name[name_key] = loc
        if name_key and phone and name_key not in ngo_phone_by_name:
            ngo_phone_by_name[name_key] = phone

    for row in users:
        role_lower = str(row.get("role") or "").strip().lower()
        email_key = str(row.get("email") or "").strip().lower()
        user_phone = str(row.get("phone") or "").strip()
        user_name = str(row.get("name") or "").strip()

        if email_key:
            users_by_email[email_key] = {
                "name": user_name,
                "phone": user_phone,
                "role": role_lower,
            }

        if role_lower == "volunteer":
            if email_key:
                vol_by_email[email_key] = {
                    "name": user_name,
                    "phone": user_phone,
                }
            continue

        norm_u = _normalize_user(row)
        rd = norm_u.get("roleDetails") or {}

        if role_lower == "donor":
            org_key = str(rd.get("organizationName") or user_name).strip().lower()
            name_key = user_name.lower()
            if org_key and user_phone and org_key not in donor_phone_by_org:
                donor_phone_by_org[org_key] = user_phone
            if name_key and user_phone and name_key not in donor_phone_by_org:
                donor_phone_by_org[name_key] = user_phone
            continue

        if role_lower != "ngo":
            continue

        addr = str(rd.get("ngoAddress") or norm_u.get("city") or "").strip()
        ngo_key = str(rd.get("ngoName") or user_name).strip().lower()
        user_key = user_name.lower()
        if addr:
            if ngo_key and ngo_key not in addr_by_name:
                addr_by_name[ngo_key] = addr
            if user_key and user_key not in addr_by_name:
                addr_by_name[user_key] = addr
        if user_phone:
            if ngo_key and ngo_key not in ngo_phone_by_name:
                ngo_phone_by_name[ngo_key] = user_phone
            if user_key and user_key not in ngo_phone_by_name:
                ngo_phone_by_name[user_key] = user_phone

    contact_lookup = {
        "vol_by_email": vol_by_email,
        "users_by_email": users_by_email,
        "donor_phone_by_org": donor_phone_by_org,
        "ngo_phone_by_name": ngo_phone_by_name,
        "req_phone_by_id": req_phone_by_id,
    }
    return req_by_id, addr_by_name, contact_lookup


def _resolve_ngo_address(
    data: dict[str, Any],
    req_by_id: dict[int, str],
    addr_by_name: dict[str, str],
    contact_lookup: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if contact_lookup:
        vol_by_email = contact_lookup.get("vol_by_email", contact_lookup)
        users_by_email = contact_lookup.get("users_by_email", {})
        donor_phone_by_org = contact_lookup.get("donor_phone_by_org", {})
        ngo_phone_by_name = contact_lookup.get("ngo_phone_by_name", {})
        req_phone_by_id = contact_lookup.get("req_phone_by_id", {})

        vol_email = str(data.get("volunteerEmail") or "").strip().lower()
        if vol_email and isinstance(vol_by_email, dict) and vol_email in vol_by_email:
            v_info = vol_by_email[vol_email]
            if isinstance(v_info, dict):
                if v_info.get("phone"):
                    data["volunteerPhone"] = v_info["phone"]
                if v_info.get("name") and not data.get("volunteerName"):
                    data["volunteerName"] = v_info["name"]

        # Resolve Donor Phone for Volunteer pickup contact
        if not str(data.get("donorPhone") or "").strip():
            donor_email = str(data.get("donorEmail") or "").strip().lower()
            resolved_donor_phone = ""
            if donor_email and donor_email in users_by_email:
                resolved_donor_phone = str(users_by_email[donor_email].get("phone") or "").strip()
            if not resolved_donor_phone:
                org_key = str(data.get("donorOrg") or "").strip().lower()
                if org_key:
                    resolved_donor_phone = str(donor_phone_by_org.get(org_key) or "").strip()
            if resolved_donor_phone:
                data["donorPhone"] = resolved_donor_phone

        # Resolve NGO Phone for Volunteer delivery contact
        explicit_ngo_phone = str(data.get("acceptedByPhone") or data.get("ngoPhone") or "").strip()
        if not explicit_ngo_phone:
            ngo_email = str(data.get("acceptedByEmail") or data.get("targetNgoEmail") or "").strip().lower()
            if ngo_email and ngo_email in users_by_email:
                explicit_ngo_phone = str(users_by_email[ngo_email].get("phone") or "").strip()
            if not explicit_ngo_phone and data.get("ngoRequestId") is not None:
                try:
                    explicit_ngo_phone = str(req_phone_by_id.get(int(data["ngoRequestId"])) or "").strip()
                except (TypeError, ValueError):
                    pass
            if not explicit_ngo_phone:
                for candidate in (data.get("acceptedBy"), data.get("targetNgo")):
                    key = str(candidate or "").strip().lower()
                    if key and key in ngo_phone_by_name:
                        explicit_ngo_phone = str(ngo_phone_by_name[key] or "").strip()
                        if explicit_ngo_phone:
                            break
        if explicit_ngo_phone:
            data["acceptedByPhone"] = explicit_ngo_phone
            data["ngoPhone"] = explicit_ngo_phone

    existing = str(data.get("acceptedByAddress") or "").strip()
    if existing:
        return data

    req_id = data.get("ngoRequestId")
    if req_id is not None:
        try:
            resolved = req_by_id.get(int(req_id))
            if resolved:
                data["acceptedByAddress"] = resolved
                return data
        except (TypeError, ValueError):
            pass

    for candidate in (data.get("acceptedBy"), data.get("targetNgo")):
        key = str(candidate or "").strip().lower()
        if key and key in addr_by_name:
            data["acceptedByAddress"] = addr_by_name[key]
            return data

    data["acceptedByAddress"] = ""
    return data


def _load_ngo_address_lookup() -> tuple[dict[int, str], dict[str, str], dict[str, Any]]:
    if is_supabase_configured():
        reqs = sb_select_rows(
            "ngo_requests",
            {"select": "id,ngoName,location,contactPhone", "order": "createdAt.desc"},
        )
        users = sb_select_rows(
            "users",
            {"select": "email,phone,name,city,role,roleDetails"},
        )
        return _build_ngo_address_lookup_from_rows(reqs, users)

    with _connect() as conn:
        reqs = [
            dict(r)
            for r in conn.execute(
                "SELECT id, ngoName, location, contactPhone FROM ngo_requests ORDER BY createdAt DESC"
            ).fetchall()
        ]
        users = [
            dict(r)
            for r in conn.execute(
                "SELECT email, phone, name, city, role, roleDetails FROM users"
            ).fetchall()
        ]
    return _build_ngo_address_lookup_from_rows(reqs, users)


# ---------------- SHARED SETTINGS / OWNERSHIP / DISMISSAL STORE ----------------

_OWNERSHIP_KEY = "replate_ownership_v1"
_DISMISSED_KEY = "replate_dismissed_v1"
_READ_NOTIFS_KEY = "replate_read_notifs_v1"
_DISMISSED_NGO_REQS_KEY = "replate_dismissed_ngo_reqs_v1"
_ARCHIVED_DONATIONS_KEY = "replate_archived_donations_v1"
_ARCHIVED_NGO_DONATIONS_KEY = "replate_archived_ngo_donations_v1"
_CAPACITIES_KEY = "replate_ngo_capacities_v1"
_VERIFICATIONS_KEY = "replate_email_verifications_v1"

_DONATION_OWNER_KEYS = (
    "donorEmail",
    "donorUid",
    "donorPhone",
    "acceptedByEmail",
    "acceptedByUid",
    "acceptedByPhone",
    "ngoPhone",
    "targetNgoEmail",
    "volunteerEmail",
    "volunteerUid",
    "volunteerName",
    "volunteerPhone",
    "rejectedByEmail",
    "rejectedByUid",
)

_NGO_REQ_OWNER_KEYS = (
    "ngoEmail",
    "ngoUid",
    "acceptedByDonorEmail",
    "acceptedByDonorUid",
)


def _get_json_setting(key: str, default: Any) -> Any:
    raw = None
    if is_supabase_configured():
        rows = sb_select_rows("settings", {"select": "value", "key": f"eq.{key}"})
        if rows:
            raw = rows[0].get("value")
    else:
        with _connect() as conn:
            row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
            if row:
                raw = row["value"]

    if not raw:
        return json.loads(json.dumps(default))
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, type(default)) else json.loads(json.dumps(default))
    except (json.JSONDecodeError, TypeError):
        return json.loads(json.dumps(default))


def _set_json_setting(key: str, value: Any) -> None:
    serialized = json.dumps(value)
    if is_supabase_configured():
        sb_upsert_row("settings", {"key": key, "value": serialized}, on_conflict="key")
    else:
        with _connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                (key, serialized),
            )


def _load_ownership() -> dict[str, dict[str, dict[str, Any]]]:
    data = _get_json_setting(_OWNERSHIP_KEY, {})
    return {
        "donations": data.get("donations") if isinstance(data.get("donations"), dict) else {},
        "ngo_requests": data.get("ngo_requests") if isinstance(data.get("ngo_requests"), dict) else {},
        "notifications": data.get("notifications") if isinstance(data.get("notifications"), dict) else {},
    }


def _set_owner_meta(section: str, record_id: Any, updates: dict[str, Any]) -> dict[str, Any]:
    clean = {k: str(v).strip() for k, v in updates.items() if v is not None and str(v).strip() != ""}
    data = _load_ownership()
    sid = str(record_id)
    merged = {**data[section].get(sid, {}), **clean}
    if merged:
        data[section][sid] = merged
        _set_json_setting(_OWNERSHIP_KEY, data)
    return merged


def _delete_owner_meta(section: str, record_id: Any) -> None:
    data = _load_ownership()
    sid = str(record_id)
    if sid in data[section]:
        del data[section][sid]
        _set_json_setting(_OWNERSHIP_KEY, data)


def _merge_owner_meta(section: str, item: dict[str, Any], ownership: dict[str, Any]) -> dict[str, Any]:
    meta = ownership.get(section, {}).get(str(item.get("id")), {})
    if not meta:
        return item
    out = {**item}
    for k, v in meta.items():
        if not out.get(k):
            out[k] = v
    return out


# ---------------- NOTIFICATIONS ----------------

def create_notification(
    target_role: str,
    title: str,
    message: str,
    donation_id: Optional[int] = None,
    notif_type: str = "info",
    target_email: str = "",
) -> dict[str, Any]:
    now_ms = int(time.time() * 1000)

    if is_supabase_configured():
        created = sb_insert_row(
            "notifications",
            {
                "targetRole": target_role,
                "title": title,
                "message": message,
                "donationId": donation_id,
                "type": notif_type,
                "isRead": False,
                "createdAt": now_ms,
            },
        )
        created["isRead"] = bool(created.get("isRead"))
    else:
        with _connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO notifications (targetRole, title, message, donationId, type, isRead, createdAt)
                VALUES (?, ?, ?, ?, ?, 0, ?)
                """,
                (target_role, title, message, donation_id, notif_type, now_ms),
            )
            row = conn.execute(
                "SELECT * FROM notifications WHERE id = ?", (cur.lastrowid,)
            ).fetchone()
        created = dict(row)
        created["isRead"] = bool(created.get("isRead"))

    clean_email = (target_email or "").strip().lower()
    if clean_email:
        _set_owner_meta("notifications", created["id"], {"targetEmail": clean_email})
        created["targetEmail"] = clean_email
    else:
        created["targetEmail"] = ""
    return created


def _load_active_item_states() -> tuple[dict[int, dict[str, Any]], dict[int, str]]:
    if is_supabase_configured():
        don_rows = sb_select_rows("donations", {"select": "id,status,rejected"})
        req_rows = sb_select_rows("ngo_requests", {"select": "id,status"})
    else:
        with _connect() as conn:
            don_rows = [dict(r) for r in conn.execute("SELECT id, status, rejected FROM donations").fetchall()]
            req_rows = [dict(r) for r in conn.execute("SELECT id, status FROM ngo_requests").fetchall()]

    don_map: dict[int, dict[str, Any]] = {}
    for d in don_rows:
        try:
            don_map[int(d["id"])] = {
                "status": str(d.get("status") or "Available"),
                "rejected": bool(d.get("rejected")),
            }
        except (TypeError, ValueError, KeyError):
            pass

    req_map: dict[int, str] = {}
    for r in req_rows:
        try:
            req_map[int(r["id"])] = str(r.get("status") or "Open")
        except (TypeError, ValueError, KeyError):
            pass

    return don_map, req_map


_OPEN_MARKETPLACE_TITLES = (
    "New Food Donation Available",
    "New Pickup Ready",
    "NGO Food Requirement Posted",
)


def _strip_otp_from_text(text: str) -> str:
    cleaned = re.sub(
        r"\s*(Share Pickup OTP|Keep Delivery OTP ready)\s*:?\s*\d{3,6}\.?",
        "",
        text or "",
        flags=re.IGNORECASE,
    ).strip()
    return cleaned or (text or "")


def list_notifications(
    role: str = "All",
    limit: int = 50,
    email: str = "",
    since: int = 0,
) -> dict[str, Any]:
    email_key = (email or "").strip().lower()
    if not email_key:
        return {"notifications": [], "unreadCount": 0}

    fetch_limit = max(limit, 200)
    if is_supabase_configured():
        params: dict[str, Any] = {
            "select": "*",
            "order": "createdAt.desc,id.desc",
            "limit": str(fetch_limit),
        }
        if role and role.lower() != "all":
            params["targetRole"] = f"eq.{role}"
        rows = sb_select_rows("notifications", params)
    else:
        with _connect() as conn:
            if not role or role.lower() == "all":
                raw_rows = conn.execute(
                    "SELECT * FROM notifications ORDER BY createdAt DESC, id DESC LIMIT ?",
                    (fetch_limit,),
                ).fetchall()
            else:
                raw_rows = conn.execute(
                    "SELECT * FROM notifications WHERE targetRole = ? ORDER BY createdAt DESC, id DESC LIMIT ?",
                    (role, fetch_limit),
                ).fetchall()
        rows = [dict(r) for r in raw_rows]

    ownership = _load_ownership()
    dismissed_map = _get_json_setting(_DISMISSED_KEY, {})
    dismissed_ids = {int(x) for x in dismissed_map.get(email_key, [])}
    read_map = _get_json_setting(_READ_NOTIFS_KEY, {})
    read_ids = {int(x) for x in read_map.get(email_key, [])}
    don_map, req_map = _load_active_item_states()

    items = []
    unread = 0
    for d in rows:
        item = _merge_owner_meta("notifications", dict(d), ownership)
        nid = int(item.get("id") or 0)
        did = item.get("donationId")
        target_role = str(item.get("targetRole") or "")
        title = str(item.get("title") or "")
        item_email = str(item.get("targetEmail") or "").strip().lower()

        # Never show Contact Us or global 'All' broadcasts in user notification bells
        if target_role.lower() == "all" or "Contact Message" in title:
            continue

        if nid in dismissed_ids:
            continue

        is_open_marketplace = (not item_email) and any(
            marker in title for marker in _OPEN_MARKETPLACE_TITLES
        )

        # Enforce strict per-email isolation for all personal donation/NGO/volunteer notifications
        if not is_open_marketplace:
            if not item_email or item_email != email_key:
                continue
        elif did is not None:
            try:
                did_int = int(did)
            except (TypeError, ValueError):
                did_int = None

            if did_int is not None:
                if target_role == "NGO" and "New Food Donation Available" in title:
                    don_info = don_map.get(did_int)
                    if not don_info or don_info["rejected"] or don_info["status"] != "Available":
                        continue
                elif target_role == "Volunteer" and "New Pickup Ready" in title:
                    don_info = don_map.get(did_int)
                    if not don_info or don_info["status"] != "Accepted":
                        continue
                elif target_role == "Donor" and "NGO Food Requirement Posted" in title:
                    if req_map.get(did_int) != "Open":
                        continue

        item["message"] = _strip_otp_from_text(str(item.get("message") or ""))
        item["isRead"] = bool(item.get("isRead")) or (nid in read_ids)

        if not item["isRead"]:
            unread += 1
        items.append(item)
        if len(items) >= limit:
            break

    return {"notifications": items, "unreadCount": unread}


def _add_read_ids(email: str, ids: list[int]) -> None:
    email_key = (email or "").strip().lower()
    if not email_key or not ids:
        return
    read_map = _get_json_setting(_READ_NOTIFS_KEY, {})
    existing = list(read_map.get(email_key, []))
    seen = set(existing)
    for nid in ids:
        if nid not in seen:
            existing.append(nid)
            seen.add(nid)
    read_map[email_key] = existing[-500:]
    _set_json_setting(_READ_NOTIFS_KEY, read_map)


def mark_notification_read(notif_id: int, email: str = "") -> bool:
    email_key = (email or "").strip().lower()
    if email_key:
        _add_read_ids(email_key, [int(notif_id)])
        ownership = _load_ownership()
        meta_email = str(
            ownership.get("notifications", {}).get(str(notif_id), {}).get("targetEmail") or ""
        ).strip().lower()
        # Do not mutate global DB isRead for shared marketplace alerts owned by other accounts
        if not meta_email or meta_email != email_key:
            return True

    if is_supabase_configured():
        rows = sb_patch_rows("notifications", {"id": f"eq.{notif_id}"}, {"isRead": True})
        return len(rows) > 0 or bool(email_key)

    with _connect() as conn:
        cur = conn.execute(
            "UPDATE notifications SET isRead = 1 WHERE id = ?", (notif_id,)
        )
        return cur.rowcount > 0 or bool(email_key)


def mark_all_notifications_read(role: str = "All", email: str = "") -> int:
    email_key = (email or "").strip().lower()
    if email_key:
        visible = list_notifications(role=role, limit=500, email=email_key).get("notifications", [])
        ids_to_mark = [int(n["id"]) for n in visible if n.get("id") is not None]
        _add_read_ids(email_key, ids_to_mark)
        ownership = _load_ownership()
        for nid in ids_to_mark:
            meta_email = str(
                ownership.get("notifications", {}).get(str(nid), {}).get("targetEmail") or ""
            ).strip().lower()
            if meta_email == email_key:
                if is_supabase_configured():
                    sb_patch_rows("notifications", {"id": f"eq.{nid}"}, {"isRead": True})
                else:
                    with _connect() as conn:
                        conn.execute("UPDATE notifications SET isRead = 1 WHERE id = ?", (nid,))
        return len(ids_to_mark)

    if is_supabase_configured():
        filters = {"isRead": "eq.false"}
        if role and role.lower() != "all":
            filters["targetRole"] = f"eq.{role}"
        rows = sb_patch_rows("notifications", filters, {"isRead": True})
        return len(rows)

    with _connect() as conn:
        if not role or role.lower() == "all":
            cur = conn.execute("UPDATE notifications SET isRead = 1 WHERE isRead = 0")
        else:
            cur = conn.execute(
                "UPDATE notifications SET isRead = 1 WHERE isRead = 0 AND targetRole = ?",
                (role,),
            )
        return cur.rowcount


def _add_dismissed_ids(email: str, ids: list[int]) -> None:
    email_key = (email or "").strip().lower()
    if not email_key or not ids:
        return
    dismissed_map = _get_json_setting(_DISMISSED_KEY, {})
    existing = list(dismissed_map.get(email_key, []))
    seen = set(existing)
    for nid in ids:
        if nid not in seen:
            existing.append(nid)
            seen.add(nid)
    dismissed_map[email_key] = existing[-500:]
    _set_json_setting(_DISMISSED_KEY, dismissed_map)


def delete_notification(notif_id: int, email: str = "") -> bool:
    email_key = (email or "").strip().lower()
    if email_key:
        _add_dismissed_ids(email_key, [int(notif_id)])
        ownership = _load_ownership()
        meta_email = str(
            ownership.get("notifications", {}).get(str(notif_id), {}).get("targetEmail") or ""
        ).strip().lower()
        # Keep shared broadcast alerts in DB for other users while permanently hiding for this user
        if not meta_email:
            return True
        if meta_email != email_key:
            return True

    _delete_owner_meta("notifications", notif_id)
    if is_supabase_configured():
        deleted = sb_delete_rows("notifications", {"id": f"eq.{notif_id}"}) > 0
        return deleted or bool(email_key)

    with _connect() as conn:
        cur = conn.execute("DELETE FROM notifications WHERE id = ?", (notif_id,))
        return cur.rowcount > 0 or bool(email_key)


def clear_notifications(role: str = "All", email: str = "") -> int:
    email_key = (email or "").strip().lower()
    if email_key:
        visible = list_notifications(role=role, limit=200, email=email_key).get("notifications", [])
        ids_to_dismiss = [int(n["id"]) for n in visible if n.get("id") is not None]
        _add_dismissed_ids(email_key, ids_to_dismiss)
        ownership = _load_ownership()
        for n in visible:
            nid = int(n["id"])
            meta_email = str(
                ownership.get("notifications", {}).get(str(nid), {}).get("targetEmail") or ""
            ).strip().lower()
            if meta_email == email_key:
                _delete_owner_meta("notifications", nid)
                if is_supabase_configured():
                    sb_delete_rows("notifications", {"id": f"eq.{nid}"})
                else:
                    with _connect() as conn:
                        conn.execute("DELETE FROM notifications WHERE id = ?", (nid,))
        return len(ids_to_dismiss)

    if is_supabase_configured():
        if not role or role.lower() == "all":
            return sb_delete_rows("notifications", {"id": "gte.0"})
        return sb_delete_rows("notifications", {"targetRole": f'in.("{role}","All")'})

    with _connect() as conn:
        if not role or role.lower() == "all":
            cur = conn.execute("DELETE FROM notifications")
        else:
            cur = conn.execute(
                "DELETE FROM notifications WHERE targetRole IN (?, 'All')",
                (role,),
            )
        return cur.rowcount


# ---------------- SHARED NOTIFICATION TRIGGERS ----------------

def _resolve_volunteer_name(updated: dict[str, Any]) -> str:
    explicit = str(updated.get("volunteerName") or "").strip()
    if explicit:
        return explicit
    vol_email = str(updated.get("volunteerEmail") or "").strip().lower()
    if vol_email:
        for u in list_users():
            if str(u.get("email") or "").strip().lower() == vol_email:
                found = str(u.get("name") or "").strip()
                if found:
                    return found
        return vol_email.split("@")[0]
    return "RE:PLATE Volunteer"


def _resolve_role_email(updated: dict[str, Any], role: str) -> str:
    if role == "Donor":
        direct = str(updated.get("donorEmail") or "").strip().lower()
        if direct:
            return direct
        org_key = str(updated.get("donorOrg") or "").strip().lower()
        if org_key:
            for u in list_users():
                if str(u.get("role") or "").strip().lower() != "donor":
                    continue
                rd = u.get("roleDetails") or {}
                candidates = {
                    str(u.get("name") or "").strip().lower(),
                    str(rd.get("organizationName") or "").strip().lower(),
                }
                if org_key in candidates and u.get("email"):
                    return str(u["email"]).strip().lower()
        return ""

    direct = str(updated.get("acceptedByEmail") or updated.get("targetNgoEmail") or "").strip().lower()
    if direct:
        return direct
    ngo_key = str(updated.get("acceptedBy") or updated.get("targetNgo") or "").strip().lower()
    if ngo_key:
        for u in list_users():
            if str(u.get("role") or "").strip().lower() != "ngo":
                continue
            rd = u.get("roleDetails") or {}
            candidates = {
                str(u.get("name") or "").strip().lower(),
                str(rd.get("ngoName") or "").strip().lower(),
            }
            if ngo_key in candidates and u.get("email"):
                return str(u["email"]).strip().lower()
    return ""


def _emit_donation_notifications(
    donation_id: int,
    prev_status: Optional[str],
    prev_rejected: bool,
    updated: dict[str, Any],
    prev_target_ngo: str = "",
    prev_target_email: str = "",
) -> None:
    donor_email = _resolve_role_email(updated, "Donor")
    ngo_email = _resolve_role_email(updated, "NGO")

    new_status = updated.get("status")
    food = updated.get("foodName", "Food donation")
    qty = updated.get("quantity", 0)
    loc = updated.get("location", "")
    ngo_name = updated.get("acceptedBy") or "Partner NGO"
    ngo_addr = updated.get("acceptedByAddress") or ""

    new_target_ngo = str(updated.get("targetNgo") or "").strip()
    new_target_email = str(updated.get("targetNgoEmail") or "").strip().lower()
    if (
        new_status == "Available"
        and not updated.get("rejected")
        and (new_target_ngo or new_target_email)
        and (
            new_target_ngo.lower() != (prev_target_ngo or "").strip().lower()
            or (new_target_email and new_target_email != (prev_target_email or "").strip().lower())
        )
    ):
        donor_org = str(updated.get("donorOrg") or "A Donor").strip()
        dietary = str(updated.get("dietary") or "Vegetarian").strip()
        resolved_target_email = new_target_email or ngo_email
        if resolved_target_email:
            create_notification(
                target_role="NGO",
                title="🍱 Direct Food Offer from Donor",
                message=f"{donor_org} offered {food} ({qty} plates · {dietary}) at {loc} for your request! Review & Accept below.",
                donation_id=donation_id,
                notif_type="urgent",
                target_email=resolved_target_email,
            )

    if new_status != prev_status:

        if new_status == "Accepted":
            create_notification(
                target_role="Donor",
                title="🏛️ NGO Accepted Your Donation",
                message=f"{ngo_name} accepted {food} ({qty} plates). Waiting for volunteer pickup.",
                donation_id=donation_id,
                notif_type="accepted",
                target_email=donor_email,
            )
            delivery_note = f"{ngo_name} ({ngo_addr})" if ngo_addr else ngo_name
            create_notification(
                target_role="Volunteer",
                title="🚴 New Pickup Ready",
                message=f"Pickup {food} ({qty} plates) from {loc} → Deliver to {delivery_note}.",
                donation_id=donation_id,
                notif_type="urgent",
            )
        elif new_status == "Assigned":
            vol_name = _resolve_volunteer_name(updated)
            pickup_otp = str(updated.get("pickupOTP") or "").strip()
            create_notification(
                target_role="Donor",
                title="🚴 Volunteer Assigned for Pickup",
                message=f"Volunteer {vol_name} accepted pickup for your {food} ({qty} plates) and is on the way to {ngo_name}.",
                donation_id=donation_id,
                notif_type="assigned",
                target_email=donor_email,
            )
            if donor_email and pickup_otp:
                send_otp_email_async(
                    otp_kind="pickup",
                    otp_code=pickup_otp,
                    recipient_email=donor_email,
                    recipient_name=str(updated.get("donorOrg") or "RE:PLATE Donor"),
                    volunteer_name=vol_name,
                    food_name=food,
                    quantity=qty,
                    location=loc,
                    ngo_name=ngo_name,
                )
            create_notification(
                target_role="NGO",
                title="🚚 Volunteer Assigned",
                message=f"Volunteer {vol_name} confirmed pickup and is coming to pick up & deliver {food} ({qty} plates) to your NGO.",
                donation_id=donation_id,
                notif_type="assigned",
                target_email=ngo_email,
            )
        elif new_status == "Picked Up":
            vol_name = _resolve_volunteer_name(updated)
            delivery_otp = str(updated.get("deliveryOTP") or "").strip()
            create_notification(
                target_role="Donor",
                title="📦 Food Picked Up",
                message=f"{food} ({qty} plates) was picked up by Volunteer {vol_name} and is heading to {ngo_name}.",
                donation_id=donation_id,
                notif_type="picked_up",
                target_email=donor_email,
            )
            create_notification(
                target_role="NGO",
                title="📦 Food En Route to Your NGO",
                message=f"{food} ({qty} plates) picked up by Volunteer {vol_name} and is on the way to {ngo_name}.",
                donation_id=donation_id,
                notif_type="picked_up",
                target_email=ngo_email,
            )
            if ngo_email and delivery_otp:
                send_otp_email_async(
                    otp_kind="delivery",
                    otp_code=delivery_otp,
                    recipient_email=ngo_email,
                    recipient_name=ngo_name,
                    volunteer_name=vol_name,
                    food_name=food,
                    quantity=qty,
                    location=ngo_addr or loc,
                    ngo_name=ngo_name,
                )
        elif new_status == "Delivered":
            vol_name = _resolve_volunteer_name(updated)
            create_notification(
                target_role="Donor",
                title="✅ Food Delivered Successfully",
                message=f"{qty} plates of {food} reached {ngo_name} via Volunteer {vol_name}!",
                donation_id=donation_id,
                notif_type="delivered",
                target_email=donor_email,
            )
            create_notification(
                target_role="NGO",
                title="✅ Delivery Verified",
                message=f"{food} ({qty} plates) delivered by Volunteer {vol_name}.",
                donation_id=donation_id,
                notif_type="delivered",
                target_email=ngo_email,
            )
            req_id = updated.get("ngoRequestId")
            if req_id is not None:
                try:
                    update_ngo_request(int(req_id), {"status": "Delivered"})
                except (TypeError, ValueError):
                    pass

    if not prev_rejected and updated.get("rejected"):
        create_notification(
            target_role="Donor",
            title="❌ NGO Declined Food Offer",
            message=f"{updated.get('foodName', 'Your food offer')} ({updated.get('quantity', 0)} plates) was declined by the NGO.",
            donation_id=donation_id,
            notif_type="info",
            target_email=donor_email,
        )


def _emit_ngo_request_notifications(
    req_id: int,
    prev_status: Optional[str],
    updated: dict[str, Any],
) -> None:
    if updated.get("status") == prev_status:
        return

    ngo_email = str(updated.get("ngoEmail") or "").strip().lower()
    donor_email = str(updated.get("acceptedByDonorEmail") or "").strip().lower()
    status = updated.get("status")
    donor_name = updated.get("acceptedByDonor") or "A Donor"
    if status == "Donor Accepted":
        create_notification(
            target_role="NGO",
            title="🤝 Donor Accepted Your Food Request",
            message=f"{donor_name} accepted your request for {updated['quantity']} plates ({updated['dietary']}).",
            donation_id=req_id,
            notif_type="accepted",
            target_email=ngo_email,
        )
    elif status == "Donor Declined":
        create_notification(
            target_role="NGO",
            title="❌ Donor Declined Request",
            message=f"{donor_name} declined your request for {updated['quantity']} plates.",
            donation_id=req_id,
            notif_type="info",
            target_email=ngo_email,
        )
    elif status == "Food Offer Sent":
        create_notification(
            target_role="NGO",
            title="🍱 Food Offer Received from Donor",
            message=f"{donor_name} sent a food offer for your {updated['quantity']} plates request! Review & Accept below.",
            donation_id=req_id,
            notif_type="urgent",
            target_email=ngo_email,
        )
    elif status == "NGO Confirmed":
        ngo_name = updated.get("ngoName") or "Partner NGO"
        create_notification(
            target_role="Donor",
            title="✅ NGO Confirmed Your Commitment",
            message=f"{ngo_name} confirmed your food offer for {updated['quantity']} plates! Please publish/pack for pickup.",
            donation_id=req_id,
            notif_type="accepted",
            target_email=donor_email,
        )


# ---------------- DONATIONS ----------------

def list_donations() -> list[dict[str, Any]]:
    if is_supabase_configured():
        rows = sb_select_rows(
            "donations",
            {"select": "*", "order": "createdAt.desc,id.desc"},
        )
    else:
        with _connect() as conn:
            rows = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM donations ORDER BY createdAt DESC, id DESC"
                ).fetchall()
            ]
    req_by_id, addr_by_name, vol_by_email = _load_ngo_address_lookup()
    ownership = _load_ownership()
    return [
        _resolve_ngo_address(
            _merge_owner_meta("donations", _normalize_donation(r), ownership),
            req_by_id,
            addr_by_name,
            vol_by_email,
        )
        for r in rows
    ]


def create_donation(payload: dict[str, Any]) -> dict[str, Any]:
    now_ms = int(time.time() * 1000)
    donation_id = int(payload.get("id") or now_ms)
    item = {
        "id": donation_id,
        "foodName": str(payload.get("foodName", "")).strip(),
        "quantity": int(payload.get("quantity", 1)),
        "category": str(payload.get("category", "Cooked Food")),
        "dietary": str(payload.get("dietary", "Vegetarian")),
        "storage": str(payload.get("storage", "Hot Box / Insulated")),
        "donorOrg": str(payload.get("donorOrg", "")),
        "notes": str(payload.get("notes", "")),
        "location": str(payload.get("location", "")).strip(),
        "cookingTime": str(payload.get("cookingTime", "")),
        "pickupDeadline": str(payload.get("pickupDeadline", "")),
        "photoURL": str(payload.get("photoURL", "")),
        "status": str(payload.get("status", "Available")),
        "pickupOTP": str(payload.get("pickupOTP") or _make_otp()),
        "deliveryOTP": str(payload.get("deliveryOTP") or _make_otp()),
        "rejected": bool(payload.get("rejected")),
        "acceptedAt": payload.get("acceptedAt"),
        "acceptedBy": payload.get("acceptedBy"),
        "acceptedByAddress": str(payload.get("acceptedByAddress") or "").strip(),
        "volunteer": bool(payload.get("volunteer")),
        "proofPhoto": payload.get("proofPhoto"),
        "deliveredAt": payload.get("deliveredAt"),
        "aiEstimatedPlates": payload.get("aiEstimatedPlates"),
        "aiCorrected": bool(payload.get("aiCorrected")),
        "aiProvider": payload.get("aiProvider"),
        "targetNgo": str(payload.get("targetNgo") or ""),
        "ngoRequestId": payload.get("ngoRequestId"),
        "createdAt": int(payload.get("createdAt") or now_ms),
    }

    if is_supabase_configured():
        raw = sb_upsert_row("donations", item, on_conflict="id")
    else:
        sqlite_item = {
            **item,
            "rejected": 1 if item["rejected"] else 0,
            "volunteer": 1 if item["volunteer"] else 0,
            "aiCorrected": 1 if item["aiCorrected"] else 0,
        }
        with _connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO donations (
                    id, foodName, quantity, category, dietary, storage, donorOrg, notes,
                    location, cookingTime, pickupDeadline, photoURL, status,
                    pickupOTP, deliveryOTP, rejected, acceptedAt, acceptedBy, acceptedByAddress,
                    volunteer, proofPhoto, deliveredAt, aiEstimatedPlates,
                    aiCorrected, aiProvider, targetNgo, ngoRequestId, createdAt
                ) VALUES (
                    :id, :foodName, :quantity, :category, :dietary, :storage, :donorOrg, :notes,
                    :location, :cookingTime, :pickupDeadline, :photoURL, :status,
                    :pickupOTP, :deliveryOTP, :rejected, :acceptedAt, :acceptedBy, :acceptedByAddress,
                    :volunteer, :proofPhoto, :deliveredAt, :aiEstimatedPlates,
                    :aiCorrected, :aiProvider, :targetNgo, :ngoRequestId, :createdAt
                )
                """,
                sqlite_item,
            )
            row = conn.execute(
                "SELECT * FROM donations WHERE id = ?", (donation_id,)
            ).fetchone()
        raw = dict(row)

    owner_updates = {k: payload.get(k) for k in _DONATION_OWNER_KEYS if payload.get(k)}
    if owner_updates:
        _set_owner_meta("donations", donation_id, owner_updates)

    req_by_id, addr_by_name, vol_by_email = _load_ngo_address_lookup()
    ownership = _load_ownership()
    created = _resolve_ngo_address(
        _merge_owner_meta("donations", _normalize_donation(raw), ownership),
        req_by_id,
        addr_by_name,
        vol_by_email,
    )
    target_ngo_email = str(created.get("targetNgoEmail") or "").strip().lower()
    donor_email = str(created.get("donorEmail") or "").strip().lower()
    if donor_email:
        create_notification(
            target_role="Donor",
            title="🍱 Food Donation Published",
            message=f"You donated {created['foodName']} ({created['quantity']} plates) from {created['location']}.",
            donation_id=created["id"],
            notif_type="info",
            target_email=donor_email,
        )
    create_notification(
        target_role="NGO",
        title="🍱 New Food Donation Available",
        message=f"{created['foodName']} ({created['quantity']} plates) listed at {created['location']}.",
        donation_id=created["id"],
        notif_type="urgent",
        target_email=target_ngo_email,
    )
    return created


def update_donation(donation_id: int, changes: dict[str, Any]) -> Optional[dict[str, Any]]:
    allowed = {
        "foodName",
        "quantity",
        "category",
        "dietary",
        "storage",
        "donorOrg",
        "notes",
        "location",
        "cookingTime",
        "pickupDeadline",
        "photoURL",
        "status",
        "rejected",
        "acceptedAt",
        "acceptedBy",
        "acceptedByAddress",
        "targetNgo",
        "ngoRequestId",
        "volunteer",
        "proofPhoto",
        "deliveredAt",
    }

    owner_updates = {k: changes.get(k) for k in _DONATION_OWNER_KEYS if k in changes}
    prev_ownership = _load_ownership()
    prev_meta_entry = prev_ownership.get("donations", {}).get(str(donation_id), {})
    prev_target_email = str(prev_meta_entry.get("targetNgoEmail") or "").strip().lower()

    if is_supabase_configured():
        filtered = {}
        for k, v in changes.items():
            if k not in allowed:
                continue
            filtered[k] = bool(v) if k in {"rejected", "volunteer"} else v

        prev_rows = sb_select_rows("donations", {"select": "*", "id": f"eq.{donation_id}"})
        if not prev_rows:
            return None
        prev_row = prev_rows[0]
        if not filtered:
            raw = prev_row
        else:
            updated_rows = sb_patch_rows("donations", {"id": f"eq.{donation_id}"}, filtered)
            if not updated_rows:
                return None
            raw = updated_rows[0]
    else:
        filtered = {}
        for k, v in changes.items():
            if k not in allowed:
                continue
            filtered[k] = (1 if v else 0) if k in {"rejected", "volunteer"} else v

        if not filtered and not owner_updates:
            with _connect() as conn:
                row = conn.execute(
                    "SELECT * FROM donations WHERE id = ?", (donation_id,)
                ).fetchone()
            if not row:
                return None
            req_by_id, addr_by_name, vol_by_email = _load_ngo_address_lookup()
            return _resolve_ngo_address(
                _merge_owner_meta("donations", _normalize_donation(dict(row)), _load_ownership()),
                req_by_id,
                addr_by_name,
                vol_by_email,
            )

        with _connect() as conn:
            prev_sqlite = conn.execute(
                "SELECT * FROM donations WHERE id = ?", (donation_id,)
            ).fetchone()
            if filtered:
                assignments = ", ".join(f"{col} = :{col}" for col in filtered)
                filtered["donation_id"] = donation_id
                conn.execute(
                    f"UPDATE donations SET {assignments} WHERE id = :donation_id",
                    filtered,
                )
            row = conn.execute(
                "SELECT * FROM donations WHERE id = ?", (donation_id,)
            ).fetchone()
        if not row:
            return None
        prev_row = dict(prev_sqlite) if prev_sqlite else {}
        raw = dict(row)

    if owner_updates:
        # Handle clearing volunteer ownership if volunteer cancelled pickup
        data = _load_ownership()
        sid = str(donation_id)
        entry = dict(data["donations"].get(sid, {}))
        for k, v in owner_updates.items():
            if v in (None, "", False):
                entry.pop(k, None)
            else:
                entry[k] = str(v).strip()
        data["donations"][sid] = entry
        _set_json_setting(_OWNERSHIP_KEY, data)

    req_by_id, addr_by_name, vol_by_email = _load_ngo_address_lookup()
    ownership = _load_ownership()
    updated = _resolve_ngo_address(
        _merge_owner_meta("donations", _normalize_donation(raw), ownership),
        req_by_id,
        addr_by_name,
        vol_by_email,
    )
    _emit_donation_notifications(
        donation_id=donation_id,
        prev_status=prev_row.get("status"),
        prev_rejected=bool(prev_row.get("rejected")),
        updated=updated,
        prev_target_ngo=str(prev_row.get("targetNgo") or ""),
        prev_target_email=prev_target_email,
    )
    return updated


def delete_donation(donation_id: int) -> bool:
    _delete_owner_meta("donations", donation_id)
    if is_supabase_configured():
        return sb_delete_rows("donations", {"id": f"eq.{donation_id}"}) > 0

    with _connect() as conn:
        cur = conn.execute("DELETE FROM donations WHERE id = ?", (donation_id,))
        return cur.rowcount > 0


# ---------------- SETTINGS & USERS ----------------

def get_capacity(email: str = "") -> int:
    email_key = (email or "").strip().lower()
    if email_key:
        caps = _get_json_setting(_CAPACITIES_KEY, {})
        if email_key in caps:
            try:
                return max(0, int(caps[email_key]))
            except (ValueError, TypeError):
                return DEFAULT_CAPACITY
        return DEFAULT_CAPACITY

    if is_supabase_configured():
        rows = sb_select_rows("settings", {"select": "value", "key": "eq.ngo_capacity"})
        if not rows:
            return DEFAULT_CAPACITY
        try:
            return max(0, int(rows[0]["value"]))
        except (ValueError, KeyError, TypeError):
            return DEFAULT_CAPACITY

    with _connect() as conn:
        row = conn.execute(
            "SELECT value FROM settings WHERE key = 'ngo_capacity'"
        ).fetchone()
    if not row:
        return DEFAULT_CAPACITY
    try:
        return max(0, int(row["value"]))
    except ValueError:
        return DEFAULT_CAPACITY


def set_capacity(value: int, email: str = "") -> int:
    cap = max(0, int(value))
    email_key = (email or "").strip().lower()
    if email_key:
        caps = _get_json_setting(_CAPACITIES_KEY, {})
        caps[email_key] = cap
        _set_json_setting(_CAPACITIES_KEY, caps)
        return cap

    if is_supabase_configured():
        sb_upsert_row("settings", {"key": "ngo_capacity", "value": str(cap)}, on_conflict="key")
        return cap

    with _connect() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('ngo_capacity', ?)",
            (str(cap),),
        )
    return cap


def upsert_user(user: dict[str, Any]) -> dict[str, Any]:
    uid = str(user.get("uid") or "").strip()
    if not uid:
        raise ValueError("uid is required")

    role_details = user.get("roleDetails") or {}
    if isinstance(role_details, str):
        try:
            role_details = json.loads(role_details or "{}")
        except json.JSONDecodeError:
            role_details = {}

    if is_supabase_configured():
        raw = sb_upsert_row(
            "users",
            {
                "uid": uid,
                "name": str(user.get("name", "RE:PLATE User")),
                "email": str(user.get("email", "")),
                "phone": str(user.get("phone", "")),
                "city": str(user.get("city", "")),
                "role": str(user.get("role", "Donor")),
                "roleDetails": role_details,
                "createdAt": str(user.get("createdAt") or ""),
            },
            on_conflict="uid",
        )
        return _normalize_user(raw)

    record = {
        "uid": uid,
        "name": str(user.get("name", "RE:PLATE User")),
        "email": str(user.get("email", "")),
        "phone": str(user.get("phone", "")),
        "city": str(user.get("city", "")),
        "role": str(user.get("role", "Donor")),
        "roleDetails": json.dumps(role_details),
        "createdAt": str(user.get("createdAt") or ""),
    }

    with _connect() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO users (uid, name, email, phone, city, role, roleDetails, createdAt)
            VALUES (:uid, :name, :email, :phone, :city, :role, :roleDetails, :createdAt)
            """,
            record,
        )
        row = conn.execute("SELECT * FROM users WHERE uid = ?", (uid,)).fetchone()
    return _normalize_user(dict(row))


def list_users() -> list[dict[str, Any]]:
    if is_supabase_configured():
        rows = sb_select_rows("users", {"select": "*", "order": "createdAt.desc"})
        return [_normalize_user(r) for r in rows]

    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM users ORDER BY createdAt DESC"
        ).fetchall()
    return [_normalize_user(dict(r)) for r in rows]


def compute_impact() -> dict[str, Any]:
    donations = list_donations()
    delivered = [d for d in donations if d.get("status") == "Delivered"]
    picked_up = [d for d in donations if d.get("status") in {"Picked Up", "Delivered"}]

    meals_rescued = sum(int(d.get("quantity") or 0) for d in delivered)
    food_weight_kg = round(meals_rescued * 0.35, 2)
    co2e_avoided_kg = round(food_weight_kg * 2.5, 2)

    return {
        "totalDonations": len(donations),
        "mealsRescued": meals_rescued,
        "foodWeightKg": food_weight_kg,
        "foodWasteDivertedKg": food_weight_kg,
        "successfulPickups": len(picked_up),
        "successfulDeliveries": len(delivered),
        "co2eAvoidedKg": co2e_avoided_kg,
        "pilotTargets": {
            "mealsTarget30Days": 1000,
            "wasteDivertedTargetKg": 350,
            "listingToPickupMinutesTarget": 60,
        },
        "assumptions": {
            "kgPerMeal": 0.35,
            "co2eKgPerKgFood": 2.5,
            "note": "Calculated from actual Delivered donations using standard food-rescue conversion factors.",
        },
    }


# ---------------- NGO FOOD REQUESTS ----------------

def _append_email_setting_ids(setting_key: str, email: str, ids: list[int]) -> list[int]:
    email_key = (email or "").strip().lower()
    if not email_key or not ids:
        return []
    id_map = _get_json_setting(setting_key, {})
    existing = list(id_map.get(email_key, []))
    seen = {int(x) for x in existing}
    for item_id in ids:
        nid = int(item_id)
        if nid not in seen:
            existing.append(nid)
            seen.add(nid)
    id_map[email_key] = existing[-500:]
    _set_json_setting(setting_key, id_map)
    return id_map[email_key]


def _get_email_setting_ids(setting_key: str, email: str) -> list[int]:
    email_key = (email or "").strip().lower()
    if not email_key:
        return []
    id_map = _get_json_setting(setting_key, {})
    raw = id_map.get(email_key, [])
    return [int(x) for x in raw] if isinstance(raw, list) else []


def archive_donation_for_donor(donation_id: int, email: str = "") -> bool:
    email_key = (email or "").strip().lower()
    if not email_key:
        return False
    _append_email_setting_ids(_ARCHIVED_DONATIONS_KEY, email_key, [int(donation_id)])
    return True


def get_archived_donation_ids(email: str = "") -> list[int]:
    return _get_email_setting_ids(_ARCHIVED_DONATIONS_KEY, email)


def archive_donation_for_ngo(donation_id: int, email: str = "") -> bool:
    email_key = (email or "").strip().lower()
    if not email_key:
        return False
    _append_email_setting_ids(_ARCHIVED_NGO_DONATIONS_KEY, email_key, [int(donation_id)])
    return True


def get_archived_ngo_donation_ids(email: str = "") -> list[int]:
    return _get_email_setting_ids(_ARCHIVED_NGO_DONATIONS_KEY, email)


def dismiss_ngo_request(req_id: int, email: str = "") -> bool:
    email_key = (email or "").strip().lower()
    if not email_key:
        return False
    _append_email_setting_ids(_DISMISSED_NGO_REQS_KEY, email_key, [int(req_id)])
    return True


def list_ngo_requests(email: str = "") -> list[dict[str, Any]]:
    if is_supabase_configured():
        rows = sb_select_rows(
            "ngo_requests",
            {"select": "*", "order": "createdAt.desc,id.desc"},
        )
    else:
        with _connect() as conn:
            rows = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM ngo_requests ORDER BY createdAt DESC, id DESC"
                ).fetchall()
            ]
    ownership = _load_ownership()
    dismissed_ids = set(_get_email_setting_ids(_DISMISSED_NGO_REQS_KEY, email))
    items = [_merge_owner_meta("ngo_requests", r, ownership) for r in rows]
    if dismissed_ids:
        items = [r for r in items if int(r.get("id") or 0) not in dismissed_ids]
    return items


def create_ngo_request(payload: dict[str, Any]) -> dict[str, Any]:
    now_ms = int(time.time() * 1000)
    req_id = int(payload.get("id") or now_ms)
    record = {
        "id": req_id,
        "ngoName": str(payload.get("ngoName", "Partner NGO")).strip(),
        "quantity": max(1, int(payload.get("quantity", 1))),
        "category": str(payload.get("category", "Cooked Food")),
        "dietary": str(payload.get("dietary", "Vegetarian")),
        "location": str(payload.get("location", "")).strip(),
        "neededBy": str(payload.get("neededBy", "")),
        "contactPhone": str(payload.get("contactPhone", "")).strip(),
        "notes": str(payload.get("notes", "")).strip(),
        "status": str(payload.get("status", "Open")),
        "acceptedByDonor": payload.get("acceptedByDonor"),
        "acceptedAt": payload.get("acceptedAt"),
        "createdAt": int(payload.get("createdAt") or now_ms),
    }

    if is_supabase_configured():
        created = sb_upsert_row("ngo_requests", record, on_conflict="id")
    else:
        with _connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO ngo_requests (
                    id, ngoName, quantity, category, dietary, location, neededBy,
                    contactPhone, notes, status, acceptedByDonor, acceptedAt, createdAt
                ) VALUES (
                    :id, :ngoName, :quantity, :category, :dietary, :location, :neededBy,
                    :contactPhone, :notes, :status, :acceptedByDonor, :acceptedAt, :createdAt
                )
                """,
                record,
            )
            row = conn.execute("SELECT * FROM ngo_requests WHERE id = ?", (req_id,)).fetchone()
        created = dict(row)

    owner_updates = {k: payload.get(k) for k in _NGO_REQ_OWNER_KEYS if payload.get(k)}
    if owner_updates:
        _set_owner_meta("ngo_requests", req_id, owner_updates)
    created = _merge_owner_meta("ngo_requests", created, _load_ownership())

    create_notification(
        target_role="Donor",
        title="🏛️ NGO Food Requirement Posted",
        message=f"{created['ngoName']} needs {created['quantity']} plates ({created['dietary']} · {created['category']}) at {created['location']}.",
        donation_id=req_id,
        notif_type="urgent",
    )
    return created


def update_ngo_request(req_id: int, changes: dict[str, Any]) -> Optional[dict[str, Any]]:
    allowed = {
        "ngoName",
        "quantity",
        "category",
        "dietary",
        "location",
        "neededBy",
        "contactPhone",
        "notes",
        "status",
        "acceptedByDonor",
        "acceptedAt",
    }
    filtered = {k: v for k, v in changes.items() if k in allowed}
    owner_updates = {k: changes.get(k) for k in _NGO_REQ_OWNER_KEYS if k in changes}

    if is_supabase_configured():
        prev_rows = sb_select_rows("ngo_requests", {"select": "*", "id": f"eq.{req_id}"})
        if not prev_rows:
            return None
        prev_row = prev_rows[0]
        if not filtered:
            updated = prev_row
        else:
            updated_rows = sb_patch_rows("ngo_requests", {"id": f"eq.{req_id}"}, filtered)
            if not updated_rows:
                return None
            updated = updated_rows[0]
    else:
        if not filtered and not owner_updates:
            with _connect() as conn:
                row = conn.execute("SELECT * FROM ngo_requests WHERE id = ?", (req_id,)).fetchone()
            return _merge_owner_meta("ngo_requests", dict(row), _load_ownership()) if row else None

        with _connect() as conn:
            prev_sqlite = conn.execute("SELECT * FROM ngo_requests WHERE id = ?", (req_id,)).fetchone()
            if filtered:
                assignments = ", ".join(f"{col} = :{col}" for col in filtered)
                filtered["req_id"] = req_id
                conn.execute(
                    f"UPDATE ngo_requests SET {assignments} WHERE id = :req_id",
                    filtered,
                )
            row = conn.execute("SELECT * FROM ngo_requests WHERE id = ?", (req_id,)).fetchone()
        if not row:
            return None
        prev_row = dict(prev_sqlite) if prev_sqlite else {}
        updated = dict(row)

    if owner_updates:
        _set_owner_meta("ngo_requests", req_id, owner_updates)
    updated = _merge_owner_meta("ngo_requests", updated, _load_ownership())

    _emit_ngo_request_notifications(
        req_id=req_id,
        prev_status=prev_row.get("status"),
        updated=updated,
    )
    return updated


def delete_ngo_request(req_id: int) -> bool:
    _delete_owner_meta("ngo_requests", req_id)
    if is_supabase_configured():
        return sb_delete_rows("ngo_requests", {"id": f"eq.{req_id}"}) > 0

    with _connect() as conn:
        cur = conn.execute("DELETE FROM ngo_requests WHERE id = ?", (req_id,))
        return cur.rowcount > 0


# ---------------- EMAIL VERIFICATION TOKENS ----------------

_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000


def _load_verifications() -> dict[str, Any]:
    data = _get_json_setting(_VERIFICATIONS_KEY, {})
    return {
        "tokens": data.get("tokens") if isinstance(data.get("tokens"), dict) else {},
        "verifiedEmails": data.get("verifiedEmails")
        if isinstance(data.get("verifiedEmails"), dict)
        else {},
    }


def create_email_verification_token(
    email: str, name: str = "", role: str = "Donor"
) -> dict[str, Any]:
    clean_email = (email or "").strip().lower()
    if not clean_email:
        raise ValueError("Email is required.")

    now_ms = int(time.time() * 1000)
    data = _load_verifications()

    # Keep only active unexpired tokens
    active_tokens = {
        tok: rec
        for tok, rec in data["tokens"].items()
        if isinstance(rec, dict) and int(rec.get("expiresAt", 0)) > now_ms
    }

    token = secrets.token_urlsafe(32)
    record = {
        "token": token,
        "email": clean_email,
        "name": (name or clean_email.split("@")[0]).strip(),
        "role": (role or "Donor").strip(),
        "verified": False,
        "createdAt": now_ms,
        "expiresAt": now_ms + _VERIFICATION_TTL_MS,
    }
    active_tokens[token] = record
    data["tokens"] = active_tokens
    _set_json_setting(_VERIFICATIONS_KEY, data)
    return record


def verify_email_token(token: str) -> dict[str, Any]:
    clean_token = (token or "").strip()
    if not clean_token:
        return {"ok": False, "reason": "invalid"}

    now_ms = int(time.time() * 1000)
    data = _load_verifications()
    rec = data["tokens"].get(clean_token)
    if not isinstance(rec, dict):
        return {"ok": False, "reason": "invalid"}

    if int(rec.get("expiresAt", 0)) < now_ms:
        return {"ok": False, "reason": "expired"}

    clean_email = str(rec.get("email") or "").strip().lower()
    role = str(rec.get("role") or "Donor").strip()
    name = str(rec.get("name") or "").strip()

    rec["verified"] = True
    rec["verifiedAt"] = now_ms
    data["tokens"][clean_token] = rec
    data["verifiedEmails"][clean_email] = {
        "email": clean_email,
        "role": role,
        "name": name,
        "verifiedAt": now_ms,
    }
    _set_json_setting(_VERIFICATIONS_KEY, data)
    return {
        "ok": True,
        "email": clean_email,
        "name": name,
        "role": role,
    }


def is_email_verified_in_backend(email: str) -> bool:
    clean_email = (email or "").strip().lower()
    if not clean_email:
        return False
    data = _load_verifications()
    return clean_email in data["verifiedEmails"]


# ---------------- CONTACT MESSAGES ----------------

_CONTACT_MESSAGES_KEY = "replate_contact_messages_v1"


def save_contact_message(
    *, name: str, email: str, role: str, message: str
) -> dict[str, Any]:
    existing = _get_json_setting(_CONTACT_MESSAGES_KEY, [])
    entry = {
        "id": int(time.time() * 1000),
        "name": (name or "").strip(),
        "email": (email or "").strip().lower(),
        "role": (role or "general").strip(),
        "message": (message or "").strip(),
        "createdAt": int(time.time() * 1000),
    }
    updated = [entry, *(existing if isinstance(existing, list) else [])][:200]
    _set_json_setting(_CONTACT_MESSAGES_KEY, updated)
    return entry


# ---------------- DB STATUS & MIGRATION ----------------

def get_db_status() -> dict[str, Any]:
    sb = check_supabase_status()
    active = "Supabase Postgres" if sb["configured"] else "SQLite (replate.db)"
    return {
        "activeProvider": active,
        "supabase": sb,
    }


def migrate_sqlite_to_supabase() -> dict[str, Any]:
    if not is_supabase_configured():
        raise RuntimeError("Supabase URL and service role key are not configured in backend/.env.")

    status = check_supabase_status()
    if not status["tablesReady"]:
        raise RuntimeError(
            f"Supabase tables missing or unreachable: {status.get('missingTables') or status.get('error')}"
        )

    with _connect() as conn:
        donations = [_normalize_donation(dict(r)) for r in conn.execute("SELECT * FROM donations").fetchall()]
        users = [_normalize_user(dict(r)) for r in conn.execute("SELECT * FROM users").fetchall()]
        ngo_requests = [dict(r) for r in conn.execute("SELECT * FROM ngo_requests").fetchall()]
        settings = [dict(r) for r in conn.execute("SELECT * FROM settings").fetchall()]

        existing_notifs = sb_select_rows("notifications", {"select": "id"})
        existing_ids = {int(n["id"]) for n in existing_notifs if n.get("id") is not None}
        notifications = []
        for row in conn.execute("SELECT * FROM notifications").fetchall():
            n = dict(row)
            n["isRead"] = bool(n.get("isRead"))
            if int(n["id"]) not in existing_ids:
                notifications.append(n)

    counts = {
        "donations": sb_upsert_many("donations", donations, on_conflict="id"),
        "users": sb_upsert_many("users", users, on_conflict="uid"),
        "ngo_requests": sb_upsert_many("ngo_requests", ngo_requests, on_conflict="id"),
        "settings": sb_upsert_many("settings", settings, on_conflict="key"),
        "notifications": sb_upsert_many("notifications", notifications, on_conflict="id"),
    }
    return {"migrated": counts}

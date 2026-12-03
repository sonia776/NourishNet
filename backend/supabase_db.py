import os
from pathlib import Path
from typing import Any, Optional

import httpx
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")
load_dotenv()

REQUIRED_TABLES = ("donations", "users", "settings", "notifications", "ngo_requests")


def _config() -> tuple[str, str]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = (
        os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or os.getenv("SUPABASE_KEY", "").strip()
    )
    return url, key


def is_supabase_configured() -> bool:
    url, key = _config()
    if not url or not key:
        return False
    lower_url = url.lower()
    if "your-project" in lower_url or "your " in lower_url or "your_supabase" in key.lower():
        return False
    return lower_url.startswith("http://") or lower_url.startswith("https://")


def _headers(extra: Optional[dict[str, str]] = None) -> dict[str, str]:
    _, key = _config()
    headers = {
        "apikey": key,
        "Content-Type": "application/json",
    }
    # Legacy JWT keys (eyJ...) require Authorization: Bearer; modern sb_secret_ keys must only use apikey.
    if not key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {key}"
    if extra:
        headers.update(extra)
    return headers


def _endpoint(table: str) -> str:
    url, _ = _config()
    return f"{url}/rest/v1/{table}"


_CLIENT: Optional[httpx.Client] = None


def _get_client() -> httpx.Client:
    global _CLIENT
    if _CLIENT is None or _CLIENT.is_closed:
        _CLIENT = httpx.Client(timeout=15.0)
    return _CLIENT


def select_rows(
    table: str,
    params: Optional[dict[str, Any]] = None,
) -> list[dict[str, Any]]:
    res = _get_client().get(_endpoint(table), headers=_headers(), params=params or {})
    res.raise_for_status()
    data = res.json()
    return data if isinstance(data, list) else []


def upsert_row(
    table: str,
    payload: dict[str, Any],
    on_conflict: str = "id",
) -> dict[str, Any]:
    res = _get_client().post(
        _endpoint(table),
        headers=_headers(
            {"Prefer": "resolution=merge-duplicates,return=representation"}
        ),
        params={"on_conflict": on_conflict},
        json=payload,
    )
    res.raise_for_status()
    rows = res.json()
    if isinstance(rows, list) and rows:
        return rows[0]
    return dict(payload)


def upsert_many(
    table: str,
    rows: list[dict[str, Any]],
    on_conflict: str = "id",
) -> int:
    if not rows:
        return 0
    res = _get_client().post(
        _endpoint(table),
        headers=_headers(
            {"Prefer": "resolution=merge-duplicates,return=minimal"}
        ),
        params={"on_conflict": on_conflict},
        json=rows,
    )
    res.raise_for_status()
    return len(rows)


def insert_row(table: str, payload: dict[str, Any]) -> dict[str, Any]:
    res = _get_client().post(
        _endpoint(table),
        headers=_headers({"Prefer": "return=representation"}),
        json=payload,
    )
    res.raise_for_status()
    rows = res.json()
    if isinstance(rows, list) and rows:
        return rows[0]
    return dict(payload)


def patch_rows(
    table: str,
    filters: dict[str, str],
    changes: dict[str, Any],
) -> list[dict[str, Any]]:
    res = _get_client().patch(
        _endpoint(table),
        headers=_headers({"Prefer": "return=representation"}),
        params=filters,
        json=changes,
    )
    res.raise_for_status()
    rows = res.json()
    return rows if isinstance(rows, list) else []


def delete_rows(table: str, filters: dict[str, str]) -> int:
    res = _get_client().delete(
        _endpoint(table),
        headers=_headers({"Prefer": "return=representation"}),
        params=filters,
    )
    res.raise_for_status()
    rows = res.json()
    return len(rows) if isinstance(rows, list) else 0


def check_supabase_status() -> dict[str, Any]:
    if not is_supabase_configured():
        return {
            "configured": False,
            "connected": False,
            "tablesReady": False,
            "missingTables": list(REQUIRED_TABLES),
            "error": "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set.",
        }

    missing: list[str] = []
    last_error = ""
    try:
        client = _get_client()
        for table in REQUIRED_TABLES:
            res = client.get(
                _endpoint(table),
                headers=_headers(),
                params={"select": "*", "limit": "1"},
            )
            if res.status_code == 404 or (res.status_code >= 400 and "does not exist" in res.text.lower()):
                missing.append(table)
            elif res.status_code >= 400:
                last_error = f"{table}: HTTP {res.status_code}"
                missing.append(table)
    except Exception as exc:
        return {
            "configured": True,
            "connected": False,
            "tablesReady": False,
            "missingTables": list(REQUIRED_TABLES),
            "error": str(exc),
        }

    return {
        "configured": True,
        "connected": True,
        "tablesReady": len(missing) == 0 and not last_error,
        "missingTables": missing,
        "error": last_error or None,
    }

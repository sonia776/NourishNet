from typing import Any

from database import get_capacity, list_donations, list_ngo_requests, list_users
from route_optimizer import _minutes_safe_left, geocode_sample, haversine_km


def _dietary_score(food_dietary: str, ngo_pref: str) -> tuple[bool, int, str]:
    fd = (food_dietary or "Vegetarian").strip().lower()
    np = (ngo_pref or "Any").strip().lower()

    if "any" in np or "both" in np or "all" in np:
        return True, 25, f"Accepts {food_dietary or 'Vegetarian'}"

    if "jain" in np:
        if "jain" in fd:
            return True, 25, "Exact Jain dietary match"
        if "veg" in fd and "non" not in fd:
            return True, 18, "Vegetarian compatible"
        return False, 0, "Non-Veg incompatible with Jain preference"

    if "non" in np:
        if "non" in fd:
            return True, 25, "Non-Veg dietary match"
        return True, 18, "Veg food fits general request"

    # Vegetarian / Vegetarian Only
    if "non" in fd:
        return False, 0, "Non-Veg incompatible with Vegetarian requirement"
    return True, 25, "Exact Vegetarian match"


def _category_score(food_cat: str, req_cat: str) -> tuple[int, str]:
    fc = (food_cat or "Cooked Food").strip().lower()
    rc = (req_cat or "Any").strip().lower()
    if "any" in rc:
        return 10, "Accepts any food category"
    if fc == rc:
        return 10, f"Exact {food_cat} match"
    return 4, f"Requested {req_cat} (offer: {food_cat})"


def _quantity_fit_score(offered_qty: int, target_qty: int, is_request: bool = True) -> tuple[bool, int, str]:
    if target_qty <= 0:
        return False, 0, "No remaining capacity"

    if is_request:
        # How closely donor's plates fulfill NGO's requested plates
        ratio = min(offered_qty, target_qty) / max(offered_qty, target_qty)
        pts = max(10, int(round(25 * ratio)))
        if offered_qty >= target_qty:
            return True, pts, f"Fulfills full request ({offered_qty} >= {target_qty} plates)"
        return True, pts, f"Covers {offered_qty} of {target_qty} requested plates"

    if offered_qty > target_qty:
        return False, 0, f"Needs {offered_qty} plates (only {target_qty} left)"
    ratio = offered_qty / max(1, target_qty)
    pts = 25 if ratio >= 0.4 else 20
    return True, pts, f"Fits NGO capacity ({offered_qty}/{target_qty} plates)"


def _distance_score(distance_km: float) -> tuple[int, str]:
    if distance_km <= 3.0:
        return 20, f"Very close (~{distance_km} km)"
    if distance_km <= 8.0:
        return 16, f"Nearby (~{distance_km} km)"
    if distance_km <= 18.0:
        return 11, f"Moderate distance (~{distance_km} km)"
    if distance_km <= 40.0:
        return 6, f"Regional (~{distance_km} km)"
    return 3, f"Far (~{distance_km} km)"


def _urgency_score(mins_left: int) -> tuple[int, str]:
    if mins_left <= 60:
        return 10, f"Critical urgency ({mins_left}m left)"
    if mins_left <= 120:
        return 8, f"High priority ({mins_left}m left)"
    if mins_left <= 240:
        return 6, f"Standard window ({mins_left}m left)"
    return 4, f"Longer window ({mins_left}m left)"


def _find_nearest_volunteer(
    pickup_lat: float,
    pickup_lng: float,
    volunteers: list[dict[str, Any]],
) -> dict[str, Any]:
    if not volunteers:
        return {
            "availableCount": 0,
            "nearestName": None,
            "nearestVehicle": None,
            "score": 4,
            "reason": "General volunteer pool ready",
        }

    best = None
    best_dist = 9999.0
    for v in volunteers:
        rd = v.get("roleDetails") or {}
        zone = rd.get("serviceZone") or v.get("city") or ""
        v_lat, v_lng, _ = geocode_sample(zone, default_center=(pickup_lat, pickup_lng))
        dist = haversine_km(pickup_lat, pickup_lng, v_lat, v_lng)
        if dist < best_dist:
            best_dist = dist
            best = {
                "name": v.get("name", "Volunteer"),
                "vehicle": rd.get("vehicleType", "Two-Wheeler"),
                "zone": zone or "Local Zone",
                "distanceKm": dist,
            }

    return {
        "availableCount": len(volunteers),
        "nearestName": best["name"] if best else None,
        "nearestVehicle": best["vehicle"] if best else None,
        "nearestDistanceKm": best["distanceKm"] if best else None,
        "score": 10 if best_dist <= 15 else 7,
        "reason": f"{len(volunteers)} volunteer(s) nearby ({best['name']} ~{best['distanceKm']} km)" if best else "Volunteers ready",
    }


def _collect_live_ngo_targets(
    donation: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Collect ONLY NGOs with active open food requests (excluding delivered or declined)."""
    requests = list_ngo_requests()
    donations = list_donations()
    users = list_users()

    volunteers = [u for u in users if (u.get("role") or "").strip().lower() == "volunteer"]

    closed_req_statuses = {
        "Donor Declined",
        "NGO Confirmed",
        "NGO Declined",
        "Fulfilled",
        "Closed",
        "Cancelled",
        "Delivered",
    }

    delivered_req_ids: set[int] = set()
    rejected_req_ids_for_donation: set[int] = set()
    current_donation_id = donation.get("id") if donation else None
    rejected_ngo_email_for_donation = (
        str(donation.get("rejectedByEmail") or "").strip().lower()
        if donation and donation.get("rejected")
        else ""
    )

    for d in donations:
        rid = d.get("ngoRequestId")
        if rid is not None:
            try:
                rid_int = int(rid)
                if d.get("status") == "Delivered":
                    delivered_req_ids.add(rid_int)
                if current_donation_id is not None and int(d.get("id") or 0) == int(current_donation_id) and d.get("rejected"):
                    rejected_req_ids_for_donation.add(rid_int)
            except (TypeError, ValueError):
                pass

    targets: list[dict[str, Any]] = []
    for req in requests:
        req_id = req.get("id")
        req_status = str(req.get("status") or "Open").strip()
        req_email = str(req.get("ngoEmail") or "").strip().lower()

        if req_status in closed_req_statuses:
            continue
        if req_status == "Food Offer Sent":
            # Only keep if THIS exact donation is the active offer sent to this request
            if not donation or str(donation.get("ngoRequestId") or "") != str(req_id):
                continue

        if req_id is not None:
            try:
                rid_int = int(req_id)
                if rid_int in delivered_req_ids or rid_int in rejected_req_ids_for_donation:
                    continue
            except (TypeError, ValueError):
                pass

        if rejected_ngo_email_for_donation and req_email == rejected_ngo_email_for_donation:
            continue

        ngo_name = (req.get("ngoName") or "Partner NGO").strip()
        targets.append(
            {
                "uid": f"req-{req_id}",
                "ngoRequestId": req_id,
                "ngoName": ngo_name,
                "ngoEmail": req_email,
                "dietaryPreference": req.get("dietary") or "Any",
                "categoryPreference": req.get("category") or "Any",
                "targetQuantity": int(req.get("quantity") or 50),
                "ngoAddress": req.get("location") or "Noida",
                "neededBy": req.get("neededBy") or "",
                "requestStatus": req_status,
                "isRequirement": True,
            }
        )

    return targets, volunteers


def score_donation_for_ngo(
    donation: dict[str, Any],
    ngo: dict[str, Any],
    volunteers: list[dict[str, Any]],
) -> dict[str, Any]:
    mins_left = _minutes_safe_left(donation)
    if mins_left <= 0:
        return {
            "ngoUid": ngo["uid"],
            "ngoRequestId": ngo.get("ngoRequestId"),
            "ngoName": ngo["ngoName"],
            "isRequirement": bool(ngo.get("isRequirement")),
            "eligible": False,
            "score": 0,
            "distanceKm": None,
            "minutesSafeLeft": mins_left,
            "reasons": ["Expired: safe pickup window has elapsed"],
        }

    qty = int(donation.get("quantity") or 0)
    d_lat, d_lng, _ = geocode_sample(donation.get("location") or "")
    n_lat, n_lng, _ = geocode_sample(ngo.get("ngoAddress") or "", default_center=(d_lat, d_lng))
    dist_km = haversine_km(d_lat, d_lng, n_lat, n_lng)

    diet_ok, diet_pts, diet_msg = _dietary_score(
        donation.get("dietary", "Vegetarian"),
        ngo.get("dietaryPreference", "Any"),
    )
    cat_pts, cat_msg = _category_score(
        donation.get("category", "Cooked Food"),
        ngo.get("categoryPreference", "Any"),
    )
    qty_ok, qty_pts, qty_msg = _quantity_fit_score(
        qty,
        int(ngo.get("targetQuantity") or ngo.get("dailyCapacity") or 100),
        is_request=bool(ngo.get("isRequirement")),
    )
    dist_pts, dist_msg = _distance_score(dist_km)
    urg_pts, urg_msg = _urgency_score(mins_left)
    vol_info = _find_nearest_volunteer(d_lat, d_lng, volunteers)

    eligible = diet_ok and qty_ok
    req_bonus = 5 if ngo.get("isRequirement") else 0
    total_score = (diet_pts + cat_pts + qty_pts + dist_pts + urg_pts + vol_info["score"] + req_bonus) if eligible else 0

    reasons = [diet_msg, qty_msg, dist_msg, cat_msg, urg_msg]

    return {
        "ngoUid": ngo["uid"],
        "ngoRequestId": ngo.get("ngoRequestId"),
        "ngoName": ngo["ngoName"],
        "ngoEmail": ngo.get("ngoEmail", ""),
        "ngoAddress": ngo.get("ngoAddress", ""),
        "dietaryPreference": ngo.get("dietaryPreference", ""),
        "categoryPreference": ngo.get("categoryPreference", "Any"),
        "targetQuantity": int(ngo.get("targetQuantity") or ngo.get("dailyCapacity") or 100),
        "neededBy": ngo.get("neededBy", ""),
        "requestStatus": ngo.get("requestStatus", ""),
        "isRequirement": bool(ngo.get("isRequirement")),
        "eligible": eligible,
        "score": min(100, total_score),
        "distanceKm": dist_km,
        "minutesSafeLeft": mins_left,
        "volunteerMatch": vol_info,
        "reasons": reasons,
    }


def match_ngos_for_donation(donation: dict[str, Any]) -> dict[str, Any]:
    targets, volunteers = _collect_live_ngo_targets(donation=donation)
    results = [score_donation_for_ngo(donation, ngo, volunteers) for ngo in targets]
    results.sort(
        key=lambda r: (r["eligible"], r["isRequirement"], r["score"], -(r["distanceKm"] or 999)),
        reverse=True,
    )

    return {
        "donationId": donation.get("id"),
        "foodName": donation.get("foodName"),
        "minutesSafeLeft": _minutes_safe_left(donation),
        "matches": results,
    }


def recommend_donations_for_ngo(
    ngo_name: str,
    ngo_address: str,
    dietary_preference: str,
    remaining_capacity: int,
) -> dict[str, Any]:
    donations = list_donations()
    _, volunteers = _collect_live_ngo_targets()

    ngo_profile = {
        "uid": "active-ngo",
        "ngoName": ngo_name or "Partner NGO",
        "ngoAddress": ngo_address or "Noida",
        "dietaryPreference": dietary_preference or "Both Veg & Non-Veg",
        "categoryPreference": "Any",
        "targetQuantity": max(0, int(remaining_capacity)),
        "dailyCapacity": max(0, int(remaining_capacity)),
        "isRequirement": False,
    }

    scored = []
    for item in donations:
        if item.get("rejected") or item.get("status") != "Available":
            continue
        mins_left = _minutes_safe_left(item)
        if mins_left <= 0:
            continue
        res = score_donation_for_ngo(item, ngo_profile, volunteers)
        scored.append({**res, "donationId": item["id"]})

    scored.sort(
        key=lambda r: (r["eligible"], r["minutesSafeLeft"] <= 90, r["score"], -r["minutesSafeLeft"]),
        reverse=True,
    )

    return {
        "ngoName": ngo_profile["ngoName"],
        "remainingCapacity": ngo_profile["dailyCapacity"],
        "recommendations": scored,
    }

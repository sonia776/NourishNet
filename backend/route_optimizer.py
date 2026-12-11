import hashlib
import math
import os
import sys
from datetime import datetime
from typing import Any
from urllib.parse import quote_plus

# Sample reference coordinates for Indian localities / demo venues when GPS coordinates are omitted.
KNOWN_LOCATIONS = {
    "gl bajaj": (28.4728, 77.4883),
    "galgotias college": (28.4567, 77.4979),
    "galgotia": (28.3669, 77.5413),
    "sharda": (28.4730, 77.4820),
    "bennett": (28.4506, 77.5842),
    "pari chowk": (28.4646, 77.5096),
    "knowledge park": (28.4697, 77.4892),
    "alpha": (28.4750, 77.5150),
    "beta": (28.4790, 77.5080),
    "gamma": (28.4840, 77.5010),
    "greater noida": (28.4744, 77.5040),
    "sector 18": (28.5708, 77.3261),
    "noida": (28.5355, 77.3910),
    "indirapuram": (28.6415, 77.3714),
    "vaishali": (28.6490, 77.3397),
    "ghaziabad": (28.6692, 77.4538),
    "gurgaon": (28.4595, 77.0266),
    "gurugram": (28.4595, 77.0266),
    "faridabad": (28.4089, 77.3178),
    "north campus": (28.6892, 77.2111),
    "connaught place": (28.6315, 77.2167),
    "rohini": (28.7041, 77.1025),
    "dwarka": (28.5921, 77.0460),
    "saket": (28.5245, 77.2066),
    "lajpat nagar": (28.5677, 77.2433),
    "delhi": (28.6139, 77.2090),
    "gokuldham": (19.1706, 72.8749),
    "goregaon": (19.1663, 72.8526),
    "andheri": (19.1136, 72.8697),
    "bandra": (19.0596, 72.8295),
    "dadar": (19.0178, 72.8478),
    "thane": (19.2183, 72.9781),
    "navi mumbai": (19.0330, 73.0297),
    "mumbai": (19.0760, 72.8777),
    "pune": (18.5204, 73.8567),
    "indiranagar": (12.9784, 77.6408),
    "koramangala": (12.9352, 77.6245),
    "bengaluru": (12.9716, 77.5946),
    "bangalore": (12.9716, 77.5946),
}

SAFE_HOURS_FALLBACK = {
    "Cooked Food": {"Room Temperature": 2, "Hot Box / Insulated": 4, "Refrigerated / Chilled": 12},
    "Packed Food": {"Room Temperature": 12, "Hot Box / Insulated": 12, "Refrigerated / Chilled": 24},
    "Raw Food": {"Room Temperature": 8, "Hot Box / Insulated": 8, "Refrigerated / Chilled": 24},
}


def geocode_sample(address: str, default_center: tuple[float, float] = (28.5355, 77.3910)) -> tuple[float, float, bool]:
    """Return (lat, lng, is_exact_sample) using known locality keywords + deterministic spread."""
    text = (address or "").strip().lower()
    for key, coords in KNOWN_LOCATIONS.items():
        if key in text:
            # Small deterministic offset so distinct street names in the same locality don't overlap identically
            digest = hashlib.md5(text.encode("utf-8")).digest()
            lat_off = ((digest[0] / 255.0) - 0.5) * 0.018
            lng_off = ((digest[1] / 255.0) - 0.5) * 0.018
            return round(coords[0] + lat_off, 5), round(coords[1] + lng_off, 5), True

    digest = hashlib.md5((text or "replate").encode("utf-8")).digest()
    lat_off = ((digest[0] / 255.0) - 0.5) * 0.06
    lng_off = ((digest[1] / 255.0) - 0.5) * 0.06
    return round(default_center[0] + lat_off, 5), round(default_center[1] + lng_off, 5), False


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def _minutes_safe_left(item: dict[str, Any]) -> int:
    try:
        hours = SAFE_HOURS_FALLBACK.get(item.get("category", "Cooked Food"), {}).get(
            item.get("storage", "Hot Box / Insulated"), 4
        )
        cooked = datetime.fromisoformat(str(item.get("cookingTime", "")))
        safe_ts = cooked.timestamp() + hours * 3600
        if item.get("pickupDeadline"):
            dl = datetime.fromisoformat(str(item["pickupDeadline"])).timestamp()
            safe_ts = min(safe_ts, dl)
        return int(round((safe_ts - datetime.now().timestamp()) / 60))
    except Exception:
        return 120


_ORTOOLS_CHECKED = False
_ORTOOLS_MODULES = None


def _solve_with_ortools(cost_matrix: list[list[int]]) -> tuple[list[int], str] | None:
    """Use Google OR-Tools when permitted by OS policy (instant fallback if blocked)."""
    global _ORTOOLS_CHECKED, _ORTOOLS_MODULES
    if not _ORTOOLS_CHECKED:
        _ORTOOLS_CHECKED = True
        # Skip Windows Smart App Control DLL scan unless explicitly enabled
        if sys.platform != "win32" or os.getenv("ENABLE_ORTOOLS") == "1":
            try:
                from ortools.constraint_solver import pywrapcp, routing_enums_pb2
                _ORTOOLS_MODULES = (pywrapcp, routing_enums_pb2)
            except Exception:
                _ORTOOLS_MODULES = None

    if _ORTOOLS_MODULES is None:
        return None

    try:
        pywrapcp, routing_enums_pb2 = _ORTOOLS_MODULES
        n = len(cost_matrix)
        manager = pywrapcp.RoutingIndexManager(n, 1, 0)
        routing = pywrapcp.RoutingModel(manager)

        def transit_cb(from_index: int, to_index: int) -> int:
            return cost_matrix[manager.IndexToNode(from_index)][manager.IndexToNode(to_index)]

        cb_idx = routing.RegisterTransitCallback(transit_cb)
        routing.SetArcCostEvaluatorOfAllVehicles(cb_idx)

        params = pywrapcp.DefaultRoutingSearchParameters()
        params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
        params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
        params.time_limit.seconds = 1

        solution = routing.SolveWithParameters(params)
        if not solution:
            return None

        order = []
        idx = routing.Start(0)
        while not routing.IsEnd(idx):
            order.append(manager.IndexToNode(idx))
            idx = solution.Value(routing.NextVar(idx))
        return order, "Google OR-Tools (Guided Local Search)"
    except Exception:
        return None


def _solve_python_urgency_vrp(cost_matrix: list[list[int]]) -> tuple[list[int], str]:
    """Pure-Python urgency-weighted nearest-neighbor + 2-opt route solver."""
    n = len(cost_matrix)
    unvisited = set(range(1, n))
    route = [0]
    curr = 0
    while unvisited:
        nxt = min(unvisited, key=lambda node: cost_matrix[curr][node])
        route.append(nxt)
        unvisited.remove(nxt)
        curr = nxt

    # 2-opt refinement preserving origin at index 0
    improved = True
    while improved and len(route) > 3:
        improved = False
        for i in range(1, len(route) - 1):
            for j in range(i + 1, len(route)):
                a, b = route[i - 1], route[i]
                c = route[j]
                d = route[j + 1] if j + 1 < len(route) else None
                before = cost_matrix[a][b] + (cost_matrix[c][d] if d is not None else 0)
                after = cost_matrix[a][c] + (cost_matrix[b][d] if d is not None else 0)
                if after < before:
                    route[i : j + 1] = reversed(route[i : j + 1])
                    improved = True

    return route, "Python Urgency-Weighted VRP (2-opt)"


def compute_pickup_delivery_preview(
    pickup_address: str,
    delivery_address: str = "",
) -> dict[str, Any]:
    """Compute coordinates, road-adjusted distance estimate, ETA, and Google Maps link between pickup and delivery."""
    pickup_clean = (pickup_address or "").strip()
    delivery_clean = (delivery_address or "").strip()

    p_lat, p_lng, p_known = geocode_sample(pickup_clean or "Donor Kitchen")
    result: dict[str, Any] = {
        "pickupAddress": pickup_clean,
        "deliveryAddress": delivery_clean,
        "pickupLat": p_lat,
        "pickupLng": p_lng,
        "pickupKnown": p_known,
        "deliveryLat": None,
        "deliveryLng": None,
        "deliveryKnown": False,
        "distanceKm": None,
        "estimatedMinutes": None,
        "googleMapsDirectionsUrl": (
            f"https://www.google.com/maps/dir/?api=1&origin={quote_plus(pickup_clean)}"
            f"&destination={quote_plus(delivery_clean)}&travelmode=driving"
            if delivery_clean
            else f"https://www.google.com/maps/search/?api=1&query={quote_plus(pickup_clean or 'India')}"
        ),
    }

    if delivery_clean:
        d_lat, d_lng, d_known = geocode_sample(delivery_clean, default_center=(p_lat, p_lng))
        straight_km = haversine_km(p_lat, p_lng, d_lat, d_lng)
        # Apply mild urban road winding factor (~1.22x) unless identical address
        if pickup_clean.lower() == delivery_clean.lower():
            road_km = 0.2
        else:
            road_km = round(max(0.4, straight_km * 1.22), 1)
        eta_min = max(4, int(round((road_km / 24.0) * 60)) + 2)
        result.update(
            {
                "deliveryLat": d_lat,
                "deliveryLng": d_lng,
                "deliveryKnown": d_known,
                "distanceKm": road_km,
                "estimatedMinutes": eta_min,
            }
        )

    return result


def _build_gmaps_dir_url(origin: str, destinations: list[str]) -> str:
    clean_dests = [d.strip() for d in destinations if d and d.strip()]
    clean_origin = (origin or "").strip()
    if not clean_dests:
        return f"https://www.google.com/maps/search/?api=1&query={quote_plus(clean_origin or 'India')}"
    if len(clean_dests) == 1:
        return (
            f"https://www.google.com/maps/dir/?api=1&origin={quote_plus(clean_origin or clean_dests[0])}"
            f"&destination={quote_plus(clean_dests[0])}&travelmode=driving"
        )
    waypoints = "|".join(quote_plus(d) for d in clean_dests[:-1])
    return (
        f"https://www.google.com/maps/dir/?api=1&origin={quote_plus(clean_origin or clean_dests[0])}"
        f"&waypoints={waypoints}&destination={quote_plus(clean_dests[-1])}&travelmode=driving"
    )


def _solve_delivery_phase(
    group: list[dict[str, Any]],
    start_address: str,
    start_lat: float,
    start_lng: float,
    fallback_center: tuple[float, float],
) -> tuple[list[dict[str, Any]], float, int]:
    """Group picked-up orders by NGO delivery address and compute a common optimal delivery route."""
    grouped: dict[str, dict[str, Any]] = {}
    for item in group:
        ngo_name = str(item.get("acceptedBy") or item.get("targetNgo") or "").strip()
        delivery_addr = str(item.get("acceptedByAddress") or "").strip()
        if not delivery_addr and not ngo_name:
            continue
        effective_addr = delivery_addr or ngo_name
        key = f"{ngo_name.lower()}::{effective_addr.lower()}"
        if key not in grouped:
            lat, lng, _ = geocode_sample(effective_addr, default_center=fallback_center)
            grouped[key] = {
                "ngoName": ngo_name or "Partner NGO",
                "ngoPhone": str(item.get("acceptedByPhone") or item.get("ngoPhone") or "").strip(),
                "location": effective_addr,
                "addressVerified": bool(delivery_addr),
                "lat": lat,
                "lng": lng,
                "totalPlates": 0,
                "items": [],
            }
        entry = grouped[key]
        if not entry.get("ngoPhone"):
            entry["ngoPhone"] = str(item.get("acceptedByPhone") or item.get("ngoPhone") or "").strip()
        qty = int(item.get("quantity") or 0)
        entry["totalPlates"] += qty
        entry["items"].append(f"{item.get('foodName', 'Meal')} ({qty}p)")

    if not grouped:
        return [], 0.0, 0

    nodes = [{"location": start_address, "lat": start_lat, "lng": start_lng}] + list(grouped.values())
    n = len(nodes)
    cost_matrix = [[0] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            if i != j:
                cost_matrix[i][j] = int(
                    haversine_km(nodes[i]["lat"], nodes[i]["lng"], nodes[j]["lat"], nodes[j]["lng"]) * 1000
                )

    solved = _solve_with_ortools(cost_matrix)
    order, _ = solved if solved else _solve_python_urgency_vrp(cost_matrix)

    delivery_stops: list[dict[str, Any]] = []
    delivery_km = 0.0
    prev_lat, prev_lng = start_lat, start_lng
    for seq, node_idx in enumerate(order[1:], start=1):
        node = nodes[node_idx]
        leg_km = haversine_km(prev_lat, prev_lng, node["lat"], node["lng"])
        delivery_km += leg_km
        delivery_stops.append(
            {
                "sequence": seq,
                "ngoName": node["ngoName"],
                "ngoPhone": node.get("ngoPhone") or "",
                "location": node["location"],
                "addressVerified": node["addressVerified"],
                "lat": node["lat"],
                "lng": node["lng"],
                "totalPlates": node["totalPlates"],
                "items": node["items"],
                "distanceFromPrevKm": leg_km,
                "etaMinutes": max(3, int(round((leg_km / 25.0) * 60))),
            }
        )
        prev_lat, prev_lng = node["lat"], node["lng"]

    delivery_km = round(delivery_km, 2)
    delivery_drive_min = max(4, int(round((delivery_km / 25.0) * 60)) + len(delivery_stops) * 4)
    return delivery_stops, delivery_km, delivery_drive_min


def optimize_pickup_routes(
    donations: list[dict[str, Any]],
    origin_address: str = "NGO Distribution Hub",
    max_batch_size: int = 4,
) -> dict[str, Any]:
    # Filter to active non-delivered, non-rejected, non-expired items
    candidates = []
    for item in donations:
        if item.get("rejected"):
            continue
        if item.get("status") == "Delivered":
            continue
        mins_left = _minutes_safe_left(item)
        if mins_left <= 0:
            continue
        candidates.append({**item, "_minsLeft": mins_left})

    # Prioritize shortest remaining safe time first
    candidates.sort(key=lambda x: x["_minsLeft"])

    if not candidates:
        lat, lng, _ = geocode_sample(origin_address)
        return {
            "origin": {"address": origin_address, "lat": lat, "lng": lng},
            "batches": [],
            "solver": "Ready (No active non-expired pickups)",
        }

    # Anchor default center on the first known location if origin isn't recognized
    o_lat, o_lng, o_exact = geocode_sample(origin_address)
    if not o_exact:
        for c in candidates:
            c_lat, c_lng, c_exact = geocode_sample(c.get("location", ""))
            if c_exact:
                o_lat, o_lng = c_lat, c_lng
                break

    # Batch into groups of 3-4 pickups
    batch_size = max(1, min(10, int(max_batch_size)))
    raw_batches = [
        candidates[i : i + batch_size] for i in range(0, len(candidates), batch_size)
    ]

    optimized_batches = []
    solver_used = ""

    for b_idx, group in enumerate(raw_batches, start=1):
        nodes = [{"address": origin_address, "lat": o_lat, "lng": o_lng, "_minsLeft": 9999}]
        for item in group:
            lat, lng, _ = geocode_sample(item.get("location", ""), default_center=(o_lat, o_lng))
            nodes.append({**item, "lat": lat, "lng": lng})

        n = len(nodes)
        # Cost matrix in integer meters + urgency penalty so urgent pickups come early
        cost_matrix = [[0] * n for _ in range(n)]
        for i in range(n):
            for j in range(n):
                if i == j:
                    continue
                dist_m = int(haversine_km(nodes[i]["lat"], nodes[i]["lng"], nodes[j]["lat"], nodes[j]["lng"]) * 1000)
                urgency_penalty = 0
                if j != 0 and i == 0:
                    # Slight reward/lower cost from origin to the most urgent stop
                    urgency_penalty = min(4000, max(0, nodes[j]["_minsLeft"] * 12))
                cost_matrix[i][j] = dist_m + urgency_penalty

        solved = _solve_with_ortools(cost_matrix)
        if solved:
            order, solver_used = solved
        else:
            order, solver_used = _solve_python_urgency_vrp(cost_matrix)

        stops = []
        pickup_km = 0.0
        prev_lat, prev_lng = o_lat, o_lng
        for seq, node_idx in enumerate(order[1:], start=1):
            node = nodes[node_idx]
            leg_km = haversine_km(prev_lat, prev_lng, node["lat"], node["lng"])
            pickup_km += leg_km
            mins_left = node["_minsLeft"]
            urgency = "High" if mins_left <= 60 else ("Medium" if mins_left <= 120 else "Normal")
            stops.append(
                {
                    "sequence": seq,
                    "id": node["id"],
                    "foodName": node.get("foodName"),
                    "quantity": node.get("quantity"),
                    "status": node.get("status"),
                    "donorOrg": node.get("donorOrg") or "",
                    "donorPhone": str(node.get("donorPhone") or "").strip(),
                    "acceptedBy": node.get("acceptedBy") or node.get("targetNgo") or "",
                    "acceptedByPhone": str(node.get("acceptedByPhone") or node.get("ngoPhone") or "").strip(),
                    "acceptedByAddress": node.get("acceptedByAddress") or "",
                    "location": node.get("location"),
                    "lat": node["lat"],
                    "lng": node["lng"],
                    "distanceFromPrevKm": leg_km,
                    "etaMinutes": max(3, int(round((leg_km / 25.0) * 60))),
                    "minutesSafeLeft": mins_left,
                    "urgency": urgency,
                }
            )
            prev_lat, prev_lng = node["lat"], node["lng"]

        pickup_km = round(pickup_km, 2)
        pickup_drive_min = max(5, int(round((pickup_km / 25.0) * 60)) + len(stops) * 5)

        last_stop = stops[-1] if stops else {"location": origin_address, "lat": o_lat, "lng": o_lng}
        delivery_stops, delivery_km, delivery_drive_min = _solve_delivery_phase(
            group=group,
            start_address=last_stop.get("location") or origin_address,
            start_lat=last_stop.get("lat", o_lat),
            start_lng=last_stop.get("lng", o_lng),
            fallback_center=(o_lat, o_lng),
        )

        pickup_locs = [s["location"] or "" for s in stops]
        delivery_locs = [d["location"] or "" for d in delivery_stops]

        pickup_gmaps_url = _build_gmaps_dir_url(origin_address, pickup_locs)
        delivery_gmaps_url = _build_gmaps_dir_url(
            last_stop.get("location") or origin_address, delivery_locs
        )
        combined_gmaps_url = _build_gmaps_dir_url(origin_address, pickup_locs + delivery_locs)

        optimized_batches.append(
            {
                "batchNumber": b_idx,
                "stops": stops,
                "deliveryStops": delivery_stops,
                "pickupDistanceKm": pickup_km,
                "pickupDriveMin": pickup_drive_min,
                "deliveryDistanceKm": delivery_km,
                "deliveryDriveMin": delivery_drive_min,
                "totalDistanceKm": round(pickup_km + delivery_km, 2),
                "estimatedDriveMin": pickup_drive_min + delivery_drive_min,
                "pickupGoogleMapsUrl": pickup_gmaps_url,
                "deliveryGoogleMapsUrl": delivery_gmaps_url,
                "combinedGoogleMapsUrl": combined_gmaps_url,
                "googleMapsUrl": combined_gmaps_url,
            }
        )

    return {
        "origin": {"address": origin_address, "lat": o_lat, "lng": o_lng},
        "batches": optimized_batches,
        "solver": solver_used,
    }

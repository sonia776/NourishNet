from pathlib import Path
from typing import Any

import cv2
import numpy as np

MODELS_DIR = Path(__file__).resolve().parent / "models"
ONNX_PATH = MODELS_DIR / "yolov8n.onnx"
COCO_NAMES_PATH = MODELS_DIR / "coco.names"

FOOD_CLASSES = {
    "banana",
    "apple",
    "sandwich",
    "orange",
    "broccoli",
    "carrot",
    "hot dog",
    "pizza",
    "donut",
    "cake",
}

CONTAINER_CLASSES = {"bowl", "cup", "wine glass", "bottle"}
DINING_CONTEXT_CLASSES = {"dining table", "fork", "knife", "spoon"}

SERVING_WEIGHTS = {
    "bowl": 1.5,
    "pizza": 4.0,
    "cake": 6.0,
    "sandwich": 1.0,
    "hot dog": 1.0,
    "donut": 0.5,
    "apple": 0.5,
    "banana": 0.5,
    "orange": 0.5,
    "broccoli": 1.0,
    "carrot": 0.5,
    "cup": 0.5,
}

_NET = None
_CLASS_NAMES: list[str] = []


def _load_yolo():
    global _NET, _CLASS_NAMES
    if _NET is None:
        if not ONNX_PATH.exists():
            raise FileNotFoundError(f"YOLO ONNX model not found at {ONNX_PATH}")
        _NET = cv2.dnn.readNetFromONNX(str(ONNX_PATH))
    if not _CLASS_NAMES:
        _CLASS_NAMES = [
            line.strip()
            for line in COCO_NAMES_PATH.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
    return _NET, _CLASS_NAMES


def _letterbox(image: np.ndarray, size: int = 640) -> tuple[np.ndarray, float, int, int]:
    h, w = image.shape[:2]
    scale = min(size / w, size / h)
    nw, nh = int(round(w * scale)), int(round(h * scale))
    resized = cv2.resize(image, (nw, nh), interpolation=cv2.INTER_LINEAR)
    canvas = np.full((size, size, 3), 114, dtype=np.uint8)
    dx, dy = (size - nw) // 2, (size - nh) // 2
    canvas[dy : dy + nh, dx : dx + nw] = resized
    return canvas, scale, dx, dy


def _run_yolo_detection(image: np.ndarray, conf_thresh: float = 0.22, nms_thresh: float = 0.45) -> list[dict[str, Any]]:
    net, class_names = _load_yolo()
    h, w = image.shape[:2]
    canvas, scale, dx, dy = _letterbox(image, 640)
    blob = cv2.dnn.blobFromImage(canvas, 1 / 255.0, (640, 640), swapRB=True, crop=False)
    net.setInput(blob)
    raw = net.forward()  # shape: (1, 84, 8400)

    preds = np.squeeze(raw, axis=0).T  # shape: (8400, 84)
    boxes = []
    scores = []
    class_ids = []

    for row in preds:
        cls_scores = row[4:]
        cls_id = int(np.argmax(cls_scores))
        conf = float(cls_scores[cls_id])
        if conf < conf_thresh:
            continue

        cx, cy, bw, bh = row[:4]
        x1 = max(0.0, (cx - bw / 2 - dx) / scale)
        y1 = max(0.0, (cy - bh / 2 - dy) / scale)
        x2 = min(float(w), (cx + bw / 2 - dx) / scale)
        y2 = min(float(h), (cy + bh / 2 - dy) / scale)
        box_w, box_h = x2 - x1, y2 - y1
        if box_w <= 4 or box_h <= 4:
            continue

        boxes.append([int(round(x1)), int(round(y1)), int(round(box_w)), int(round(box_h))])
        scores.append(conf)
        class_ids.append(cls_id)

    if not boxes:
        return []

    indices = cv2.dnn.NMSBoxes(boxes, scores, conf_thresh, nms_thresh)
    detections = []
    for idx in np.array(indices).flatten():
        cid = class_ids[int(idx)]
        label = class_names[cid] if cid < len(class_names) else f"class_{cid}"
        x, y, bw, bh = boxes[int(idx)]
        detections.append(
            {
                "label": label,
                "confidence": round(scores[int(idx)], 3),
                "box": [x, y, bw, bh],
                "areaRatio": round((bw * bh) / max(1, w * h), 4),
            }
        )
    return detections


def _analyze_opencv_food_features(image: np.ndarray) -> dict[str, Any]:
    """OpenCV HSV + edge + contour + circle analysis for plates & bulk catering trays."""
    h, w = image.shape[:2]
    total_px = max(1, h * w)
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)

    # Cooked food hues (curries, rice, dal, breads, golden/amber/terracotta tones)
    warm_mask1 = cv2.inRange(hsv, np.array([5, 45, 55]), np.array([32, 255, 255]))
    warm_mask2 = cv2.inRange(hsv, np.array([0, 60, 60]), np.array([8, 255, 255]))
    cooked_mask = cv2.bitwise_or(warm_mask1, warm_mask2)

    # Fresh greens / salads / vegetables
    green_mask = cv2.inRange(hsv, np.array([33, 45, 45]), np.array([85, 255, 255]))

    # Light grains / rice / white containers
    rice_mask = cv2.inRange(hsv, np.array([0, 0, 175]), np.array([180, 48, 255]))

    cooked_ratio = float(np.count_nonzero(cooked_mask)) / total_px
    green_ratio = float(np.count_nonzero(green_mask)) / total_px
    rice_ratio = float(np.count_nonzero(rice_mask)) / total_px
    food_color_ratio = min(1.0, cooked_ratio + green_ratio * 0.9 + rice_ratio * 0.25)

    # Texture sharpness / food granularity (high in cooked dishes, low in flat UI screenshots)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    laplacian_var = float(cv2.Laplacian(blurred, cv2.CV_64F).var())

    # Circular plates / bowls detection via HoughCircles
    resized_for_circles = cv2.resize(blurred, (480, max(240, int(480 * h / max(1, w)))))
    circles = cv2.HoughCircles(
        resized_for_circles,
        cv2.HOUGH_GRADIENT,
        dp=1.2,
        minDist=42,
        param1=90,
        param2=38,
        minRadius=22,
        maxRadius=140,
    )
    circle_count = int(len(circles[0])) if circles is not None else 0

    # Large rectangular / oval tray or vessel contour detection
    edges = cv2.Canny(blurred, 55, 150)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7))
    closed = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, kernel, iterations=2)
    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    tray_contours = 0
    tray_area_sum = 0.0
    for cnt in contours:
        area = cv2.contourArea(cnt)
        ratio = area / total_px
        if 0.04 <= ratio <= 0.72:
            x, y, bw, bh = cv2.boundingRect(cnt)
            aspect = bw / max(1, bh)
            if 0.35 <= aspect <= 3.2:
                tray_contours += 1
                tray_area_sum += ratio

    return {
        "cookedRatio": round(cooked_ratio, 3),
        "greenRatio": round(green_ratio, 3),
        "riceRatio": round(rice_ratio, 3),
        "foodColorRatio": round(food_color_ratio, 3),
        "textureScore": round(laplacian_var, 1),
        "circleCount": circle_count,
        "trayContours": min(tray_contours, 8),
        "trayAreaRatio": round(min(1.0, tray_area_sum), 3),
    }


def analyze_food_with_yolo_opencv(image: np.ndarray, hint: str = "") -> dict[str, Any]:
    detections = _run_yolo_detection(image)
    cv_stats = _analyze_opencv_food_features(image)

    food_dets = [d for d in detections if d["label"] in FOOD_CLASSES]
    container_dets = [d for d in detections if d["label"] in CONTAINER_CLASSES]
    context_dets = [d for d in detections if d["label"] in DINING_CONTEXT_CLASSES]

    # Count occurrences per label
    counts: dict[str, int] = {}
    for det in food_dets + container_dets + context_dets:
        counts[det["label"]] = counts.get(det["label"], 0) + 1

    relevant_items = [
        f"{label} x{cnt}" for label, cnt in counts.items()
    ]

    hint_lower = (hint or "").lower()

    # Determine food category
    if any(k in hint_lower for k in ("pack", "box", "sealed", "packet", "biscuit", "bread")):
        category = "Packed Food"
    elif any(k in hint_lower for k in ("raw", "fruit", "vegetable", "apple", "banana", "uncooked")):
        category = "Raw Food"
    elif food_dets and all(d["label"] in {"apple", "banana", "orange", "broccoli", "carrot"} for d in food_dets) and not container_dets:
        category = "Raw Food"
    else:
        category = "Cooked Food"

    # Determine dietary category conservatively
    if any(k in hint_lower for k in ("chicken", "mutton", "fish", "egg", "non-veg", "meat", "biryani chicken")):
        dietary = "Non-Vegetarian"
    elif "jain" in hint_lower:
        dietary = "Jain"
    elif any(d["label"] == "hot dog" for d in food_dets):
        dietary = "Non-Vegetarian"
    else:
        dietary = "Vegetarian"

    # Build food name from YOLO detections + OpenCV cue + optional hint
    if hint.strip() and len(hint.strip()) >= 3 and not hint.strip().isdigit():
        food_name = hint.strip().title() if len(hint.strip()) <= 45 else hint.strip()[:45]
    elif food_dets:
        unique_foods = list(dict.fromkeys(d["label"].title() for d in food_dets))
        food_name = ", ".join(unique_foods[:3])
        if container_dets and "bowl" in counts:
            food_name = f"{food_name} & Bowls"
    elif container_dets and cv_stats["cookedRatio"] > 0.14:
        food_name = "Prepared Meal Bowls / Curries & Rice"
    elif cv_stats["cookedRatio"] > 0.20 and cv_stats["trayContours"] >= 1:
        food_name = "Bulk Cooked Meal (Rice / Dal / Curry Trays)"
    elif cv_stats["greenRatio"] > 0.18:
        food_name = "Fresh Vegetable / Salad Portions"
    else:
        food_name = "Prepared Surplus Food"

    # Estimate approximate plates using YOLO detections + OpenCV tray/circle contours
    yolo_servings = sum(SERVING_WEIGHTS.get(d["label"], 1.0) for d in food_dets + container_dets)
    bowl_count = counts.get("bowl", 0)
    has_table = "dining table" in counts
    large_containers = sum(1 for d in container_dets if d["areaRatio"] >= 0.08)

    if bowl_count >= 2 or len(food_dets) >= 2:
        # Individual plates/bowls/items visible
        plate_est = max(len(food_dets) + bowl_count, int(round(yolo_servings)))
        if large_containers > 0 and cv_stats["foodColorRatio"] > 0.25:
            plate_est = max(plate_est, large_containers * 12)
        container_summary = (
            f"YOLO detected {', '.join(relevant_items)}; OpenCV found {cv_stats['circleCount']} circular plates/bowls."
        )
        confidence = "High" if max((d["confidence"] for d in food_dets + container_dets), default=0) >= 0.5 else "Medium"
    elif large_containers >= 1 or (cv_stats["trayContours"] >= 1 and cv_stats["foodColorRatio"] >= 0.18):
        # Bulk catering trays / chafing dishes / large vessels
        effective_trays = max(large_containers, cv_stats["trayContours"], 1)
        coverage_factor = max(0.35, min(1.0, cv_stats["foodColorRatio"] * 1.8))
        plate_est = int(round(effective_trays * 18 * coverage_factor))
        plate_est = max(6, min(180, plate_est))
        if has_table and cv_stats["foodColorRatio"] > 0.35:
            plate_est = max(plate_est, 25)
        detected_part = f"YOLO: {', '.join(relevant_items)}; " if relevant_items else ""
        container_summary = (
            f"{detected_part}OpenCV segmented ~{effective_trays} bulk tray/vessel region(s) "
            f"covering ~{int(cv_stats['foodColorRatio'] * 100)}% food area."
        )
        confidence = "Medium" if (relevant_items or cv_stats["foodColorRatio"] >= 0.25) else "Low"
    elif len(food_dets) == 1 or len(container_dets) == 1:
        plate_est = max(1, int(round(yolo_servings)))
        container_summary = (
            f"YOLO detected {', '.join(relevant_items)} "
            f"(OpenCV food coverage ~{int(cv_stats['foodColorRatio'] * 100)}%)."
        )
        confidence = "Medium"
    else:
        # Low-signal / non-food or unclear image
        if cv_stats["foodColorRatio"] >= 0.15 and cv_stats["textureScore"] > 60:
            plate_est = max(4, int(round(cv_stats["foodColorRatio"] * 28)))
            container_summary = (
                f"OpenCV detected food-colored regions (~{int(cv_stats['foodColorRatio'] * 100)}% coverage) "
                f"and {cv_stats['circleCount']} circular vessel candidates."
            )
            confidence = "Low"
        else:
            plate_est = 1
            container_summary = (
                "No clear food trays or plates detected by YOLO/OpenCV. Please upload a closer food photo or enter plate count manually."
            )
            confidence = "Low"

    return {
        "foodName": food_name,
        "category": category,
        "dietary": dietary,
        "estimatedPlates": max(1, int(plate_est)),
        "containerSummary": container_summary,
        "confidence": confidence,
        "detectedItems": relevant_items,
        "notes": (
            "Analyzed locally using YOLOv8n + OpenCV (HSV & contour segmentation). "
            "Image-based serving counts are approximate — please verify and adjust if needed."
        ),
        "provider": "YOLOv8n + OpenCV Computer Vision",
    }

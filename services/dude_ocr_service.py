"""
The Dude Map OCR Service - Step 1: ROI Segmentation (Host & Cloud Detection)
Based on specifications from docs/plans/dude_ocr_plan.md
"""

import difflib
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, Union

# Fast preflight check for core native libraries
_MISSING_MODULES = []
try:
    import numpy as np
except ImportError:
    _MISSING_MODULES.append("numpy")

try:
    import cv2
except ImportError:
    _MISSING_MODULES.append("cv2 (OpenCV)")

if _MISSING_MODULES:
    sys.stderr.write(
        f"[OCR_SERVICE_ERROR] MISSING_MODULES: {', '.join(_MISSING_MODULES)}\n"
        f"Missing required Python libraries. In Alpine Docker run: apk add --no-cache py3-opencv py3-numpy\n"
    )
    sys.exit(2)



# --- HSV Thresholds (OpenCV: H: 0-179, S: 0-255, V: 0-255) ---
# UP (Green status)
LOWER_GREEN = np.array([35, 45, 90], dtype=np.uint8)
UPPER_GREEN = np.array([82, 255, 255], dtype=np.uint8)

# DOWN (Red status - two ranges across hue wrap-around)
LOWER_RED1 = np.array([0, 115, 110], dtype=np.uint8)
UPPER_RED1 = np.array([10, 255, 255], dtype=np.uint8)

LOWER_RED2 = np.array([168, 115, 110], dtype=np.uint8)
UPPER_RED2 = np.array([179, 255, 255], dtype=np.uint8)

# GRAY (Unmanaged / disabled ping status) - S in [0, 35], V in [145, 225]
LOWER_GRAY = np.array([0, 0, 145], dtype=np.uint8)
UPPER_GRAY = np.array([179, 35, 250], dtype=np.uint8)

# Morphological Structuring Element
MORPH_KERNEL_SIZE = (25, 5)

# Dual Geometry Classifier Constraints:
# Global filter: min_width >= 85 (cuts off 30-60px port labels)
MIN_WIDTH_GLOBAL = 85
MAX_HEIGHT_GLOBAL = 70  # cuts off ~80px banners like VETFAK

# 1. Standard host capsules (type="host"): w >= 85, h in [10, 60], AR >= 4.0
HOST_MIN_AR = 4.0
HOST_MIN_HEIGHT = 10
HOST_MAX_HEIGHT = 60
HOST_MIN_WIDTH = 85
HOST_EXTENT_RANGE = (0.50, 0.98)
HOST_MIN_SOLIDITY = 0.75

# 2. Subnet clouds (type="cloud"): w >= 85, h in [25, 70], AR in [1.8, 3.8], extent >= 0.50
CLOUD_MIN_AR = 1.8
CLOUD_MAX_AR = 3.8
CLOUD_MIN_HEIGHT = 25
CLOUD_MAX_HEIGHT = 70
CLOUD_MIN_WIDTH = 85
CLOUD_MIN_EXTENT = 0.50

# Inward Crop Factors for OCR
# Standard Host (horizontal 2%, 96% width; vertical margin 2px for two-line and thin capsules)
HOST_OCR_HORIZONTAL_INSET_RATIO = 0.02
HOST_OCR_WIDTH_RATIO = 0.96
HOST_OCR_VERTICAL_INSET_PX = 2

# Cloud (centered: horizontal 5%, vertical 25%, width 90%, height 50%)
CLOUD_OCR_HORIZONTAL_INSET_RATIO = 0.05
CLOUD_OCR_VERTICAL_INSET_RATIO = 0.25
CLOUD_OCR_WIDTH_RATIO = 0.90
CLOUD_OCR_HEIGHT_RATIO = 0.50


def _validate_safe_svg_bytes(raw_bytes: bytes, max_size_mb: int = 15) -> None:
    """Blocks Billion Laughs, XML entity expansion (XXE), and oversized SVG files."""
    if len(raw_bytes) > max_size_mb * 1024 * 1024:
        raise ValueError(f"SVG file size exceeds maximum allowed limit ({max_size_mb} MB).")
    header_sample = raw_bytes[:65536].lower()
    if b"<!doctype" in header_sample or b"<!entity" in header_sample:
        raise ValueError("Untrusted SVG file contains forbidden DTD or ENTITY declarations (XXE/Billion Laughs protection).")


def _get_svg_dimensions(svg_path: str) -> Tuple[int, int]:
    """Calculate pixel dimensions from SVG viewBox or width/height attributes (at 96 DPI)."""
    try:
        with open(svg_path, "rb") as f:
            raw_bytes = f.read()
        _validate_safe_svg_bytes(raw_bytes)

        import xml.etree.ElementTree as ET

        root = ET.fromstring(raw_bytes)
        viewbox = root.attrib.get("viewBox", "")
        if viewbox:
            parts = [float(p) for p in re.split(r"[\s,]+", viewbox.strip()) if p]
            if len(parts) >= 4:
                w_pt, h_pt = parts[2], parts[3]
                return max(100, int(round(w_pt * 1.333333))), max(100, int(round(h_pt * 1.333333)))

        def to_px(val: str, default: int) -> int:
            if not val:
                return default
            val = val.strip().lower()
            if val.endswith("pt"):
                return int(round(float(val[:-2]) * 1.333333))
            if val.endswith("px"):
                return int(round(float(val[:-2])))
            try:
                return int(round(float(val)))
            except Exception:
                return default

        w_str = root.attrib.get("width", "")
        h_str = root.attrib.get("height", "")
        return to_px(w_str, 1634), to_px(h_str, 932)
    except Exception:
        return 1634, 932


def _load_image(image_input: Union[str, Path, bytes, bytearray, np.ndarray]) -> np.ndarray:
    """Decodes or loads the input image into a BGR numpy array, with SVG rasterization support."""
    if isinstance(image_input, np.ndarray):
        if len(image_input.shape) == 2:
            return cv2.cvtColor(image_input, cv2.COLOR_GRAY2BGR)
        return image_input

    if isinstance(image_input, (bytes, bytearray)):
        nparr = np.frombuffer(image_input, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Failed to decode image from provided byte stream.")
        return img

    if isinstance(image_input, (str, Path)):
        path_str = str(image_input)
        if not os.path.isfile(path_str):
            raise FileNotFoundError(f"Image file not found: {path_str}")

        if path_str.lower().endswith(".svg"):
            with open(path_str, "rb") as f:
                _validate_safe_svg_bytes(f.read())

            png_path = os.path.splitext(path_str)[0] + ".png"
            abs_png = os.path.abspath(png_path)
            w_px, h_px = _get_svg_dimensions(path_str)
            scale_factor = 2
            target_w = w_px * scale_factor
            target_h = h_px * scale_factor
            need_rasterize = True

            if os.path.isfile(abs_png):
                existing = cv2.imread(abs_png)
                if existing is not None and abs(existing.shape[1] - target_w) <= 10 and abs(existing.shape[0] - target_h) <= 10:
                    need_rasterize = False

            if need_rasterize:
                # 1. Try rsvg-convert (fastest, standard on Linux/Docker via librsvg)
                rsvg_cmd = shutil.which("rsvg-convert")
                if rsvg_cmd:
                    try:
                        subprocess.run(
                            [rsvg_cmd, "-z", str(scale_factor), path_str, "-o", abs_png],
                            check=True,
                            capture_output=True,
                            timeout=15
                        )
                        need_rasterize = not os.path.isfile(abs_png)
                    except Exception as e:
                        sys.stderr.write(f"[!] Warning rasterizing SVG with rsvg-convert: {e}\n")

            if need_rasterize:
                # 2. Try headless Chrome / Chromium / Edge
                chrome_candidates = [
                    shutil.which("google-chrome"),
                    shutil.which("chromium"),
                    shutil.which("chromium-browser"),
                    "/usr/bin/google-chrome",
                    "/usr/bin/chromium",
                    "/usr/bin/chromium-browser",
                    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                ]
                for chrome in chrome_candidates:
                    if chrome and os.path.isfile(chrome):
                        abs_svg = os.path.abspath(path_str).replace("\\", "/")
                        cmd = [
                            chrome,
                            "--headless=new",
                            f"--screenshot={abs_png}",
                            f"--window-size={w_px},{h_px}",
                            f"--force-device-scale-factor={scale_factor}",
                            f"file:///{abs_svg}",
                        ]
                        try:
                            subprocess.run(cmd, check=True, capture_output=True, timeout=15)
                            if os.path.isfile(abs_png):
                                need_rasterize = False
                                break
                        except Exception as e:
                            sys.stderr.write(f"[!] Warning rasterizing SVG with browser: {e}\n")

            if os.path.isfile(abs_png):
                img = cv2.imread(abs_png, cv2.IMREAD_COLOR)
                if img is not None:
                    return img

            if path_str.lower().endswith(".svg"):
                raise ValueError(
                    f"Cannot rasterize SVG image '{path_str}'. Neither 'rsvg-convert' (librsvg) nor Chrome/Chromium is installed. "
                    "In Alpine Docker run: apk add --no-cache librsvg"
                )

        img = cv2.imread(path_str, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError(f"Failed to read image at: {path_str}")
        return img

    raise TypeError(f"Unsupported image input type: {type(image_input)}")


def classify_node_contour(w: int, h: int, extent: float, solidity: float) -> Optional[str]:
    """
    Dual geometry classifier with strict filters:
    1. Filter 1: Min width w >= 85 px (rejects 30-60px port labels)
    2. Filter 2: Max height h <= 70 px (rejects ~80px banners like VETFAK)
    3. Classification:
       - type="host": w >= 95, h in [12, 55], AR >= 4.0
       - type="cloud": w >= 85, h in [25, 70], AR in [1.8, 3.8], extent >= 0.50
    """
    if h <= 0 or w <= 0:
        return None

    # Filter 1: Min width rejection (cuts off 30-60px port signatures)
    if w < MIN_WIDTH_GLOBAL:
        return None

    # Filter 2: Max height rejection (cuts off ~80px banners like VETFAK)
    if h > MAX_HEIGHT_GLOBAL:
        return None

    aspect_ratio = float(w) / float(h)

    # Filter 3A: Subnet cloud check
    if (
        CLOUD_MIN_AR <= aspect_ratio <= CLOUD_MAX_AR
        and CLOUD_MIN_HEIGHT <= h <= CLOUD_MAX_HEIGHT
        and w >= CLOUD_MIN_WIDTH
        and extent >= CLOUD_MIN_EXTENT
    ):
        return "cloud"

    # Filter 3B: Host check
    if (
        aspect_ratio >= HOST_MIN_AR
        and HOST_MIN_HEIGHT <= h <= HOST_MAX_HEIGHT
        and w >= HOST_MIN_WIDTH
        and (HOST_EXTENT_RANGE[0] <= extent <= HOST_EXTENT_RANGE[1])
        and solidity >= HOST_MIN_SOLIDITY
    ):
        return "host"

    return None


def detect_node_rois(
    image_path_or_bytes: Union[str, Path, bytes, bytearray, np.ndarray],
    as_contract: bool = False,
    debug: bool = False,
    debug_mask_path: Optional[str] = None,
    kernel_size: Tuple[int, int] = MORPH_KERNEL_SIZE,
    lower_green: np.ndarray = LOWER_GREEN,
    lower_gray: np.ndarray = LOWER_GRAY,
    upper_gray: np.ndarray = UPPER_GRAY,
) -> Union[List[Dict[str, Any]], Dict[str, Any]]:
    """
    Step 1: Segment and detect host ROIs (both standard hosts and subnet clouds,
    supporting green UP, red DOWN, and gray UNMANAGED nodes) from The Dude map image.
    """
    img = _load_image(image_path_or_bytes)
    img_h, img_w = img.shape[:2]

    # 1. Color Filtering in HSV space
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)

    mask_green = cv2.inRange(hsv, lower_green, UPPER_GREEN)
    mask_red1 = cv2.inRange(hsv, LOWER_RED1, UPPER_RED1)
    mask_red2 = cv2.inRange(hsv, LOWER_RED2, UPPER_RED2)
    mask_red = cv2.bitwise_or(mask_red1, mask_red2)
    mask_color = cv2.bitwise_or(mask_green, mask_red)

    # Detach thin link lines (3-6px) touching capsules before closing
    open_size = 7 if img_w >= 2000 else 4
    open_k = cv2.getStructuringElement(cv2.MORPH_RECT, (open_size, open_size))
    mask_color_clean = cv2.morphologyEx(mask_color, cv2.MORPH_OPEN, open_k)

    # Gray mask (S: 0..35, V: 145..225) cleaned from thin 1px link lines via opening
    mask_gray_raw = cv2.inRange(hsv, lower_gray, upper_gray)
    mask_gray = cv2.morphologyEx(mask_gray_raw, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))

    # 2. Morphological Closing (separately for color and gray to prevent gray road interference)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, kernel_size)
    closed_color = cv2.morphologyEx(mask_color_clean, cv2.MORPH_CLOSE, kernel)
    closed_gray = cv2.morphologyEx(mask_gray, cv2.MORPH_CLOSE, kernel)

    combined_debug_mask = cv2.bitwise_or(closed_color, closed_gray)
    if debug_mask_path:
        cv2.imwrite(debug_mask_path, combined_debug_mask)
        if debug:
            print(f"[DEBUG] Saved morphological closed mask to {debug_mask_path}", file=sys.stderr)

    # 3. Contour Detection & Classification
    detected_candidates: List[Tuple[int, int, Dict[str, Any]]] = []
    rejected_count = 0

    # Pass A: Color contours (Green + Red)
    cnts_color, _ = cv2.findContours(closed_color, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for idx_c, contour in enumerate(cnts_color):
        x, y, w, h = cv2.boundingRect(contour)
        area_contour = float(cv2.contourArea(contour))
        aspect_ratio = float(w) / float(h) if h > 0 else 0.0
        area_bbox = float(w * h)
        extent = area_contour / area_bbox if area_bbox > 0 else 0.0
        hull = cv2.convexHull(contour)
        solidity = area_contour / float(cv2.contourArea(hull)) if cv2.contourArea(hull) > 0 else 0.0

        node_type = classify_node_contour(w, h, extent, solidity)
        if not node_type:
            if debug and (area_contour > 300 or w >= 60):
                rejected_count += 1
                reasons = []
                if w < MIN_WIDTH_GLOBAL:
                    reasons.append(f"port_label w={w}<{MIN_WIDTH_GLOBAL}")
                if h > MAX_HEIGHT_GLOBAL:
                    reasons.append(f"banner_height h={h}>{MAX_HEIGHT_GLOBAL}")
                if not reasons:
                    reasons.append(f"AR={aspect_ratio:.2f}, Ext={extent:.2f}, Sol={solidity:.2f}")
                print(
                    f"[DEBUG REJECTED #{rejected_count}] Contour #{idx_c} at (x={x}, y={y}): "
                    f"w={w}, h={h}, area={area_contour:.0f} -> REASON: {'; '.join(reasons)}",
                    file=sys.stderr
                )
            continue

        # Determine status
        roi_green = mask_green[y : y + h, x : x + w]
        roi_red = mask_red[y : y + h, x : x + w]
        mask_roi = np.zeros((h, w), dtype=np.uint8)
        shifted = contour - [x, y]
        cv2.drawContours(mask_roi, [shifted], -1, 255, -1)

        green_votes = int(cv2.countNonZero(cv2.bitwise_and(roi_green, roi_green, mask=mask_roi)))
        red_votes = int(cv2.countNonZero(cv2.bitwise_and(roi_red, roi_red, mask=mask_roi)))
        status = "up" if green_votes >= red_votes else "down"

        # Coordinates
        center_x = int(round(x + w / 2.0))
        center_y = int(round(y + h / 2.0))

        if node_type == "cloud":
            x_crop = int(round(x + CLOUD_OCR_HORIZONTAL_INSET_RATIO * w))
            y_crop = int(round(y + CLOUD_OCR_VERTICAL_INSET_RATIO * h))
            w_crop = int(round(CLOUD_OCR_WIDTH_RATIO * w))
            h_crop = int(round(CLOUD_OCR_HEIGHT_RATIO * h))
        else:
            x_crop = int(round(x + HOST_OCR_HORIZONTAL_INSET_RATIO * w))
            w_crop = int(round(HOST_OCR_WIDTH_RATIO * w))
            if h >= 24 or h <= 20:
                # Two-line blocks (h >= 24) or thin capsules (h <= 20): full height with 2px margin
                y_crop = int(max(0, y - 2))
                h_crop = int(h + 4)
            else:
                y_crop = int(y + HOST_OCR_VERTICAL_INSET_PX)
                h_crop = int(max(1, h - 2 * HOST_OCR_VERTICAL_INSET_PX))

        x_crop_clamped = max(0, min(x_crop, img_w - 1))
        y_crop_clamped = max(0, min(y_crop, img_h - 1))
        w_crop_clamped = max(1, min(w_crop, img_w - x_crop_clamped))
        h_crop_clamped = max(1, min(h_crop, img_h - y_crop_clamped))

        host_data = {
            "type": node_type,
            "status": status,
            "bbox": {
                "x": int(x),
                "y": int(y),
                "width": int(w),
                "height": int(h),
                "center_x": center_x,
                "center_y": center_y,
            },
            "ocr_crop": {
                "x": x_crop_clamped,
                "y": y_crop_clamped,
                "width": w_crop_clamped,
                "height": h_crop_clamped,
            },
            "geometry_metrics": {
                "aspect_ratio": round(aspect_ratio, 3),
                "extent": round(extent, 3),
                "solidity": round(solidity, 3),
                "contour_area": round(area_contour, 1),
                "node_type": node_type,
            },
        }
        detected_candidates.append((y, x, host_data))

    # Pass B: Gray contours (Unmanaged / ping disabled)
    cnts_gray, _ = cv2.findContours(closed_gray, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for idx_g, contour in enumerate(cnts_gray):
        x, y, w, h = cv2.boundingRect(contour)
        # Avoid duplicating an already detected color host
        if any(abs(x - d[1]) < 20 and abs(y - d[0]) < 20 for d in detected_candidates):
            continue

        area_contour = float(cv2.contourArea(contour))
        aspect_ratio = float(w) / float(h) if h > 0 else 0.0
        area_bbox = float(w * h)
        extent = area_contour / area_bbox if area_bbox > 0 else 0.0
        hull = cv2.convexHull(contour)
        solidity = area_contour / float(cv2.contourArea(hull)) if cv2.contourArea(hull) > 0 else 0.0

        node_type = classify_node_contour(w, h, extent, solidity)
        if not node_type:
            if debug and (area_contour > 300 or w >= 60):
                rejected_count += 1
                reasons = []
                if w < MIN_WIDTH_GLOBAL:
                    reasons.append(f"port_label w={w}<{MIN_WIDTH_GLOBAL}")
                if h > MAX_HEIGHT_GLOBAL:
                    reasons.append(f"banner_height h={h}>{MAX_HEIGHT_GLOBAL}")
                if not reasons:
                    reasons.append(f"AR={aspect_ratio:.2f}, Ext={extent:.2f}, Sol={solidity:.2f}")
                print(
                    f"[DEBUG REJECTED #{rejected_count}] Gray Contour #{idx_g} at (x={x}, y={y}): "
                    f"w={w}, h={h}, area={area_contour:.0f} -> REASON: {'; '.join(reasons)}",
                    file=sys.stderr
                )
            continue

        center_x = int(round(x + w / 2.0))
        center_y = int(round(y + h / 2.0))

        if node_type == "cloud":
            x_crop = int(round(x + CLOUD_OCR_HORIZONTAL_INSET_RATIO * w))
            y_crop = int(round(y + CLOUD_OCR_VERTICAL_INSET_RATIO * h))
            w_crop = int(round(CLOUD_OCR_WIDTH_RATIO * w))
            h_crop = int(round(CLOUD_OCR_HEIGHT_RATIO * h))
        else:
            x_crop = int(round(x + HOST_OCR_HORIZONTAL_INSET_RATIO * w))
            w_crop = int(round(HOST_OCR_WIDTH_RATIO * w))
            if h >= 24 or h <= 20:
                # Two-line blocks (h >= 24) or thin capsules (h <= 20): full height with 2px margin
                y_crop = int(max(0, y - 2))
                h_crop = int(h + 4)
            else:
                y_crop = int(y + HOST_OCR_VERTICAL_INSET_PX)
                h_crop = int(max(1, h - 2 * HOST_OCR_VERTICAL_INSET_PX))

        x_crop_clamped = max(0, min(x_crop, img_w - 1))
        y_crop_clamped = max(0, min(y_crop, img_h - 1))
        w_crop_clamped = max(1, min(w_crop, img_w - x_crop_clamped))
        h_crop_clamped = max(1, min(h_crop, img_h - y_crop_clamped))

        host_data = {
            "type": node_type,
            "status": "gray",
            "bbox": {
                "x": int(x),
                "y": int(y),
                "width": int(w),
                "height": int(h),
                "center_x": center_x,
                "center_y": center_y,
            },
            "ocr_crop": {
                "x": x_crop_clamped,
                "y": y_crop_clamped,
                "width": w_crop_clamped,
                "height": h_crop_clamped,
            },
            "geometry_metrics": {
                "aspect_ratio": round(aspect_ratio, 3),
                "extent": round(extent, 3),
                "solidity": round(solidity, 3),
                "contour_area": round(area_contour, 1),
                "node_type": node_type,
            },
        }
        detected_candidates.append((y, x, host_data))

    # Sort topologically: top-to-bottom, then left-to-right
    detected_candidates.sort(key=lambda item: (item[0], item[1]))

    hosts: List[Dict[str, Any]] = []
    for idx, (_, _, host_data) in enumerate(detected_candidates, start=1):
        host_dict = {"temp_id": f"host_{idx}", **host_data}
        hosts.append(host_dict)

    if as_contract:
        return {
            "map_metadata": {
                "image_width": int(img_w),
                "image_height": int(img_h),
                "detected_hosts_count": len(hosts),
            },
            "hosts": hosts,
        }

    return hosts


def preprocess_crop_for_ocr(
    img: np.ndarray,
    ocr_crop: dict,
    scale_factor: float = 3.0,
    block_size: int = 31,
    c_val: int = 15,
    padding_px: int = 12,
) -> np.ndarray:
    """
    Step 2 Preprocessing pipeline:
    1. Crop ROI from original image using ocr_crop coordinates.
    2. Extract strictly V (Value) channel from HSV space.
    3. 3x Upscale using cv2.INTER_CUBIC.
    4. Adaptive Gaussian binarization (THRESH_BINARY, block_size=31, C=15).
    5. Border clearing via connectedComponentsWithStats (fill border-touching black components with 255).
    6. Add 12px white padding around perimeter.
    """
    img_h, img_w = img.shape[:2]
    x = int(round(ocr_crop["x"]))
    y = int(round(ocr_crop["y"]))
    w = int(round(ocr_crop["width"]))
    h = int(round(ocr_crop["height"]))

    # Clamp coordinates safely
    x1 = max(0, min(x, img_w - 1))
    y1 = max(0, min(y, img_h - 1))
    x2 = max(x1 + 1, min(x + w, img_w))
    y2 = max(y1 + 1, min(y + h, img_h))

    # 1. Cut ROI
    crop = img[y1:y2, x1:x2]

    # 2. Extract V channel from HSV
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    v_channel = hsv[:, :, 2]

    # 3. Dynamic upscale with cv2.INTER_CUBIC (keep scale moderate for high-res images)
    eff_scale = scale_factor if h < 24 else 1.0
    upscaled = cv2.resize(
        v_channel,
        (0, 0),
        fx=eff_scale,
        fy=eff_scale,
        interpolation=cv2.INTER_CUBIC,
    )

    # 4. Adaptive binarization (Gaussian, THRESH_BINARY, block_size 31, C = 15)
    # White background = 255, dark text = 0
    binarized = cv2.adaptiveThreshold(
        upscaled,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        block_size,
        c_val,
    )

    # 5. Clear borders via connectedComponentsWithStats:
    # Invert so black components (value 0) become foreground (value 255)
    inv = cv2.bitwise_not(binarized)
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(inv, connectivity=8)

    h_bin, w_bin = binarized.shape[:2]
    cleaned = binarized.copy()

    # Clear only border frames, not legitimate character glyphs touching the boundary
    for i in range(1, num_labels):
        comp_x = stats[i, cv2.CC_STAT_LEFT]
        comp_y = stats[i, cv2.CC_STAT_TOP]
        comp_w = stats[i, cv2.CC_STAT_WIDTH]
        comp_h = stats[i, cv2.CC_STAT_HEIGHT]

        touches_border = (
            comp_x == 0
            or comp_y == 0
            or (comp_x + comp_w >= w_bin)
            or (comp_y + comp_h >= h_bin)
        )
        is_frame = (
            comp_w >= 0.7 * w_bin
            or comp_h >= 0.7 * h_bin
            or (comp_w * comp_h) > 0.25 * (w_bin * h_bin)
            or (comp_w <= 3 and (comp_x == 0 or comp_x + comp_w >= w_bin))
            or (comp_h <= 3 and (comp_y == 0 or comp_y + comp_h >= h_bin))
        )
        if touches_border and is_frame:
            cleaned[labels == i] = 255

    # 6. Add 12px white padding around perimeter
    padded = cv2.copyMakeBorder(
        cleaned,
        top=padding_px,
        bottom=padding_px,
        left=padding_px,
        right=padding_px,
        borderType=cv2.BORDER_CONSTANT,
        value=255,
    )

    return padded


# Cyrillic optical lookalike mapping to Latin characters in network host names
CYRILLIC_LOOKALIKES = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ж': 'zh',
    'з': 's', 'и': 'i', 'й': 'i', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n',
    'о': 'o', 'п': 'p', 'р': 'p', 'с': 's', 'т': 't', 'у': 'y', 'ф': 'f',
    'х': 'x', 'ц': 'c', 'ч': '4', 'ш': 'sh', 'щ': 'shch', 'ъ': '', 'ы': 'y',
    'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya', 'і': 'i', 'ї': 'i', 'є': 'e'
}


def transliterate_optical(text: str) -> str:
    """Replace optical Cyrillic lookalikes with Latin equivalents."""
    chars = []
    for ch in text:
        lower_ch = ch.lower()
        if lower_ch in CYRILLIC_LOOKALIKES:
            chars.append(CYRILLIC_LOOKALIKES[lower_ch])
        else:
            chars.append(ch)
    return "".join(chars)


def normalize_ocr_string(raw_text: str) -> Tuple[Optional[str], str]:
    """
    Step 3.1 & 3.2: Normalize raw OCR string.
    1. Separate building alias if colon exists (e.g., 'Site #2: system_name').
    2. Convert optical Cyrillic lookalikes to Latin.
    3. Remove extra punctuation and replace inter-word dots/spaces with hyphens.
    4. Apply dictionary vendor and model corrections.
    5. Canonical normalization:
       - Ports: e(\\d+), eth(\\d+), el(\\d+) -> et$1
       - Boxes: box(\\d+), bx(\\d+), b(\\d+) -> box$1
    """
    if not raw_text or not raw_text.strip():
        return None, ""

    text = raw_text.strip()
    building_alias = None

    if ":" in text:
        parts = text.split(":", 1)
        building_alias = parts[0].strip()
        system_text = parts[1].strip()
    else:
        system_text = text

    trans = transliterate_optical(system_text).lower()
    cleaned = re.sub(r"[\s\.,_~/\\–—]+", "-", trans).strip("-")

    rules = [
        (r"\b(?:blquili|biqulty|ubiquity|ubiquit)\b", "ubiquiti"),
        (r"\b(?:nanoslallon|nanostallon)\b", "nanostation"),
        (r"\b(?:lllebeam|lilebeam)\b", "litebeam"),
        (r"\b(?:holspol|olspot|otspot)\b", "hotspot"),
        (r"\b(?:iplink|lpllnk|tpllnk|ipiink|lpliпk)\b", "tplink"),
        (r"\b(?:a50og|a500g|wa50og)\b", "wa500g"),
        (r"\b(?:r8-ind|r8|wr84|wr8)\b", "wr841nd"),
        (r"\b(?:cenlr)\b", "centr"),
        # Hardware model fixes
        (r"des[l1t]21[0-9a-z]*(?:-[0-9a-z]{1,2}\b)?", "des1210-28"),
        (r"des302[o68a-z]?", "des3028"),
        (r"cs-12i|es-12i", "es-12f"),
        # Vendors & roles
        (r"\b(?:clleп|cllen)\b", "client"),
        # Port and box fixes
        (r"b0x(\d+)?", r"box\1"),
        (r"e\{(\d*)", r"et\1"),
        (r"elq", "et4"),
        (r"еб|eb", "et6"),
        (r"el[j3]", "et3"),
        (r"et-box", "et3-box"),
        (r"-(?:eth|el|et|e)(\d+)", r"-et\1"),
        (r"-(?:el|e|ez)$", "-et2"),
        (r"-el-hal", "-et2-hall"),
        (r"\bhal\b", "hall"),
        (r"\blo\b", "to"),
        (r"\b(?:nomanagemen|nomanagemenl|nomanagment)\b", "nomanagement"),
        (r"\b(?:swilch|swich)\b", "switch"),
    ]
    for pat, rep in rules:
        cleaned = re.sub(pat, rep, cleaned, flags=re.IGNORECASE)

    cleaned = re.sub(r"-+", "-", cleaned).strip("-")
    cleaned = re.sub(r"(?:^|(?<=-))(?:eth|el|et|e)(\d+)(?=$|-)", r"et\1", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"(?:box|bx)(\d+)", r"box\1", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"^[^a-z0-9]+|[^a-z0-9]+$", "", cleaned)

    return building_alias, cleaned


UNMANAGED_PORT_REGEX = re.compile(
    r"(?:\[|\(|\b)(\d{1,2})\s*(?:p|port|ports|порт|п)(?:\]|\)|\b)",
    re.IGNORECASE,
)


def extract_unmanaged_port_count(text: str) -> Optional[int]:
    r"""
    Extract port count for unmanaged switches (e.g., 8 from '[8p]', '8 ports', '16p').
    Uses regex: (?:\[|\(|\b)(\d{1,2})\s*(?:p|port|ports|порт|п)(?:\]|\)|\b)
    """
    if not text:
        return None
    m = UNMANAGED_PORT_REGEX.search(text)
    if m:
        try:
            return int(m.group(1))
        except ValueError:
            return None
    return None


def is_unmanaged_candidate(text: str, status: str = "") -> bool:
    """
    Determines if candidate belongs to Unmanaged Switches category:
    - Node detected with status="gray" and contains a port count, OR
    - Text contains nomanagement, unmanaged, неуправл, or word 'ns'.
    """
    if not text:
        return status == "gray"
    norm = text.lower()
    if "nomanage" in norm or "unmanage" in norm or "неуправл" in norm or "некерован" in norm:
        return True
    if re.search(r"\bns\b", norm):
        return True
    if status == "gray" and extract_unmanaged_port_count(text) is not None:
        return True
    return False


_NON_LOCATION_PREFIXES = {
    "des", "dgs", "zte", "eth", "port", "box", "unit", "bldg", "room", "hall",
    "vlan", "sfp", "pon", "olt", "onu", "ups", "tplink", "ubiquiti", "ubiquity",
    "nanostation", "litebeam", "loco", "mikrotik", "cisco", "huawei", "bdcom",
    "cdata", "hotspot", "switch", "router", "client", "core", "vpn", "wrt",
}


def extract_location_and_bldg(norm_s: str, model_str: str = "") -> Tuple[str, str]:
    """
    Location-agnostic helper to extract a building/site token and its number
    (e.g., 'mainst12', 'site-4a' -> loc='mainst12', bldg='12') while ignoring
    hardware model numbers and interface/port tokens.
    """
    if not norm_s:
        return "", ""
    work = norm_s.lower().replace(".", "-").replace("_", "-")
    if model_str:
        work = work.replace(model_str.lower().replace(".", "-").replace("_", "-"), " ")
    # Strip common switch/router model and port/interface patterns before matching location
    work = re.sub(
        r"\b(?:hotspot-|tplink-[a-z0-9]+|des\d+-\d+[a-z]*|dgs\d+-\d+[a-z]*|des\d+|dgs\d+|zte\d+[a-z]*|es-12f|wa\d+[a-z]*|wr\d+[a-z]*|dd-wrt|m\d+|et\d+|eth\d+|port\d+)\b",
        " ",
        work,
    )
    for m in re.finditer(r"\b([a-z]{3,})-?(\d+(?:-\d+)?[a-z]?)\b", work):
        prefix, num = m.group(1), m.group(2)
        if prefix in _NON_LOCATION_PREFIXES:
            continue
        return f"{prefix}{num}", num
    return "", ""


def parse_semantic_slots(name: str) -> Dict[str, str]:
    """
    Step 3.3: Break switch/host string into semantic slots:
    - model: vendor + hardware model identifier
    - loc: street / site location token
    - port: interface (e.g. et1, et2, et3)
    - unit: bldg, unit, box, room, hall, core, client, ap, vpn
    """
    norm = name.lower()
    slots = {"model": "", "loc": "", "port": "", "unit": ""}

    port_m = re.search(r"\b(?:et|port)(\d+)\b|et\d+", norm)
    if port_m:
        slots["port"] = port_m.group(0)

    m_pat = r"(?:hotspot-)?(?:tplink-[a-z0-9]+|des\d+-\d+[a-z]*|dgs\d+-\d+[a-z]*|des\d+|dgs\d+|es-12f|ubiquiti-[a-z0-9\-]+|nanostation-[a-z0-9\-]+|litebeam-[a-z0-9\-]+|zte\d+[a-z]*)"
    m = re.search(m_pat, norm)
    if m:
        slots["model"] = m.group(0)

    loc_token, _ = extract_location_and_bldg(norm, slots["model"])
    if loc_token:
        slots["loc"] = loc_token

    unit_m = re.findall(r"(?:bldg\d*|unit\d*|box\d*|room\d*|hall\d*|core|client|ap|vpn)", norm)
    if unit_m:
        slots["unit"] = "-".join(sorted(set(unit_m)))

    return slots


def calculate_matching_score(query_str: str, target_str: str) -> float:
    """
    Step 3.3 Semantic Scoring:
    S_total = 0.35 * S_model + 0.30 * S_loc + 0.20 * S_port + 0.15 * S_unit
    Penalty rule: If explicit contradiction in digits (unit/loc/port), multiply by 0.5.
    If no recognizable switch model and no location in query -> 0.0 (triggers fallback).
    """
    qs = parse_semantic_slots(query_str)
    ts = parse_semantic_slots(target_str)

    if not qs["model"] and not qs["loc"]:
        return 0.0

    sm = difflib.SequenceMatcher(None, qs["model"], ts["model"]).ratio() if (qs["model"] and ts["model"]) else 0.0
    sl = difflib.SequenceMatcher(None, qs["loc"], ts["loc"]).ratio() if (qs["loc"] and ts["loc"]) else 0.0
    sp = 1.0 if (qs["port"] and ts["port"] and qs["port"] == ts["port"]) else (0.5 if (not qs["port"] and not ts["port"]) else 0.0)
    su = difflib.SequenceMatcher(None, qs["unit"], ts["unit"]).ratio() if (qs["unit"] and ts["unit"]) else 0.0

    st = 0.35 * sm + 0.30 * sl + 0.20 * sp + 0.15 * su

    q_num = re.findall(r"\d+", qs["loc"])
    t_num = re.findall(r"\d+", ts["loc"])
    if q_num and t_num and q_num != t_num:
        st *= 0.5

    if qs["port"] and ts["port"] and qs["port"] != ts["port"]:
        st *= 0.5

    qh = re.search(r"(?:bldg|unit|box|room)(\d+)", qs["unit"])
    th = re.search(r"(?:bldg|unit|box|room)(\d+)", ts["unit"])
    if qh and th and qh.group(1) != th.group(1):
        st *= 0.5

    str_ratio = difflib.SequenceMatcher(None, query_str.lower(), target_str.lower()).ratio()
    final_score = 0.6 * st + 0.4 * str_ratio
    return round(min(1.0, final_score), 3)


# Global cached EasyOCR reader instance
_GLOBAL_OCR_ENGINE = None
_GLOBAL_OCR_TYPE = None


def init_ocr_engine():
    """Initialize OCR engine: checks EasyOCR first, then validates pytesseract and its binary."""
    global _GLOBAL_OCR_ENGINE, _GLOBAL_OCR_TYPE
    if _GLOBAL_OCR_ENGINE is not None:
        return _GLOBAL_OCR_TYPE, _GLOBAL_OCR_ENGINE

    # 1. Primary engine: EasyOCR (if PyTorch & EasyOCR installed)
    easyocr_error = None
    try:
        import easyocr
        reader = easyocr.Reader(["en", "ru"], gpu=False, verbose=False)
        _GLOBAL_OCR_TYPE = "easyocr"
        _GLOBAL_OCR_ENGINE = reader
        return _GLOBAL_OCR_TYPE, _GLOBAL_OCR_ENGINE
    except Exception as e:
        easyocr_error = str(e)

    # 2. Fallback engine: pytesseract (must verify binary actually exists on host system)
    pytess_module_error = None
    tess_exec_error = None
    try:
        import pytesseract

        # Candidate paths for tesseract binary
        tess_candidates = [
            os.environ.get("TESSERACT_CMD", ""),
            shutil.which("tesseract"),
            "/usr/bin/tesseract",
            "/usr/local/bin/tesseract",
            r"C:\Program Files\Tesseract-OCR\tesseract.exe",
            r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        ]
        for cand in tess_candidates:
            if cand and os.path.isfile(cand):
                pytesseract.pytesseract.tesseract_cmd = cand
                break

        # Probe binary execution to avoid runtime TesseractNotFoundError
        try:
            pytesseract.get_tesseract_version()
            _GLOBAL_OCR_TYPE = "pytesseract"
            _GLOBAL_OCR_ENGINE = pytesseract
            return _GLOBAL_OCR_TYPE, _GLOBAL_OCR_ENGINE
        except Exception as te:
            tess_exec_error = str(te)
    except ImportError as ie:
        pytess_module_error = str(ie)
    except Exception as e:
        pytess_module_error = str(e)

    diag_parts = []
    if pytess_module_error:
        diag_parts.append(f"pytesseract module missing: {pytess_module_error}")
    if tess_exec_error:
        diag_parts.append(f"tesseract binary execution failed: {tess_exec_error}")

    err_detail = " | ".join(diag_parts) if diag_parts else "No OCR binaries found"
    sys.stderr.write(
        f"[OCR_SERVICE_ERROR] NO_OCR_ENGINE: No working OCR engine found ({err_detail}).\n"
        "In Alpine Docker, please ensure tesseract is installed: apk add --no-cache tesseract-ocr tesseract-ocr-data-eng tesseract-ocr-data-rus tesseract-ocr-data-ukr py3-pillow py3-pip && pip install pytesseract\n"
    )
    raise RuntimeError(f"No working OCR engine found ({err_detail}). Please install tesseract-ocr and pytesseract.")


def extract_raw_text(engine_type: str, engine: Any, image: np.ndarray, raw_crop: Optional[np.ndarray] = None) -> str:
    """Extract raw text from preprocessed image."""
    if engine_type == "easyocr":
        results = engine.readtext(image, detail=0, paragraph=False)
        text1 = " ".join([str(t).strip() for t in results if str(t).strip()]).strip()
        if raw_crop is not None:
            results_raw = engine.readtext(raw_crop, detail=0, paragraph=False)
            text_raw = " ".join([str(t).strip() for t in results_raw if str(t).strip()]).strip()
            # Pick richer text (more alphanumeric characters)
            cnt1 = sum(1 for c in text1 if c.isalnum())
            cnt_raw = sum(1 for c in text_raw if c.isalnum())
            if cnt_raw > cnt1:
                return text_raw
        return text1
    elif engine_type == "pytesseract":
        config = "--psm 6"
        # Determine available language models
        avail_langs = set()
        try:
            avail_langs = set(engine.get_languages(config=""))
        except Exception:
            pass

        selected = [l for l in ["eng", "rus", "ukr"] if l in avail_langs]
        lang_param = "+".join(selected) if selected else ("eng" if "eng" in avail_langs else None)

        try:
            if lang_param:
                text = engine.image_to_string(image, lang=lang_param, config=config)
            else:
                text = engine.image_to_string(image, config=config)
            return " ".join(text.split()).strip()
        except Exception as e:
            # Fallback to single language or default without crashing
            try:
                text = engine.image_to_string(image, config=config)
                return " ".join(text.split()).strip()
            except Exception as e2:
                sys.stderr.write(f"[OCR_WARNING] pytesseract extraction error: {e2}\n")
                return ""
    return ""


def resolve_sqlite_db_path(project_root: str) -> str:
    """Resolves the SQLite database path."""
    data_dir = os.path.join(project_root, "data")
    env_sqlite = (os.environ.get("SQLITE_DB_FILE") or "").strip()
    if env_sqlite:
        return env_sqlite if os.path.isabs(env_sqlite) else os.path.abspath(os.path.join(project_root, env_sqlite))
    return os.path.join(data_dir, "nettopo.db")


def resolve_db_file_path(project_root: str) -> str:
    """Resolves the legacy main database JSON path (fallback)."""
    data_dir = os.path.join(project_root, "data")
    env_db_file = (os.environ.get("DB_FILE") or "").strip()
    if env_db_file:
        return env_db_file if os.path.isabs(env_db_file) else os.path.abspath(os.path.join(project_root, env_db_file))
    env_db_filename = (os.environ.get("DB_FILENAME") or "").strip()
    if env_db_filename:
        return os.path.join(data_dir, env_db_filename)
    return os.path.join(data_dir, "nettopo_maps.json")


def load_switch_database(db_path: Optional[str] = None) -> List[Dict[str, Any]]:
    """Loads switch catalog from SQLite (or JSON fallback) plus seed switches."""
    project_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    sqlite_path = resolve_sqlite_db_path(project_root)
    json_path = db_path or resolve_db_file_path(project_root)

    switches = []
    seen_names = set()

    if not db_path and os.path.isfile(sqlite_path):
        try:
            import sqlite3
            conn = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True, timeout=5.0)
            try:
                cur = conn.execute("SELECT id, name, ip, status, type FROM devices")
                for d_id, name, ip, status, dtype in cur.fetchall():
                    clean_name = (name or "").strip()
                    if clean_name and clean_name.lower() not in seen_names:
                        switches.append({
                            "switch_id": d_id,
                            "switch_name": clean_name,
                            "ip": ip or "",
                            "status": status or "unknown",
                            "type": dtype or "switch",
                        })
                        seen_names.add(clean_name.lower())
            finally:
                conn.close()
        except Exception as e:
            print(f"[Warning] Error loading SQLite {sqlite_path}: {e}", file=sys.stderr)
    elif os.path.isfile(json_path):
        try:
            import json
            with open(json_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                devices = data.get("devices", [])
                for d in devices:
                    d_id = d.get("id")
                    name = d.get("name", "").strip()
                    if name and name.lower() not in seen_names:
                        switches.append({
                            "switch_id": d_id,
                            "switch_name": name,
                            "ip": d.get("ip", ""),
                            "status": d.get("status", "unknown"),
                            "type": d.get("type", "switch"),
                        })
                        seen_names.add(name.lower())
        except Exception as e:
            print(f"[Warning] Error loading {json_path}: {e}", file=sys.stderr)

    # Seed list of generic unmanaged switch templates
    seed_switches = [
        {"switch_id": "sw_ns_8p", "switch_name": "NS 8 ports", "type": "unmanaged_switch"},
        {"switch_id": "sw_ns_16p", "switch_name": "NS 16 ports", "type": "unmanaged_switch"},
        {"switch_id": "sw_ns_24p", "switch_name": "NS 24 ports", "type": "unmanaged_switch"},
        {"switch_id": "sw_ns_32p", "switch_name": "NS 32 ports", "type": "unmanaged_switch"},
        {"switch_id": "sw_nomanagement_8p", "switch_name": "nomanagement_switch [8p]", "type": "unmanaged_switch"},
        {"switch_id": "sw_nomanagement_16p", "switch_name": "nomanagement_switch [16p]", "type": "unmanaged_switch"},
    ]

    for s in seed_switches:
        if s["switch_name"].lower() not in seen_names:
            switches.append(s)
            seen_names.add(s["switch_name"].lower())

    return switches


def extract_model_and_bldg(s: str) -> Tuple[str, str]:
    """Helper to extract normalized switch hardware model and building/site number."""
    if not s:
        return "", ""
    norm_s = s.lower().replace(".", "-").replace("_", "-")
    m_pat = r"(?:des\d+-\d+[a-z]*|dgs\d+-\d+[a-z]*|des\d+|dgs\d+|es-12f|ubiquiti-es-12f|zte\d+[a-z]*)"
    m = re.search(m_pat, norm_s)
    model = m.group(0) if m else ""
    if model.startswith("ubiquiti-"):
        model = model.replace("ubiquiti-", "")
    _, bldg = extract_location_and_bldg(norm_s, model)
    return model, bldg


def match_candidate_switch(
    clean_text: str,
    database: List[Dict[str, Any]],
    raw_text: str = "",
    node_status: str = "",
    auto_thresh: float = 0.65,
    suggest_thresh: float = 0.50,
) -> Dict[str, Any]:
    """Find best matching switch in database with model+building bonus scoring."""
    if not clean_text and not raw_text:
        return {
            "matched_switch_id": None,
            "matched_name": "",
            "match_status": "fallback_raw_ocr",
            "confidence_score": 0.0,
            "is_fallback": True,
            "candidates": [],
        }

    # 1. Unmanaged switch port-count matching
    if is_unmanaged_candidate(raw_text, node_status) or is_unmanaged_candidate(clean_text, node_status):
        port_count = extract_unmanaged_port_count(raw_text) or extract_unmanaged_port_count(clean_text)
        if port_count is not None:
            unmanaged_candidates = []
            for sw in database:
                sw_name = sw["switch_name"]
                if is_unmanaged_candidate(sw_name) or sw.get("type") == "unmanaged_switch":
                    db_ports = extract_unmanaged_port_count(sw_name)
                    if db_ports == port_count:
                        prio = 2 if sw_name.upper().startswith("NS ") else 1
                        unmanaged_candidates.append((prio, sw))

            if unmanaged_candidates:
                unmanaged_candidates.sort(key=lambda item: item[0], reverse=True)
                best_sw = unmanaged_candidates[0][1]
                return {
                    "matched_switch_id": best_sw["switch_id"],
                    "matched_name": best_sw["switch_name"],
                    "match_status": "auto_matched",
                    "confidence_score": 0.98,
                    "is_fallback": False,
                    "candidates": [
                        {"switch_id": s["switch_id"], "switch_name": s["switch_name"], "score": 0.98}
                        for _, s in unmanaged_candidates[:3]
                    ],
                }

    # 2. Regular semantic slot matching with exact model + building number bonus (+0.20)
    scored = []
    qm, qb = extract_model_and_bldg(clean_text)
    for sw in database:
        sw_name = sw["switch_name"]
        sc = calculate_matching_score(clean_text, sw_name)
        tm, tb = extract_model_and_bldg(sw_name)
        bonus = 0.0
        if qm and tm and qm == tm and qb and tb and qb == tb:
            bonus = 0.20
        total_sc = round(min(1.0, sc + bonus), 3)
        scored.append((total_sc, sw))

    scored.sort(key=lambda item: item[0], reverse=True)
    best_score, best_sw = scored[0] if scored else (0.0, None)
    second_score = scored[1][0] if len(scored) > 1 else 0.0
    margin = best_score - second_score

    top_candidates = [
        {"switch_id": s["switch_id"], "switch_name": s["switch_name"], "score": sc}
        for sc, s in scored[:3]
    ]

    is_auto = (best_score >= auto_thresh) or (best_score >= 0.55 and margin >= 0.05)
    if is_auto and best_sw is not None:
        return {
            "matched_switch_id": best_sw["switch_id"],
            "matched_name": best_sw["switch_name"],
            "match_status": "auto_matched",
            "confidence_score": best_score,
            "is_fallback": False,
            "candidates": top_candidates,
        }
    elif best_score >= suggest_thresh and best_sw is not None:
        return {
            "matched_switch_id": best_sw["switch_id"],
            "matched_name": best_sw["switch_name"],
            "match_status": "suggested",
            "confidence_score": best_score,
            "is_fallback": False,
            "candidates": top_candidates,
        }
    else:
        return {
            "matched_switch_id": None,
            "matched_name": clean_text,
            "match_status": "fallback_raw_ocr",
            "confidence_score": best_score,
            "is_fallback": True,
            "candidates": top_candidates,
        }


def process_dude_map(
    image_path_or_bytes: Union[str, Path, bytes, bytearray, np.ndarray],
    switch_catalog: Optional[List[Dict[str, Any]]] = None,
    engine_type: Optional[str] = None,
    engine: Optional[Any] = None,
) -> Dict[str, Any]:
    """
    Final integrated pipeline for The Dude Map OCR recognition (Steps 1, 2, 3, 4).
    Returns Step 4 JSON Output Contract.
    """
    img = _load_image(image_path_or_bytes)
    img_h, img_w = img.shape[:2]

    # Step 1: Detect node ROIs
    detection_res = detect_node_rois(img, as_contract=True)
    detected_hosts = detection_res["hosts"]

    # Step 2: Initialize OCR engine if not provided
    if engine is None or engine_type is None:
        engine_type, engine = init_ocr_engine()

    # Step 3: Switch Database
    if switch_catalog is None:
        switch_catalog = load_switch_database()

    hosts_output = []
    auto_matched_count = 0
    unmatched_fallback_count = 0

    for node in detected_hosts:
        temp_id = node["temp_id"]
        node_type = node["type"]
        status = node["status"]
        bbox = node["bbox"]
        ocr_crop = node["ocr_crop"]

        # 2. Crop preprocessing & text extraction
        prep_img = preprocess_crop_for_ocr(img, ocr_crop)
        raw_crop = None
        if engine_type == "easyocr":
            cx = max(0, min(int(round(ocr_crop["x"])), img_w - 1))
            cy = max(0, min(int(round(ocr_crop["y"])), img_h - 1))
            cw = max(1, min(int(round(ocr_crop["width"])), img_w - cx))
            ch = max(1, min(int(round(ocr_crop["height"])), img_h - cy))
            raw_crop = cv2.copyMakeBorder(
                img[cy : cy + ch, cx : cx + cw], 6, 6, 6, 6, cv2.BORDER_CONSTANT, value=[255, 255, 255]
            )

        raw_text = extract_raw_text(engine_type, engine, prep_img, raw_crop=raw_crop)

        # 3. Normalization & semantic slot matching
        alias, clean_token = normalize_ocr_string(raw_text)

        # Filter out noise nodes with empty or negligible text (< 2 chars)
        if len(clean_token.strip()) < 2:
            continue

        match_info = match_candidate_switch(
            clean_token,
            switch_catalog,
            raw_text=raw_text,
            node_status=status,
        )

        if match_info["match_status"] == "auto_matched":
            auto_matched_count += 1
        elif match_info["match_status"] == "fallback_raw_ocr":
            unmatched_fallback_count += 1

        assigned_id = f"host_{len(hosts_output) + 1}"
        hosts_output.append({
            "temp_id": assigned_id,
            "type": node_type,
            "status": status,
            "bbox": bbox,
            "ocr_crop": ocr_crop,
            "ocr_result": {
                "raw_text": raw_text,
                "building_alias": alias,
                "clean_system_name": clean_token,
                "canonical_normalized": clean_token,
                "ocr_confidence": 0.95 if raw_text else 0.0,
            },
            "db_match": {
                "matched_switch_id": match_info["matched_switch_id"],
                "db_switch_name": match_info["matched_name"] if not match_info["is_fallback"] else None,
                "matched_name": match_info["matched_name"],
                "match_status": match_info["match_status"],
                "confidence_score": match_info["confidence_score"],
                "is_fallback_name": match_info["is_fallback"],
                "candidates": match_info["candidates"],
            },
        })

    return {
        "map_metadata": {
            "image_width": img_w,
            "image_height": img_h,
            "detected_hosts_count": len(hosts_output),
            "auto_matched_count": auto_matched_count,
            "unmatched_fallback_count": unmatched_fallback_count,
        },
        "hosts": hosts_output,
    }


if __name__ == "__main__":
    import argparse
    import json
    import sys

    if sys.platform == "win32":
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
            sys.stderr.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    parser = argparse.ArgumentParser(description="The Dude Map OCR Service")
    parser.add_argument("image_path", help="Path to map image file")
    parser.add_argument("--catalog", default=None, help="Optional path to custom switch catalog JSON")
    args = parser.parse_args()

    custom_cat = None
    if args.catalog and os.path.isfile(args.catalog):
        try:
            with open(args.catalog, "r", encoding="utf-8") as f:
                custom_cat = json.load(f)
        except Exception as e:
            print(f"[Warning] Failed to load catalog from {args.catalog}: {e}", file=sys.stderr)

    try:
        res = process_dude_map(args.image_path, switch_catalog=custom_cat)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    except Exception as e:
        sys.stderr.write(f"[OCR_SERVICE_ERROR] Execution error: {e}\n")
        sys.exit(1)


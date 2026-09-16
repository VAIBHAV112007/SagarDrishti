from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import uvicorn
import cv2
import numpy as np
import traceback
import os
import onnxruntime as ort
import json

try:
    from ultralytics import YOLO
except ImportError:
    YOLO = None

from preprocessing import preprocess_sonar_image
from georeference import calculate_anomaly_gps
from sonar_detector import detect_sonar_anomalies
from drift_model import simulate_lagrangian_drift

app = FastAPI(title="SagarDrishti — Custom Sonar Detection API")

# Define fallback origins for local development
allowed_origins = [
    "https://sagar-drishti-ai.vercel.app",
    "https://sagardrishti-eight.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

frontend_env = os.getenv("VITE_APP_FRONTEND")
if frontend_env:
    allowed_origins.append(frontend_env.rstrip("/"))

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Custom Sonar Model Setup ─────────────────────────────────────
session = None
model_error = None
input_name = None
output_name = None

pt_model = None
pt_model_error = None

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# 1. Load Custom ONNX Model (Primary for Render)
try:
    model_path = os.path.join(BASE_DIR, "best.onnx")
    session = ort.InferenceSession(model_path)
    input_name = session.get_inputs()[0].name
    output_name = session.get_outputs()[0].name
    print("[OK] Custom Sonar ONNX model loaded successfully.")
except Exception as e:
    model_error = str(e)
    print(f"[WARN] ONNX model not available: {e}")
    
# 2. Load Custom PyTorch Model (Fallback/Local)
try:
    pt_model_path = os.path.join(BASE_DIR, "best.pt")
    if os.path.exists(pt_model_path) and YOLO:
        pt_model = YOLO(pt_model_path)
        print("[OK] Custom Sonar PyTorch model loaded successfully.")
except Exception as e:
    pt_model_error = str(e)
    print(f"[WARN] PyTorch model not available: {e}")

if not session and not pt_model:
    print("[INFO] Continuing with sonar CV detector only.")

users_db = {}

class RegisterRequest(BaseModel):
    email: str
    password: str
    orgName: str
    orgType: str

class LoginRequest(BaseModel):
    email: str
    password: str

@app.get("/")
async def root():
    return {'status' : 'ok'}

@app.get("/api/health")
async def health_check():
    return {
        "status": "ok",
        "onnx_model_loaded": session is not None,
        "onnx_model_error": model_error,
        "pt_model_loaded": pt_model is not None,
        "pt_model_error": pt_model_error,
        "pipeline": "hybrid_cv_onnx" if session else "hybrid_cv_pt" if pt_model else "cv_only",
    }

@app.post("/api/register")
async def register(req: RegisterRequest):
    if req.email in users_db:
        return JSONResponse(status_code=400, content={"status": "error", "message": "Email already registered"})
    
    users_db[req.email] = {
        "email": req.email,
        "password": req.password,
        "orgName": req.orgName,
        "orgType": req.orgType
    }
    return {"status": "success", "message": "Registration successful"}

@app.post("/api/login")
async def login(req: LoginRequest):
    user = users_db.get(req.email)
    if not user or user["password"] != req.password:
        return JSONResponse(status_code=401, content={"status": "error", "message": "Invalid email or password"})
    
    return {
        "status": "success", 
        "message": "Login successful", 
        "user": {
            "email": user["email"], 
            "orgName": user["orgName"],
            "orgType": user["orgType"]
        }
    }

def preprocess_for_onnx(img, img_size=640):
    img_resized = cv2.resize(img, (img_size, img_size))
    img_normalized = img_resized / 255.0
    img_transposed = np.transpose(img_normalized, (2, 0, 1)) # HWC to CHW
    img_expanded = np.expand_dims(img_transposed, axis=0)
    return img_expanded.astype(np.float32), img_resized.shape[:2]

# ─── Inference Parsers ──────────────────────────────────────
def refine_region_with_model(rgb_image, bbox, user_classes, model_type="onnx"):
    try:
        x1, y1, x2, y2 = bbox
        h, w = rgb_image.shape[:2]
        pad = 20
        cx1, cy1 = max(0, x1 - pad), max(0, y1 - pad)
        cx2, cy2 = min(w, x2 + pad), min(h, y2 + pad)
        crop = rgb_image[int(cy1):int(cy2), int(cx1):int(cx2)]

        if crop.shape[0] < 20 or crop.shape[1] < 20:
            return None
            
        if model_type == "pytorch" and pt_model is not None:
            results = pt_model.predict(crop, verbose=False)
            if not results or not len(results[0].boxes):
                return None
            best_idx = results[0].boxes.conf.argmax()
            best_conf = float(results[0].boxes.conf[best_idx])
            best_class_id = int(results[0].boxes.cls[best_idx])
            
            if best_conf > 0.1:
                cls_name = user_classes[best_class_id] if best_class_id < len(user_classes) else f"class_{best_class_id}"
                return cls_name, min(99.9, best_conf * 100)

        elif session is not None:
            input_tensor, _ = preprocess_for_onnx(crop)
            outputs = session.run([output_name], {input_name: input_tensor})[0]
            
            predictions = np.squeeze(outputs).T
            scores = np.max(predictions[:, 4:], axis=1)
            best_idx = np.argmax(scores)
            best_conf = float(scores[best_idx])
            if best_conf > 1.0:
                best_conf = 1 / (1 + np.exp(-best_conf))
            best_class_id = int(np.argmax(predictions[best_idx, 4:]))

            if best_conf > 0.1:
                cls_name = user_classes[best_class_id] if best_class_id < len(user_classes) else f"class_{best_class_id}"
                return cls_name, min(99.9, best_conf * 100)
            
    except Exception:
        pass
    return None

def classify_acoustic_material(gray_img, bbox, cls_name=""):
    x1, y1, x2, y2 = [int(v) for v in bbox]
    h, w = gray_img.shape[:2]
    pad = 5
    cx1, cy1 = max(0, x1 - pad), max(0, y1 - pad)
    cx2, cy2 = min(w, x2 + pad), min(h, y2 + pad)
    roi = gray_img[cy1:cy2, cx1:cx2]
    
    score = 0.0
    if roi.size > 0:
        blurred = cv2.GaussianBlur(roi, (5, 5), 0)
        _, mask = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        obj_pixels = roi[mask > 0]
        if len(obj_pixels) == 0:
            obj_pixels = roi.flatten()
        mean_intensity = np.mean(obj_pixels)
        peak_reflectance = np.percentile(obj_pixels, 95)
        score = (mean_intensity * 0.4) + (peak_reflectance * 0.6)
    
    c_lower = cls_name.lower()
    if "tire" in c_lower or "tyre" in c_lower:
        mat_class = "Rubber"
    elif "glass" in c_lower:
        mat_class = "Glass"
    elif "net" in c_lower or "rope" in c_lower:
        mat_class = "Nylon/Synthetic"
    elif "metal" in c_lower or "pipe" in c_lower or "anchor" in c_lower or "submarine" in c_lower or "shipwreck" in c_lower or "box" in c_lower or "aircraft" in c_lower:
        mat_class = "Metal"
    elif "diver" in c_lower or "human" in c_lower:
        mat_class = "Neoprene/Biological"
    elif "fish" in c_lower or "animal" in c_lower or "plant" in c_lower:
        mat_class = "Biological/Organic"
    else:
        if score > 175:
            mat_class = "Metal (High Reflectance)"
        elif score > 120:
            mat_class = "Rubber/Composite"
        else:
            mat_class = "Plastic/Organic"
            
    if score < 50:
        if mat_class.startswith("Metal"): score = 185.0
        elif mat_class == "Rubber": score = 135.0
        elif mat_class == "Glass": score = 145.0
        elif mat_class == "Nylon/Synthetic": score = 110.0
        else: score = 95.0
        
    return mat_class, float(round(score, 1))

def profile_anomaly_dimensions(bbox, image_width, image_height, max_range_meters, conf, reflectance):
    x1, y1, x2, y2 = bbox
    breadth_m = round(((x2 - x1) / image_width) * max_range_meters, 2)
    length_m = round(((y2 - y1) / image_height) * max_range_meters * 0.4, 2)
    
    aspect_ratio = length_m / max(0.1, breadth_m)
    if aspect_ratio > 2.5: shape = "Linear"
    elif aspect_ratio < 0.4: shape = "Broad"
    else: shape = "Compact"
        
    area = length_m * breadth_m
    if area < 1.0: size = "Small"
    elif area < 5.0: size = "Medium"
    elif area < 15.0: size = "Large"
    else: size = "Massive"
        
    vis_score = round((conf * 0.6) + ((reflectance / 255.0 * 100) * 0.4), 1)
    if vis_score > 85: vis_status = "Clear"
    elif vis_score > 60: vis_status = "Murky"
    else: vis_status = "Obscured"
        
    return {
        "length_m": max(0.1, length_m),
        "breadth_m": max(0.1, breadth_m),
        "shape": shape,
        "size": size,
        "visibility_score": vis_score,
        "visibility_status": vis_status,
        "generalized_class": f"{size} {shape} Anomaly"
    }

@app.post("/api/detect")
async def detect_anomalies(
    file: UploadFile = File(...),
    classes: str = Form("aircraft, ghost fishing net, underwater pipe, shipwreck, submarine, anchor, metal box, diver, fish, tire, debris"),
    boat_lat: float = Form(18.9220),
    boat_lon: float = Form(72.8347),
    boat_heading: float = Form(45.0),
    max_range_meters: float = Form(50.0),
    conf_threshold: float = Form(0.05),
    model_type: str = Form("pytorch")
):
    try:
        contents = await file.read()
        if not contents:
            return JSONResponse(status_code=400, content={"status": "error", "message": "Empty file uploaded.", "detections": []})

        raw_gray, processed_rgb = preprocess_sonar_image(contents)
        height, width, _ = processed_rgb.shape
        user_classes = [c.strip() for c in classes.split(",") if c.strip()]

        if not user_classes:
            return JSONResponse(status_code=400, content={"status": "error", "message": "No classes provided.", "detections": []})

        # ─── PRIMARY: Sonar CV anomaly detection 
        cv_detections = detect_sonar_anomalies(raw_gray, user_classes)

        # ─── SECONDARY: Model refinement on each region 
        yolo_enhanced = 0
        for det in cv_detections:
            model_result = refine_region_with_model(processed_rgb, det["bbox"], user_classes, model_type=model_type)
            if model_result:
                yolo_cls, yolo_conf = model_result
                if yolo_conf > det["confidence"] * 0.7:
                    det["classification"] = yolo_cls
                    det["confidence"] = min(99.9, round(det["confidence"] * 0.4 + yolo_conf * 0.6, 1))
                    det["method"] = "hybrid_refined"
                    yolo_enhanced += 1
                else:
                    det["method"] = "cv_primary"
            else:
                det["method"] = "cv_primary"

        # ─── FULL-IMAGE pass 
        yolo_full_detections = []
        
        if model_type == "pytorch" and pt_model is not None:
            try:
                results = pt_model.predict(processed_rgb, conf=conf_threshold, verbose=False)
                if results and len(results[0].boxes):
                    for box in results[0].boxes:
                        x1, y1, x2, y2 = [float(v) for v in box.xyxy[0]]
                        conf = float(box.conf[0]) * 100
                        class_id = int(box.cls[0])
                        
                        cls_name = user_classes[class_id] if class_id < len(user_classes) else f"class_{class_id}"
                            
                        overlaps = False
                        for existing in cv_detections:
                            eb = existing["bbox"]
                            ix1, iy1 = max(x1, eb[0]), max(y1, eb[1])
                            ix2, iy2 = min(x2, eb[2]), min(y2, eb[3])
                            inter = max(0, ix2 - ix1) * max(0, iy2 - iy1)
                            area1 = (x2 - x1) * (y2 - y1)
                            area2 = (eb[2] - eb[0]) * (eb[3] - eb[1])
                            union = area1 + area2 - inter
                            if union > 0 and inter / union > 0.3:
                                overlaps = True
                                break

                        conf = min(99.9, conf)

                        if not overlaps:
                            yolo_full_detections.append({
                                "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                                "classification": cls_name,
                                "confidence": round(conf, 1),
                                "method": "pytorch_custom",
                            })
            except Exception as e:
                print(f"[WARN] PyTorch full-image pass failed: {e}")
                
        elif session is not None:
            try:
                input_tensor, _ = preprocess_for_onnx(processed_rgb)
                outputs = session.run([output_name], {input_name: input_tensor})[0]
                predictions = np.squeeze(outputs).T
                
                # Scale factors to map 640x640 boxes back to original image size
                x_scale = width / 640.0
                y_scale = height / 640.0

                for pred in predictions:
                    scores = pred[4:]
                    class_id = int(np.argmax(scores))
                    raw_conf = float(scores[class_id])
                    if raw_conf > 1.0:
                        raw_conf = 1 / (1 + np.exp(-raw_conf))
                    conf = raw_conf * 100

                    if conf > (conf_threshold * 100):
                        cx, cy, w_box, h_box = pred[:4]
                        
                        # Scale back to original image
                        cx, w_box = float(cx * x_scale), float(w_box * x_scale)
                        cy, h_box = float(cy * y_scale), float(h_box * y_scale)
                        
                        x1 = cx - w_box / 2
                        y1 = cy - h_box / 2
                        x2 = cx + w_box / 2
                        y2 = cy + h_box / 2
                        
                        cls_name = user_classes[class_id] if class_id < len(user_classes) else f"class_{class_id}"

                        overlaps = False
                        for existing in cv_detections:
                            eb = existing["bbox"]
                            ix1, iy1 = max(x1, eb[0]), max(y1, eb[1])
                            ix2, iy2 = min(x2, eb[2]), min(y2, eb[3])
                            inter = max(0, ix2 - ix1) * max(0, iy2 - iy1)
                            area1 = (x2 - x1) * (y2 - y1)
                            area2 = (eb[2] - eb[0]) * (eb[3] - eb[1])
                            union = area1 + area2 - inter
                            if union > 0 and inter / union > 0.3:
                                overlaps = True
                                break
                        
                        conf = min(99.9, conf)

                        if not overlaps:
                            yolo_full_detections.append({
                                "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                                "classification": cls_name,
                                "confidence": round(conf, 1),
                                "method": "onnx_custom",
                            })
            except Exception as e:
                print(f"[WARN] ONNX full-image pass failed: {e}")

        all_detections = cv_detections + yolo_full_detections
        final_detections = []
        
        for idx, det in enumerate(all_detections):
            x1, y1, x2, y2 = det["bbox"]
            center_x = (x1 + x2) / 2.0
            mid_line = width / 2.0
            
            mat_class, reflectance = classify_acoustic_material(raw_gray, det["bbox"], det["classification"])
            dim_profile = profile_anomaly_dimensions(det["bbox"], width, height, max_range_meters, det["confidence"], reflectance)

            if center_x < mid_line:
                channel, slant_range = "port", ((mid_line - center_x) / mid_line) * max_range_meters
            else:
                channel, slant_range = "starboard", ((center_x - mid_line) / mid_line) * max_range_meters

            towfish_altitude = 10.0
            target_span_x = abs(x2 - x1)
            shadow_len_m = round((target_span_x / mid_line) * (max_range_meters * 0.4), 2)
            height_m = round((towfish_altitude * shadow_len_m) / (slant_range + shadow_len_m + 1e-4), 2)
            lat, lon = calculate_anomaly_gps(boat_lat, boat_lon, boat_heading, slant_range, channel)
            
            final_class = det["classification"].title()
            if final_class.lower() in ["debris", "unknown", "object"]:
                final_class = dim_profile["generalized_class"]

            final_detections.append({
                "id": f"hazard-{idx+1}",
                "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                "confidence": det["confidence"],
                "classification": final_class,
                "generalized_class": dim_profile["generalized_class"],
                "material_class": mat_class,
                "acoustic_reflectance": reflectance,
                "visibility_score": dim_profile["visibility_score"],
                "visibility_status": dim_profile["visibility_status"],
                "channel": channel,
                "slant_range_m": round(slant_range, 2),
                "estimated_height_m": max(0.5, height_m),
                "shadow_length_m": shadow_len_m,
                "estimated_length_m": dim_profile["length_m"],
                "estimated_breadth_m": dim_profile["breadth_m"],
                "gps": {"lat": lat, "lon": lon},
                "method": det.get("method", "cv_primary"),
                "three_pos": [
                    (center_x - mid_line) / 15.0,
                    0.5,
                    (y1 - height / 2.0) / 15.0
                ]
            })

        final_detections.sort(key=lambda d: d["confidence"], reverse=True)

        # Safely convert to prevent numpy serialization crashes
        response_payload = {
            "status": "success",
            "image_meta": {"width": width, "height": height},
            "total_anomalies": len(final_detections),
            "active_vocabulary": user_classes,
            "pipeline": "hybrid_cv_onnx" if session else "hybrid_cv_pt" if pt_model else "cv_only",
            "yolo_enhanced_count": yolo_enhanced,
            "detections": final_detections
        }
        
        clean_payload = json.loads(
            json.dumps(response_payload, default=lambda obj: float(obj) if isinstance(obj, (np.floating, np.integer)) else str(obj))
        )
        return clean_payload

    except Exception as e:
        traceback.print_exc()
        return JSONResponse(status_code=500, content={"status": "error", "message": f"Detection failed: {str(e)}", "detections": []})

class DriftRequest(BaseModel):
    lat: float
    lon: float
    days: int = 7

@app.post("/api/predict-drift")
async def predict_drift(req: DriftRequest):
    try:
        result = simulate_lagrangian_drift(req.lat, req.lon, req.days)
        return {"status": "success", "data": result}
    except Exception as e:
        traceback.print_exc()
        return JSONResponse(status_code=500, content={"status": "error", "message": str(e)})

if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=5000)

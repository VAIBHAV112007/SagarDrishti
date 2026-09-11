from ultralytics import YOLO

# Use standard YOLOv8 nano instead of YOLO-World
model = YOLO("yolov8n.pt") 
model.export(format="onnx", imgsz=640)
# Sagardrishti-AI

Sagardrishti-AI is an advanced marine and subsea hazard detection system. It leverages cutting-edge computer vision (YOLO) and 3D data visualization to identify, track, and profile underwater debris, submarines, shipwrecks, and other targets using sonar and optical data.

## 🏗 Architecture

The project follows a decoupled **Client-Server Architecture**:

1. **Frontend (Client)**: A modern, highly interactive React SPA (Single Page Application) that provides operators with a real-time 3D bathymetric environment, interactive 2D geospatial maps, and detailed target profiling dashboards.
2. **Backend (API + AI)**: A high-performance Python FastAPI server responsible for processing incoming sonar/image data, running deep learning inference using YOLO models, and serving detection metadata (confidence, bounding boxes, target classification) back to the frontend.

## 💻 Tech Stack

### Frontend
* **Core Framework**: React 18, Vite
* **3D Visualization**: Three.js, `@react-three/fiber`, `@react-three/drei`
* **Styling & UI**: Tailwind CSS v4, Lucide React (Icons)
* **Geospatial Mapping**: Leaflet, `react-leaflet`
* **Data Fetching**: Axios
* **Report Generation**: `jspdf`, `jspdf-autotable`

### Backend
* **Core Framework**: Python, FastAPI
* **Server**: Uvicorn
* **Machine Learning / CV**: Ultralytics YOLO (Object Detection)

## 🚀 Getting Started

### Backend Setup
1. Navigate to the `backend/` directory.
2. Install Python dependencies: `pip install -r requirements.txt`
3. Run the FastAPI server: `python main.py`

### Frontend Setup
1. Navigate to the `frontend/` directory.
2. Install Node dependencies: `npm install`
3. Start the Vite development server: `npm run dev`

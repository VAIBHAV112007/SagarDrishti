import React, { useState, useEffect } from 'react';
import {
  X,
  FileText,
  FileJson,
  FileSpreadsheet,
  Download,
  Loader2,
  CheckSquare,
  Square,
  Compass,
  ShieldAlert,
  Waves,
  Layers,
  Info
} from 'lucide-react';
import axios from 'axios';

export default function ExportDossierModal({
  isOpen,
  onClose,
  missionMetadata = {},
  detections = [],
  driftData = null,
  previewUrl = null,
  apiBase = 'http://127.0.0.1:5000'
}) {
  const [selectedFormat, setSelectedFormat] = useState('pdf'); // 'pdf' | 'json' | 'csv'
  const [sections, setSections] = useState({
    metadata: true,
    targets: true,
    imagery: true,
    drift: true,
    triage: true
  });
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState(null);

  // Automatically uncheck & disable imagery section when CSV format is selected
  useEffect(() => {
    if (selectedFormat === 'csv') {
      setSections(prev => ({ ...prev, imagery: false }));
    }
  }, [selectedFormat]);

  if (!isOpen) return null;

  const handleSectionToggle = (key) => {
    if (selectedFormat === 'csv' && key === 'imagery') return; // disabled for CSV
    setSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSelectAll = () => {
    setSections({
      metadata: true,
      targets: true,
      imagery: selectedFormat !== 'csv',
      drift: true,
      triage: true
    });
  };

  const handleDeselectAll = () => {
    setSections({
      metadata: false,
      targets: false,
      imagery: false,
      drift: false,
      triage: false
    });
  };

  const captureImageBase64 = async () => {
    if (previewUrl) {
      try {
        const img = new Image();
        img.crossOrigin = 'Anonymous';
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = previewUrl;
        });

        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width || 640;
        canvas.height = img.naturalHeight || img.height || 480;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return canvas.toDataURL('image/jpeg', 0.85);
      } catch (e) {
        console.warn('Could not encode previewUrl image:', e);
      }
    }

    try {
      const canvasEl = document.querySelector('canvas');
      if (canvasEl && typeof canvasEl.toDataURL === 'function') {
        return canvasEl.toDataURL('image/png');
      }
    } catch (e) {
      console.warn('Canvas capture fallback failed:', e);
    }

    return null;
  };

  const handleGenerateAndDownload = async () => {
    setIsExporting(true);
    setExportError(null);

    try {
      const includedSectionsList = Object.keys(sections).filter(k => sections[k]);

      let imageBase64 = null;
      if (sections.imagery && selectedFormat !== 'csv') {
        imageBase64 = await captureImageBase64();
      }

      const payload = {
        format: selectedFormat,
        included_sections: includedSectionsList,
        mission_metadata: {
          survey_area: missionMetadata.surveyArea || 'Sector A-17 Zone',
          sonar_frequency: missionMetadata.frequency || '50 kHz',
          swath_range: missionMetadata.range || '50 m Slant Width',
          neural_engine: missionMetadata.model || 'Int8 Quantized YOLO',
          latitude: missionMetadata.latitude || 18.9220,
          longitude: missionMetadata.longitude || 72.8347,
          towfish_altitude: 10.0,
          heading: 45.0,
          ...missionMetadata
        },
        detections: detections.map((d, i) => ({
          id: d.id || `hazard-${i + 1}`,
          classification: d.classification || d.class || 'Unknown Anomaly',
          confidence: typeof d.confidence === 'number' ? d.confidence : 88.5,
          estimated_length_m: d.estimated_length_m || d.length_m || 1.5,
          estimated_breadth_m: d.estimated_breadth_m || d.breadth_m || d.width_m || 1.0,
          acoustic_reflectance: d.acoustic_reflectance || d.reflectance || 140.0,
          material_class: d.material_class || d.material || 'Metal',
          slant_range_m: d.slant_range_m || d.slantRange || 15.0,
          gps: d.gps || { lat: d.lat || 18.9220, lon: d.lon || 72.8347 },
          visibility_status: d.visibility_status || 'Clear'
        })),
        drift_data: driftData || {
          current_speed: 1.4,
          drift_bearing: 125.0,
          drift_radius_km: 3.8
        },
        image_base64: imageBase64
      };

      const response = await axios.post(`${apiBase}/api/export/dossier`, payload, {
        responseType: 'blob',
        timeout: 60000
      });

      const ext = selectedFormat === 'pdf' ? 'pdf' : selectedFormat === 'csv' ? 'csv' : 'json';
      const mime = selectedFormat === 'pdf' ? 'application/pdf' : selectedFormat === 'csv' ? 'text/csv' : 'application/json';
      
      const blob = new Blob([response.data], { type: mime });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 15);
      link.setAttribute('download', `SagarDrishti_Mission_Dossier_${timestamp}.${ext}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      onClose();
    } catch (err) {
      console.error('Dossier Export Error:', err);
      setExportError(err.response?.data?.message || err.message || 'Failed to generate dossier export.');
    } finally {
      setIsExporting(false);
    }
  };

  const formats = [
    {
      id: 'pdf',
      name: 'PDF Document',
      subtitle: 'Tactical Briefing Dossier',
      description: 'Comprehensive formatted dossier with visual figures, executive summary, and naval risk stamps.',
      icon: FileText,
      badge: 'RECOMMENDED'
    },
    {
      id: 'json',
      name: 'JSON / GeoJSON',
      subtitle: 'GIS & Mission Replay',
      description: 'Machine-readable structured payload containing geospatial coordinates, raw detection vectors, and drift points.',
      icon: FileJson,
      badge: 'GIS PAYLOAD'
    },
    {
      id: 'csv',
      name: 'CSV Spreadsheet',
      subtitle: 'Hydrographic Survey Log',
      description: 'Tabular format ideal for Excel/GIS importing (Target ID, Coordinates, Class, Conf, Dimensions, Reflectance).',
      icon: FileSpreadsheet,
      badge: 'TABULAR'
    }
  ];

  const moduleToggles = [
    {
      key: 'metadata',
      title: 'Mission & Hydrographic Metadata',
      description: 'Timestamp, survey coordinates, towfish altitude, acoustic range',
      icon: Layers
    },
    {
      key: 'targets',
      title: 'Acoustic Target Acquisitions',
      description: 'YOLO target classifications, OpenCV metric dimensions (L × W), acoustic reflectance, material profile',
      icon: Compass
    },
    {
      key: 'imagery',
      title: 'Visual Sonar Waterfall Imagery',
      description: 'Embedded 2D hydro-acoustic sonar waterfall scan with bounding box overlays',
      disabled: selectedFormat === 'csv',
      disabledNote: 'Disabled for CSV export format',
      icon: Waves
    },
    {
      key: 'drift',
      title: 'Hydrodynamic Drift Predictions',
      description: 'Surface current speed, drift bearing, projected coordinates from Open-Meteo',
      icon: Waves
    },
    {
      key: 'triage',
      title: 'Navigational Hazard Triage',
      description: 'Priority ranking, clearance depth alert, salvage & recovery recommendation',
      icon: ShieldAlert
    }
  ];

  const FormatIcon = selectedFormat === 'pdf' ? FileText : selectedFormat === 'csv' ? FileSpreadsheet : FileJson;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl bg-white border-2 border-blue-200 rounded-2xl shadow-2xl overflow-hidden text-slate-800 my-8 transition-all"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between p-6 border-b border-blue-100 bg-slate-50/80">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse"></div>
              <h2 className="text-lg font-black tracking-wider text-slate-800 uppercase">
                MISSION OPERATION DOSSIER EXPORT
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              Select output format, sensor layers, and intelligence modules.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-100 border border-slate-200 transition cursor-pointer"
            title="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto custom-scrollbar">
          {/* 1. Format Selection */}
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 block">
              1. Output Format Selection
            </label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {formats.map(fmt => {
                const IconComp = fmt.icon;
                const isSelected = selectedFormat === fmt.id;
                return (
                  <div
                    key={fmt.id}
                    onClick={() => setSelectedFormat(fmt.id)}
                    className={`relative p-4 rounded-xl transition-all cursor-pointer flex flex-col justify-between ${
                      isSelected
                        ? 'bg-blue-50/80 border-2 border-blue-500 text-slate-900 shadow-md shadow-blue-500/10'
                        : 'bg-white border border-slate-200 text-slate-700 hover:border-blue-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <div>
                      <div className="flex justify-between items-start mb-2">
                        <div className={`p-2 rounded-lg ${isSelected ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600'}`}>
                          <IconComp className="w-5 h-5" />
                        </div>
                        {fmt.badge && (
                          <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded-full ${
                            isSelected ? 'bg-blue-100 text-blue-700 border border-blue-200' : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}>
                            {fmt.badge}
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-sm tracking-tight text-slate-900">{fmt.name}</h3>
                      <p className="text-[11px] font-bold text-blue-600 mb-1.5">{fmt.subtitle}</p>
                      <p className="text-[11px] text-slate-500 leading-snug">{fmt.description}</p>
                    </div>

                    <div className="mt-3 pt-2 border-t border-slate-200/80 flex items-center gap-2 text-xs font-semibold">
                      <div className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                        isSelected ? 'border-blue-600 bg-blue-600' : 'border-slate-300'
                      }`}>
                        {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white"></div>}
                      </div>
                      <span className={isSelected ? 'text-blue-700 font-bold' : 'text-slate-500'}>
                        {isSelected ? 'Selected' : 'Select'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Modular Section Toggles */}
          <div>
            <div className="flex justify-between items-center mb-3">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                2. Modular Section Toggles
              </label>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-blue-600 hover:text-blue-700 transition cursor-pointer font-bold"
                >
                  Select All
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={handleDeselectAll}
                  className="text-slate-500 hover:text-slate-700 transition cursor-pointer font-medium"
                >
                  Deselect All
                </button>
              </div>
            </div>

            <div className="space-y-2 bg-slate-50/80 p-3 rounded-xl border border-blue-100">
              {moduleToggles.map(mod => {
                const isChecked = sections[mod.key] && !mod.disabled;
                const ModIcon = mod.icon;
                return (
                  <div
                    key={mod.key}
                    onClick={() => handleSectionToggle(mod.key)}
                    className={`flex items-start gap-3 p-3 rounded-lg border transition-colors ${
                      mod.disabled
                        ? 'opacity-50 bg-slate-100/60 border-slate-200 cursor-not-allowed'
                        : isChecked
                        ? 'bg-white border-2 border-blue-500 text-slate-900 shadow-sm cursor-pointer'
                        : 'bg-white border border-slate-200 text-slate-600 hover:border-blue-200 cursor-pointer'
                    }`}
                  >
                    <div className="mt-0.5">
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-blue-600" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <ModIcon className={`w-3.5 h-3.5 ${isChecked ? 'text-blue-600' : 'text-slate-400'}`} />
                        <span className={`text-xs font-bold ${isChecked ? 'text-slate-900' : 'text-slate-600'}`}>
                          {mod.title}
                        </span>
                        {mod.disabled && (
                          <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            {mod.disabledNote}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-tight">
                        {mod.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Error display if export fails */}
          {exportError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-red-600" />
              <span>{exportError}</span>
            </div>
          )}
        </div>

        {/* Footer Action Buttons */}
        <div className="flex items-center justify-between p-6 border-t border-blue-100 bg-slate-50/80">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Info className="w-4 h-4 text-blue-600" />
            <span>Format: <strong className="text-slate-900 uppercase font-bold">{selectedFormat}</strong> | {Object.values(sections).filter(Boolean).length} Module(s) Active</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              className="px-4 py-2 rounded-lg text-xs font-bold text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 transition cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleGenerateAndDownload}
              disabled={isExporting || Object.values(sections).filter(Boolean).length === 0}
              className="px-5 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-2 shadow-md shadow-blue-600/20 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  Generating Dossier...
                </>
              ) : (
                <>
                  <FormatIcon className="w-4 h-4" />
                  Generate & Download {selectedFormat.toUpperCase()}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

import React, { useState, useMemo, useRef, useContext } from 'react';
import { Download, Upload, Target, CheckSquare, Square, AlertTriangle, Trash2 } from 'lucide-react';
import { MissionContext } from '../context/MissionContext';

const getRealWorldHarmfulness = (classification) => {
  if (!classification) return 5.0;
  const c = classification.toLowerCase();
  if (c.includes('net') || c.includes('ordnance') || c.includes('bomb') || c.includes('nuclear') || c.includes('chemical')) return 9.5;
  if (c.includes('submarine') || c.includes('shipwreck') || c.includes('wreck')) return 8.5;
  if (c.includes('tyre') || c.includes('tire') || c.includes('plastic') || c.includes('battery')) return 8.0;
  if (c.includes('anchor') || c.includes('metal')) return 6.5;
  if (c.includes('glass') || c.includes('bottle')) return 5.5;
  if (c.includes('pipe') || c.includes('cable')) return 6.0;
  if (c.includes('debris') || c.includes('wood')) return 4.0;
  return 5.0; // default
};

const getLightweightness = (classification) => {
  if (!classification) return 5.0;
  const c = classification.toLowerCase();
  if (c.includes('plastic') || c.includes('net') || c.includes('wood') || c.includes('glass') || c.includes('bottle')) return 9.0;
  if (c.includes('tyre') || c.includes('tire') || c.includes('cable') || c.includes('pipe')) return 6.0;
  if (c.includes('metal') || c.includes('anchor') || c.includes('shipwreck') || c.includes('submarine') || c.includes('ordnance') || c.includes('bomb')) return 2.0;
  return 5.0;
};

const getEcologicalRisk = (classification) => {
  if (!classification) return 5.0;
  const c = classification.toLowerCase();
  if (c.includes('nuclear') || c.includes('chemical') || c.includes('oil') || c.includes('battery')) return 10.0;
  if (c.includes('net') || c.includes('plastic')) return 8.5;
  if (c.includes('tyre') || c.includes('tire')) return 7.0;
  if (c.includes('ordnance') || c.includes('bomb')) return 9.0;
  if (c.includes('shipwreck') || c.includes('submarine')) return 6.0;
  if (c.includes('metal') || c.includes('anchor') || c.includes('wood') || c.includes('glass') || c.includes('bottle')) return 4.0;
  return 5.0;
};

const calculatePriority = (harmfulness, lightweightness, depth, ecologicalRisk, confidence, id) => {
  // harmfulness (0-10) * 3 = max 30
  // lightweightness (0-10) * 2 = max 20 
  // depth (meters) * 2 = max 10 (approx)
  // ecologicalRisk (0-10) * 3 = max 30
  // confidence (0-100) * 0.1 = max 10
  const score = (parseFloat(harmfulness) * 3) 
              + (parseFloat(lightweightness) * 2) 
              + (parseFloat(depth) * 2) 
              + (parseFloat(ecologicalRisk) * 3) 
              + (parseFloat(confidence || 0) * 0.1);
              
  const tieBreaker = (parseInt(id) || Math.random()) * 0.0001;
  return Math.min(100, score) + tieBreaker;
};

export default function HazardReports() {
  const { globalDetections: detections, setGlobalDetections: setDetections } = useContext(MissionContext);
  const [checkedIds, setCheckedIds] = useState(new Set());
  const fileInputRef = useRef(null);

  // Sort detections by priority score descending
  const prioritizedDetections = useMemo(() => {
    return [...detections].map(d => {
      // Map baseHarmfulness from real-world logic based on classification
      const harmfulness = d.baseHarmfulness ?? getRealWorldHarmfulness(d.classification);
      const lightweightness = d.lightweightness ?? getLightweightness(d.classification);
      const ecologicalRisk = d.ecologicalRisk ?? getEcologicalRisk(d.classification);
      const depthInSeabed = d.depthInSeabed ?? d.heightFromSeabed ?? (d.estimated_breadth_m ? parseFloat(d.estimated_breadth_m.toFixed(1)) : 1.5);
      
      return {
        ...d,
        baseHarmfulness: harmfulness,
        lightweightness: lightweightness,
        ecologicalRisk: ecologicalRisk,
        depthInSeabed: depthInSeabed,
        heightFromSeabed: depthInSeabed, // for UI compatibility
        lat: d.lat ?? (d.gps?.lat || 18.9220),
        lon: d.lon ?? (d.gps?.lon || 72.8347),
        priorityScore: calculatePriority(harmfulness, lightweightness, depthInSeabed, ecologicalRisk, d.confidence, d.id)
      };
    }).sort((a, b) => b.priorityScore - a.priorityScore);
  }, [detections]);

  const toggleCheck = (id) => {
    const newChecked = new Set(checkedIds);
    if (newChecked.has(id)) {
      newChecked.delete(id);
    } else {
      newChecked.add(id);
    }
    setCheckedIds(newChecked);
  };

  const handleRemoveSelected = () => {
    setDetections(detections.filter(d => !checkedIds.has(d.id)));
    setCheckedIds(new Set());
  };

  const handleDownloadCSV = () => {
    const headers = ['ID', 'Classification', 'Harmfulness (0-10)', 'Lightweightness (0-10)', 'Ecological Risk (0-10)', 'Depth in Seabed (m)', 'Priority Score (0-100)', 'Marked for Removal', 'Latitude', 'Longitude'];
    const rows = prioritizedDetections.map(d => [
      d.id,
      `"${d.classification}"`,
      d.baseHarmfulness,
      d.lightweightness,
      d.ecologicalRisk,
      d.depthInSeabed,
      d.priorityScore.toFixed(4),
      checkedIds.has(d.id) ? 'Yes' : 'No',
      d.lat,
      d.lon
    ]);

    const csvContent = "data:text/csv;charset=utf-8," 
      + headers.join(',') + "\n" 
      + rows.map(e => e.join(",")).join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "hazard_removal_triage.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target.result;
      const lines = text.split('\n').filter(line => line.trim() !== '');
      
      // Handle exported CSV vs manual CSV
      const headerLine = lines[0].toLowerCase();
      const hasIdColumn = headerLine.startsWith('id');
      const startIndex = headerLine.includes('classification') ? 1 : 0;
      
      const newDetections = [];
      let maxId = detections.length > 0 ? Math.max(...detections.map(d => d.id)) : 0;

      for (let i = startIndex; i < lines.length; i++) {
        const parts = lines[i].split(',').map(s => s.replace(/(^"|"$)/g, '').trim());
        
        if (hasIdColumn && parts.length >= 9) {
          // Exported format: ID, Classification, Harmfulness, Lightweightness, Ecological Risk, Depth, Priority, Marked, Lat, Lon
          maxId++;
          newDetections.push({
            id: maxId,
            classification: parts[1] || 'Unknown',
            baseHarmfulness: parseFloat(parts[2]) || 0,
            lightweightness: parseFloat(parts[3]) || 0,
            ecologicalRisk: parseFloat(parts[4]) || 0,
            depthInSeabed: parseFloat(parts[5]) || 0,
            lat: parseFloat(parts[8]) || 0,
            lon: parseFloat(parts[9]) || 0,
          });
        } else if (!hasIdColumn && parts.length >= 7) {
          // 7-column format without ID
          maxId++;
          newDetections.push({
            id: maxId,
            classification: parts[0] || 'Unknown',
            baseHarmfulness: parseFloat(parts[1]) || 0,
            lightweightness: parseFloat(parts[2]) || 0,
            ecologicalRisk: parseFloat(parts[3]) || 0,
            depthInSeabed: parseFloat(parts[4]) || 0,
            lat: parseFloat(parts[5]) || 0,
            lon: parseFloat(parts[6]) || 0,
          });
        } else if (!hasIdColumn && parts.length >= 5) {
          // Old 5-column format: Classification, Harmfulness, Height, Lat, Lon
          maxId++;
          newDetections.push({
            id: maxId,
            classification: parts[0] || 'Unknown',
            baseHarmfulness: parseFloat(parts[1]) || 0,
            depthInSeabed: parseFloat(parts[2]) || 0,
            lat: parseFloat(parts[3]) || 0,
            lon: parseFloat(parts[4]) || 0,
          });
        }
      }

      if (newDetections.length > 0) {
        setDetections([...detections, ...newDetections]);
      }
    };
    reader.readAsText(file);
    // Reset input
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="flex flex-col gap-6 max-w-[1400px] mx-auto font-sans p-2">
      <header className="bg-white border border-slate-200 p-5 rounded-xl shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-800 tracking-tight flex items-center gap-2">
            <AlertTriangle className="w-6 h-6 text-red-600" /> Hazard Priority Triage
          </h1>
          <p className="text-sm font-medium text-slate-500 mt-1">
            Evaluate and prioritize subsea debris for removal based on harm potential and seabed protrusion.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {checkedIds.size > 0 && (
            <button 
              onClick={handleRemoveSelected}
              className="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-colors"
            >
              <Trash2 className="w-4 h-4" /> Remove Selected
            </button>
          )}
          <button 
            onClick={handleDownloadCSV}
            className="flex items-center gap-2 bg-slate-800 hover:bg-slate-900 text-white px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-colors"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        
        {/* Main List */}
        <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col h-[600px]">
          <div className="bg-slate-50 border-b border-slate-200 p-4 flex justify-between items-center">
            <h2 className="text-sm font-bold text-slate-700 flex items-center gap-2">
              <Target className="w-4 h-4 text-blue-500" /> Priority Triage Checklist
            </h2>
            <span className="text-xs bg-slate-200 text-slate-700 px-2 py-1 rounded font-bold">
              {prioritizedDetections.length} Detections Evaluated
            </span>
          </div>
          
          <div className="overflow-y-auto flex-1 custom-scrollbar p-2">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="text-xs text-slate-400 font-bold uppercase sticky top-0 bg-white shadow-sm z-10">
                <tr>
                  <th className="p-3 border-b border-slate-100 w-12 text-center">Remove</th>
                  <th className="p-3 border-b border-slate-100">Priority Score</th>
                  <th className="p-3 border-b border-slate-100">Classification</th>
                  <th className="p-3 border-b border-slate-100">Harmfulness (1-10)</th>
                  <th className="p-3 border-b border-slate-100">Height from Seabed</th>
                  <th className="p-3 border-b border-slate-100">Coordinates</th>
                </tr>
              </thead>
              <tbody>
                {prioritizedDetections.map((d, idx) => {
                  const isChecked = checkedIds.has(d.id);
                  const isTopThreat = idx === 0;
                  
                  return (
                    <tr 
                      key={d.id} 
                      onClick={() => toggleCheck(d.id)}
                      className={`cursor-pointer transition-colors border-b last:border-b-0 border-slate-50 hover:bg-slate-50 ${isChecked ? 'bg-blue-50/50' : ''}`}
                    >
                      <td className="p-3 text-center">
                        <button className={`text-slate-400 hover:text-blue-600 transition-colors ${isChecked ? 'text-blue-600' : ''}`}>
                          {isChecked ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
                        </button>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-black ${
                            d.priorityScore >= 70 ? 'bg-red-100 text-red-700' : 
                            d.priorityScore >= 40 ? 'bg-amber-100 text-amber-700' : 
                            'bg-emerald-100 text-emerald-700'
                          }`}>
                            {d.priorityScore.toFixed(2)}
                          </span>
                          {isTopThreat && <span className="text-[10px] uppercase font-bold text-red-500 tracking-wider">Top Priority</span>}
                        </div>
                      </td>
                      <td className={`p-3 font-bold ${isChecked ? 'text-slate-500 line-through' : 'text-slate-800'}`}>
                        {d.classification}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full bg-slate-400" style={{ width: `${d.baseHarmfulness * 10}%` }}></div>
                          </div>
                          <span className="text-xs font-bold text-slate-500">{d.baseHarmfulness}</span>
                        </div>
                      </td>
                      <td className="p-3 font-medium text-slate-600">
                        {d.heightFromSeabed.toFixed(1)} m
                      </td>
                      <td className="p-3 font-mono text-xs text-slate-400">
                        {d.lat.toFixed(4)}, {d.lon.toFixed(4)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Sidebar */}
        <div className="flex flex-col gap-6">
          
          {/* CSV Upload Section */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 flex flex-col gap-4 shadow-sm">
            <div>
              <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2 mb-1">
                <Upload className="w-4 h-4 text-blue-600" /> Import Detections
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Upload a CSV file to automatically calculate priority scores for external debris logs.
              </p>
            </div>
            
            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-lg p-4 text-center">
              <input 
                type="file" 
                accept=".csv" 
                className="hidden" 
                ref={fileInputRef}
                onChange={handleFileUpload}
                id="csv-upload"
              />
              <label htmlFor="csv-upload" className="cursor-pointer flex flex-col items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center">
                  <Upload className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-blue-600 hover:text-blue-700">Select CSV File</span>
                <span className="text-[10px] text-slate-400 font-medium">Format: Class, Harm(1-10), Height(m), Lat, Lon</span>
              </label>
            </div>
          </div>
          
          {/* Summary Stats */}
          <div className="bg-slate-900 p-5 rounded-xl border border-slate-800 text-white flex flex-col gap-4 shadow-md mt-auto">
             <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-slate-700 pb-2">Removal Status</h2>
             <div className="grid grid-cols-2 gap-4">
                <div>
                   <span className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Items Marked</span>
                   <span className="text-2xl font-black text-blue-400">{checkedIds.size}</span>
                </div>
                <div>
                   <span className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Total Threats</span>
                   <span className="text-2xl font-black text-slate-200">{prioritizedDetections.length}</span>
                </div>
             </div>
             
             {checkedIds.size > 0 && (
               <button 
                 onClick={() => setCheckedIds(new Set())}
                 className="mt-2 w-full py-2 bg-slate-800 hover:bg-slate-700 rounded text-xs font-bold text-slate-300 transition-colors"
               >
                 Clear Selection
               </button>
             )}
          </div>

        </div>

      </div>
    </div>
  );
}
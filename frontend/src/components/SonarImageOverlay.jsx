import React, { useState, useRef, useEffect } from 'react';
import { Eye, EyeOff, SlidersHorizontal, Crosshair } from 'lucide-react';

export default function SonarImageOverlay({ imageUrl, imageMeta, detections }) {
  const [showBoxes, setShowBoxes] = useState(true);
  const [minConfidence, setMinConfidence] = useState(0);
  const [hoveredBox, setHoveredBox] = useState(null);
  
  const containerRef = useRef(null);
  const imgRef = useRef(null);
  const [renderScale, setRenderScale] = useState({ x: 1, y: 1 });

  // High priority keywords from Home.jsx
  const highPriorityKeywords = ['aircraft', 'debris', 'submarine', 'tyre', 'tyres', 'metal', 'metals', 'anchor', 'anchors', 'shipwreck', 'shipwrecks'];

  const isHighPriority = (className) => {
    if (!className) return false;
    const lower = className.toLowerCase();
    return highPriorityKeywords.some(keyword => lower.includes(keyword));
  };

  const updateScale = () => {
    if (imgRef.current && imageMeta?.width && imageMeta?.height) {
      const { clientWidth, clientHeight } = imgRef.current;
      setRenderScale({
        x: clientWidth / imageMeta.width,
        y: clientHeight / imageMeta.height,
      });
    }
  };

  useEffect(() => {
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, [imageMeta, imageUrl]);

  // Use ResizeObserver for more robust tracking of image dimensions
  useEffect(() => {
    if (!imgRef.current) return;
    
    const resizeObserver = new ResizeObserver(() => {
      updateScale();
    });
    
    resizeObserver.observe(imgRef.current);
    
    return () => {
      if (imgRef.current) resizeObserver.unobserve(imgRef.current);
      resizeObserver.disconnect();
    };
  }, [imageMeta, imageUrl]);

  if (!imageUrl) {
    return (
      <div className="flex items-center justify-center h-full text-slate-500 font-medium text-xs">
        No Scan Data Available
      </div>
    );
  }

  const filteredDetections = detections.filter(d => (d.confidence || 0) >= minConfidence);

  return (
    <div className="flex flex-col h-full w-full relative">
      {/* Overlay Toolbar */}
      <div className="absolute top-4 right-4 z-20 bg-slate-900/80 backdrop-blur-md border border-slate-700/50 rounded-lg shadow-lg p-3 flex items-center gap-4 text-xs font-semibold text-slate-200">
        <div className="flex items-center gap-2">
          <button 
            onClick={() => setShowBoxes(!showBoxes)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition ${showBoxes ? 'bg-cyan-500/20 text-cyan-400 hover:bg-cyan-500/30' : 'bg-slate-700/50 text-slate-400 hover:bg-slate-700'}`}
          >
            {showBoxes ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            {showBoxes ? 'Boxes ON' : 'Boxes OFF'}
          </button>
        </div>
        
        <div className="h-6 w-px bg-slate-700"></div>
        
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-slate-400" />
          <span className="text-slate-400">Conf &ge; {minConfidence}%</span>
          <input 
            type="range" 
            min="0" 
            max="100" 
            value={minConfidence} 
            onChange={(e) => setMinConfidence(Number(e.target.value))}
            className="w-24 accent-cyan-500"
          />
        </div>
      </div>

      {/* Image Container */}
      <div 
        ref={containerRef} 
        className="relative mx-auto border border-slate-700 rounded-md bg-black shadow-[0_0_15px_rgba(0,0,0,0.5)] overflow-hidden"
      >
        {/* Reticle Overlays */}
        <div className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-cyan-500/30 pointer-events-none z-10"></div>
        <div className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-cyan-500/30 pointer-events-none z-10"></div>
        <div className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-cyan-500/30 pointer-events-none z-10"></div>
        <div className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-cyan-500/30 pointer-events-none z-10"></div>
        
        <img 
          ref={imgRef}
          src={imageUrl} 
          alt="Sonar Data" 
          onLoad={updateScale}
          className="max-h-[500px] w-auto opacity-95 block object-contain grayscale-[20%] contrast-125 sepia-[20%] hue-rotate-[180deg]" 
        />
        
        {/* Bounding Boxes */}
        {showBoxes && filteredDetections.map((d, i) => {
          if (!d.bbox || d.bbox.length !== 4) return null;
          
          const high = isHighPriority(d.classification);
          const [x1, y1, x2, y2] = d.bbox;
          
          const renderedX = x1 * renderScale.x;
          const renderedY = y1 * renderScale.y;
          const renderedW = (x2 - x1) * renderScale.x;
          const renderedH = (y2 - y1) * renderScale.y;

          const isHovered = hoveredBox === i;
          
          const borderColor = high ? 'border-amber-500' : 'border-cyan-400';
          const bgColor = high ? 'bg-amber-500/10' : 'bg-cyan-500/10';
          const bgHoverColor = high ? 'bg-amber-500/20' : 'bg-cyan-500/20';
          const badgeColor = high ? 'bg-amber-500 text-slate-900' : 'bg-cyan-500 text-slate-900';

          return (
            <div
              key={i}
              onMouseEnter={() => setHoveredBox(i)}
              onMouseLeave={() => setHoveredBox(null)}
              className={`absolute border-[1.5px] transition-all duration-200 cursor-crosshair z-10 ${borderColor} ${isHovered ? bgHoverColor : bgColor}`}
              style={{ 
                left: renderedX, 
                top: renderedY, 
                width: renderedW, 
                height: renderedH,
                boxShadow: isHovered ? (high ? '0 0 10px rgba(245, 158, 11, 0.5)' : '0 0 10px rgba(6, 182, 212, 0.5)') : 'none'
              }}
            >
              {/* Corner Accents */}
              <div className={`absolute -top-1 -left-1 w-2 h-2 border-t-2 border-l-2 ${borderColor}`}></div>
              <div className={`absolute -top-1 -right-1 w-2 h-2 border-t-2 border-r-2 ${borderColor}`}></div>
              <div className={`absolute -bottom-1 -left-1 w-2 h-2 border-b-2 border-l-2 ${borderColor}`}></div>
              <div className={`absolute -bottom-1 -right-1 w-2 h-2 border-b-2 border-r-2 ${borderColor}`}></div>
              
              {/* Target Indicator */}
              {isHovered && <Crosshair className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 opacity-70 ${high ? 'text-amber-400' : 'text-cyan-400'}`} />}

              {/* Tag Badge */}
              <div 
                className={`absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-1 rounded shadow-md whitespace-nowrap flex flex-col items-center pointer-events-none transition-all duration-200 ${isHovered ? 'z-50 scale-110' : 'z-40 scale-100'} ${badgeColor}`}
              >
                <div className="text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5">
                  <span>{d.classification}</span>
                  <span className="opacity-60">•</span>
                  <span>{typeof d.confidence === 'number' ? d.confidence.toFixed(1) : d.confidence}%</span>
                  <span className="opacity-60">•</span>
                  <span>{d.material_class || 'Unknown'}</span>
                </div>
                
                {/* Expandable Tooltip on Hover */}
                {isHovered && (
                  <div className="mt-1 flex flex-col items-center bg-slate-900/90 text-slate-300 rounded px-2 py-1.5 border border-slate-700/50 backdrop-blur-sm w-full">
                    <span className="text-[9px] font-semibold">Dims: {d.estimated_length_m || '2.0'}m &times; {d.estimated_breadth_m || '1.0'}m</span>
                    <span className="text-[9px] font-semibold text-slate-400">Vis: {d.visibility_status || 'Clear'}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

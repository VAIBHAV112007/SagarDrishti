import React, { useState, useRef, useEffect } from 'react';
import { Eye, EyeOff, SlidersHorizontal, Crosshair, Filter } from 'lucide-react';

export default function SonarImageOverlay({ imageUrl, imageMeta, detections }) {
  const [showBoxes, setShowBoxes] = useState(true);
  const [enhancedView, setEnhancedView] = useState(true);
  const [minConfidence, setMinConfidence] = useState(0);
  const [hoveredBox, setHoveredBox] = useState(null);
  
  const containerRef = useRef(null);
  const imgRef = useRef(null);
  // NEW: Track scale and the empty black space (offsets)
  const [renderParams, setRenderParams] = useState({ scale: 1, offsetX: 0, offsetY: 0 });

  // High priority keywords from Home.jsx
  const highPriorityKeywords = ['aircraft', 'debris', 'submarine', 'tyre', 'tyres', 'metal', 'metals', 'anchor', 'anchors', 'shipwreck', 'shipwrecks'];

  const isHighPriority = (className) => {
    if (!className) return false;
    const lower = className.toLowerCase();
    return highPriorityKeywords.some(keyword => lower.includes(keyword));
  };

  const updateScale = () => {
    if (imgRef.current && imageMeta?.width && imageMeta?.height) {
      // 1. Get the EXACT painted box of the img element on the screen
      const rect = imgRef.current.getBoundingClientRect();
      
      // 2. We use the original image dimensions from the backend
      const naturalW = imageMeta.width;
      const naturalH = imageMeta.height;
      
      // 3. Determine how much the browser scaled the image to make it fit
      const scaleX = rect.width / naturalW;
      const scaleY = rect.height / naturalH;
      
      // object-contain means the browser uses the SMALLEST scale to fit it all
      const actualScale = Math.min(scaleX, scaleY);
      
      // 4. Calculate the true painted dimensions in pixels
      const paintedW = naturalW * actualScale;
      const paintedH = naturalH * actualScale;
      
      // 5. Calculate the letterbox/pillarbox offset. 
      // If the image is horizontally centered in a wider box, offsetX > 0
      const offsetX = (rect.width - paintedW) / 2;
      const offsetY = (rect.height - paintedH) / 2;
      
      setRenderParams({
        scale: actualScale,
        offsetX: offsetX,
        offsetY: offsetY,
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
    <div className="flex flex-col h-full w-full">
      
      {/* 1. Dedicated Toolbar Row (Cleanly separated from the image) */}
      <div className="mb-4 bg-slate-900 border border-slate-700 rounded-lg p-3 flex justify-between items-center text-xs font-semibold text-slate-200">
        
        <div className="flex items-center gap-4">
          <span className="text-slate-400 uppercase tracking-widest text-[10px]">Overlay Controls</span>
          
          {/* Visual Filter Toggle */}
          <button 
            onClick={() => setEnhancedView(!enhancedView)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition ${enhancedView ? 'bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500/30' : 'bg-slate-700/50 text-slate-400 hover:bg-slate-700'}`}
          >
            <Filter className="w-4 h-4" />
            {enhancedView ? 'Filter ON' : 'Filter OFF'}
          </button>

          <button 
            onClick={() => setShowBoxes(!showBoxes)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition ${showBoxes ? 'bg-cyan-500/20 text-cyan-400 hover:bg-cyan-500/30' : 'bg-slate-700/50 text-slate-400 hover:bg-slate-700'}`}
          >
            {showBoxes ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            {showBoxes ? 'Boxes ON' : 'Boxes OFF'}
          </button>
        </div>
        
        <div className="flex items-center gap-3 bg-slate-800/50 px-4 py-1.5 rounded border border-slate-700/50">
          <SlidersHorizontal className="w-4 h-4 text-slate-400" />
          <span className="text-slate-400 w-20">Conf &ge; {minConfidence}%</span>
          <input 
            type="range" 
            min="0" 
            max="100" 
            value={minConfidence} 
            onChange={(e) => setMinConfidence(Number(e.target.value))}
            className="w-32 accent-cyan-500 cursor-pointer"
          />
        </div>

      </div>

      {/* 2. Image Container (Now 100% unobstructed) */}
      <div 
        ref={containerRef} 
        className="relative mx-auto border border-slate-700 rounded-md bg-black shadow-[0_0_15px_rgba(0,0,0,0.5)] overflow-hidden flex items-center justify-center"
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
          className={`max-h-[500px] w-full block object-contain transition-all duration-300 ${enhancedView ? 'opacity-95 grayscale-[20%] contrast-125 sepia-[20%] hue-rotate-[180deg]' : 'opacity-100'}`} 
        />
        
        {/* Bounding Boxes */}
        {showBoxes && filteredDetections.map((d, i) => {
          if (!d.bbox || d.bbox.length !== 4) return null;
          
          const high = isHighPriority(d.classification);
          const [x1, y1, x2, y2] = d.bbox;
          
          // NEW: Apply scale and shift by the letterbox offset
          const renderedX = (x1 * renderParams.scale) + renderParams.offsetX;
          const renderedY = (y1 * renderParams.scale) + renderParams.offsetY;
          const renderedW = (x2 - x1) * renderParams.scale;
          const renderedH = (y2 - y1) * renderParams.scale;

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
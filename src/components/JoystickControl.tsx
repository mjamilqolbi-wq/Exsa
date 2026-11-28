import React, { useRef, useState } from 'react';

interface JoystickControlProps {
  title: string;
  xLabelLeft: string;
  xLabelRight: string;
  yLabelUp: string;
  yLabelDown: string;
  externalX: number;
  externalY: number;
  compact?: boolean;
  accentColor?: 'amber' | 'sky';
  onChange: (x: number, y: number) => void;
}

export const JoystickControl: React.FC<JoystickControlProps> = ({
  title,
  xLabelLeft,
  xLabelRight,
  yLabelUp,
  yLabelDown,
  externalX,
  externalY,
  compact = false,
  accentColor = 'amber',
  onChange,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const activePointerId = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState({ x: 0, y: 0 });

  const padSizePx = compact ? 112 : 96;
  const maxTravelPx = compact ? 34 : 28;
  const radius = compact ? 42 : 38;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = (clientX - cx) / radius;
    let dy = -(clientY - cy) / radius; // +Y is up
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }
    // Slight deadzone (8%) to avoid drift on touch screens
    if (mag < 0.08) {
      dx = 0;
      dy = 0;
    }
    setDragPos({ x: dx, y: dy });
    onChange(dx, dy);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (activePointerId.current !== null) return;
    activePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(8);
      } catch {
        // ignore vibration permission issues
      }
    }
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore if already released
    }
    activePointerId.current = null;
    setDragging(false);
    setDragPos({ x: 0, y: 0 });
    onChange(0, 0);
  };

  const displayX = dragging ? dragPos.x : Math.max(-1, Math.min(1, externalX));
  const displayY = dragging ? dragPos.y : Math.max(-1, Math.min(1, externalY));

  const knobClass =
    accentColor === 'sky'
      ? 'bg-sky-400 border-sky-100'
      : 'bg-amber-500 border-amber-200';

  if (compact) {
    return (
      <div
        className="flex flex-col items-center gap-1 select-none touch-none"
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          ref={padRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handlePointerEnd}
          style={{ width: padSizePx, height: padSizePx }}
          className="relative rounded-full bg-[#11161d]/90 border-2 border-white/20 touch-none flex items-center justify-center shadow-xl"
          aria-label={title}
        >
          {/* Crosshair axes */}
          <div className="absolute inset-x-3 top-1/2 h-px bg-white/15 pointer-events-none" />
          <div className="absolute inset-y-3 left-1/2 w-px bg-white/15 pointer-events-none" />

          {/* Compact inner cardinal cues */}
          <span className="absolute top-1.5 text-[9px] font-semibold text-slate-300/90 pointer-events-none">
            {yLabelUp}
          </span>
          <span className="absolute bottom-1.5 text-[9px] font-semibold text-slate-300/90 pointer-events-none">
            {yLabelDown}
          </span>
          <span className="absolute left-1.5 text-[9px] font-semibold text-slate-300/90 pointer-events-none">
            {xLabelLeft}
          </span>
          <span className="absolute right-1.5 text-[9px] font-semibold text-slate-300/90 pointer-events-none">
            {xLabelRight}
          </span>

          {/* Joystick knob */}
          <div
            className={`absolute w-11 h-11 rounded-full border-2 shadow-lg pointer-events-none ${knobClass}`}
            style={{
              transform: `translate(${displayX * maxTravelPx}px, ${-displayY * maxTravelPx}px)`,
            }}
          >
            <div className="w-3 h-3 rounded-full bg-white/70 mx-auto mt-1.5" />
          </div>
        </div>
        <div className="text-[10px] font-medium text-slate-200 bg-[#0d1117]/80 px-2 py-0.5 rounded whitespace-nowrap">
          {title}
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col items-center gap-1 select-none touch-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="text-[11px] font-medium text-slate-300 tracking-wide whitespace-nowrap">
        {title}
      </div>

      <div className="relative flex items-center justify-center">
        <span className="text-[10px] text-slate-400 mr-1.5 w-11 text-right whitespace-nowrap">
          {xLabelLeft}
        </span>

        <div className="flex flex-col items-center">
          <span className="text-[10px] text-slate-400 mb-0.5 whitespace-nowrap">
            {yLabelUp}
          </span>

          <div
            ref={padRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
            className="relative w-24 h-24 rounded-full bg-[#161b22] border border-white/15 cursor-grab active:cursor-grabbing touch-none flex items-center justify-center shadow-inner"
            aria-label={title}
          >
            {/* Crosshair axes */}
            <div className="absolute inset-x-3 top-1/2 h-px bg-white/10 pointer-events-none" />
            <div className="absolute inset-y-3 left-1/2 w-px bg-white/10 pointer-events-none" />

            {/* Deadzone ring */}
            <div className="w-8 h-8 rounded-full border border-white/10 pointer-events-none" />

            {/* Joystick knob */}
            <div
              className={`absolute w-9 h-9 rounded-full border-2 shadow-md pointer-events-none ${knobClass}`}
              style={{
                transform: `translate(${displayX * maxTravelPx}px, ${-displayY * maxTravelPx}px)`,
              }}
            >
              <div className="w-2.5 h-2.5 rounded-full bg-amber-100/80 mx-auto mt-1.5" />
            </div>
          </div>

          <span className="text-[10px] text-slate-400 mt-0.5 whitespace-nowrap">
            {yLabelDown}
          </span>
        </div>

        <span className="text-[10px] text-slate-400 ml-1.5 w-11 text-left whitespace-nowrap">
          {xLabelRight}
        </span>
      </div>
    </div>
  );
};

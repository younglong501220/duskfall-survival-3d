import { useRef, useState } from 'react';

/** 虛擬搖桿：左下角，手指按哪裡就從哪裡開始。推到底就是跑。 */
export function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const zone = useRef<HTMLDivElement>(null);
  const [base, setBase] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const id = useRef<number | null>(null);
  const R = 52;

  const move = (cx: number, cy: number, b: { x: number; y: number }) => {
    let dx = cx - b.x;
    let dy = cy - b.y;
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    setKnob({ x: dx, y: dy });
    onMove(dx / R, -dy / R);
  };

  return (
    <div
      ref={zone}
      data-testid="joystick-zone"
      className="absolute bottom-0 left-0 z-20 h-[46%] w-[46%] touch-none"
      onPointerDown={(e) => {
        if (id.current !== null) return;
        id.current = e.pointerId;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const r = zone.current!.getBoundingClientRect();
        const b = { x: e.clientX - r.left, y: e.clientY - r.top };
        setBase(b);
        setKnob({ x: 0, y: 0 });
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== id.current || !base) return;
        const r = zone.current!.getBoundingClientRect();
        move(e.clientX - r.left, e.clientY - r.top, base);
      }}
      onPointerUp={(e) => {
        if (e.pointerId !== id.current) return;
        id.current = null;
        setBase(null);
        onMove(0, 0);
      }}
      onPointerCancel={() => {
        id.current = null;
        setBase(null);
        onMove(0, 0);
      }}
    >
      {base ? (
        <div className="pointer-events-none absolute" style={{ left: base.x - R, top: base.y - R, width: R * 2, height: R * 2 }}>
          <div className="absolute inset-0 rounded-full border-2 border-white/30 bg-black/25" />
          <div
            className="absolute h-14 w-14 rounded-full border-2 border-white/60 bg-white/25"
            style={{ left: R - 28 + knob.x, top: R - 28 + knob.y }}
          />
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-10 left-10 flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-white/25 text-[11px] text-white/50">
          按住移動
        </div>
      )}
    </div>
  );
}

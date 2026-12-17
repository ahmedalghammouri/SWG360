'use client';

/**
 * The small plan in the corner: every area, every unit as a dot in its
 * colour, and where the camera is and looks. Click it to go there.
 */
import { useEffect, useRef } from 'react';

import { ZONE_COLOR, type TwinPick, type TwinState } from './types';
import type { Frame } from './frame';
import type { CamProbe } from './plant-scene';

export function Minimap({ data, frame, probe, picked, people, onGo, heat }: {
  data: TwinState; frame: Frame; probe: React.MutableRefObject<CamProbe>; picked: TwinPick | null; people: boolean; onGo: (x: number, z: number) => void;
  /** area code → colour, when the floor shows a heat map */
  heat?: Record<string, string> | null;
}) {
  const B = data.scene.building;
  const svg = useRef<SVGSVGElement>(null);
  const cam = useRef<SVGGElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const p = probe.current, g = cam.current;
      if (g) {
        const x = Math.max(-1, Math.min(B.w + 1, p.x)), z = Math.max(-1, Math.min(B.d + 1, p.z));
        g.setAttribute('transform', `translate(${x.toFixed(2)} ${z.toFixed(2)}) rotate(${(90 - (p.yaw * 180) / Math.PI).toFixed(1)})`);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [probe, B.w, B.d]);
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    const s = svg.current;
    const m = s?.getScreenCTM();
    if (!s || !m) return;
    const pt = s.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(m.inverse());
    onGo(Math.max(0, Math.min(B.w, p.x)), Math.max(0, Math.min(B.d, p.y)));
  };
  const w = 176, h = Math.min(190, Math.round((w * (B.d + 2)) / (B.w + 2)));
  return (
    <div className="rounded-lg border bg-background/90 p-1 shadow backdrop-blur-sm" dir="ltr">
      <svg ref={svg} viewBox={`-1 -1 ${B.w + 2} ${B.d + 2}`} width={w} height={h} onClick={click} className="block cursor-crosshair" role="img" aria-label="Plan of the plant">
        <rect x={-0.6} y={-0.6} width={B.w + 1.2} height={B.d + 1.2} fill="none" className="stroke-foreground/50" strokeWidth={0.5} />
        {data.areas.map((a) => {
          const sel = picked?.kind === 'area' && picked.code === a.code;
          return (
            <g key={a.code}>
              <rect x={a.rect.x} y={a.rect.z} width={a.rect.w} height={a.rect.d} fill={heat?.[a.code] ?? ZONE_COLOR[a.type] ?? '#64748b'} fillOpacity={heat ? (sel ? 1 : 0.9) : sel ? 0.75 : 0.32} stroke={a.attention ? '#e11d48' : '#F5B800'} strokeWidth={a.attention ? 0.9 : 0.35} />
              <text x={a.rect.x + a.rect.w / 2} y={a.rect.z + Math.min(a.rect.d / 2, 9)} textAnchor="middle" fontSize={Math.min(4.4, a.rect.w / 3.4)} className="fill-foreground/80 font-semibold" style={{ fontFamily: 'ui-monospace, monospace' }}>{a.code}</text>
            </g>
          );
        })}
        {people && frame.people.map((p) => <circle key={p.id} cx={p.x} cy={p.z} r={0.55} fill="#facc15" stroke="#00000055" strokeWidth={0.15} />)}
        {frame.units.map((u) => <rect key={u.id} x={u.x - 1} y={u.z - 1} width={2} height={2} rx={0.4} fill={u.color} stroke={picked?.kind === 'unit' && picked.id === u.id ? '#F5B800' : u.held ? '#e11d48' : '#00000066'} strokeWidth={picked?.kind === 'unit' && picked.id === u.id ? 0.8 : u.held ? 0.6 : 0.2} />)}
        <g ref={cam}>
          <path d="M0 0 L14 -7 A16 16 0 0 1 14 7 Z" fill="#F5B800" fillOpacity={0.35} />
          <circle r={1.7} fill="#F5B800" stroke="#111827" strokeWidth={0.4} />
        </g>
      </svg>
    </div>
  );
}

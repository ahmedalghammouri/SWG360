'use client';

import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Map as LeafletMap, Marker as LeafletMarker } from 'leaflet';
import { Factory } from './factories';
import { plantInk } from './plant-ink';

interface SaudiMapProps {
  factories: Factory[];
  selectedId: string | null;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (factory: Factory) => void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** A colour as the database holds it: a hex value or rgb()/rgba(). Anything else is not put into the pin's style. */
const CSS_COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\))$/i;

/**
 * The pin carries both tints of the plant's colour (plant-ink.ts); the style
 * sheet below picks the one for the theme on screen, so a pin never has to be
 * redrawn when the theme changes.
 */
function markerHTML(factory: Factory): string {
  const ink = plantInk(factory.color);
  const glow = CSS_COLOR.test(factory.glowColor) ? factory.glowColor : 'rgba(245,184,0,0.35)';
  return `
    <div class="fpin" data-id="${esc(factory.id)}"
         style="--cl:${ink.light};--cd:${ink.dark};--g:${glow}">
      <div class="fpin-ring"></div>
      <div class="fpin-dot"></div>
      <div class="fpin-label">${esc(factory.code)}</div>
    </div>`;
}

/*
 * Light theme first, then the dark page's values under `.dark` (the class
 * next-themes puts on <html>). The dark values are the ones this map always had.
 */
const CSS = `
  /* OpenStreetMap's own colours on the light page; inverted and muted on the dark one */
  .swg-osm-tiles { filter: saturate(0.8) contrast(0.96); }
  .dark .swg-osm-tiles { filter: invert(100%) hue-rotate(180deg) brightness(0.85) contrast(0.9) saturate(0.4); }

  .fpin {
    --c: var(--cl);
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    cursor: pointer;
    transition: transform 0.2s cubic-bezier(.34,1.56,.64,1);
    transform-origin: center 70%;
  }
  .dark .fpin { --c: var(--cd); }
  .fpin:hover, .fpin.active { transform: scale(1.25); }

  .fpin-ring {
    position: absolute;
    top: 2px; left: 50%;
    transform: translateX(-50%);
    width: 32px; height: 32px;
    border-radius: 50%;
    background: var(--g);
    animation: fpulse 2.2s ease-in-out infinite;
    pointer-events: none;
  }
  .fpin.active .fpin-ring {
    width: 42px; height: 42px;
    top: -3px;
    animation-duration: 1.4s;
  }

  .fpin-dot {
    position: relative;
    z-index: 2;
    width: 14px; height: 14px;
    border-radius: 50%;
    background: var(--c);
    border: 2.5px solid rgba(255,255,255,0.95);
    box-shadow: 0 0 0 1px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.3);
    transition: all 0.2s;
  }
  .dark .fpin-dot { box-shadow: 0 0 8px var(--c), 0 0 18px var(--g); }
  .fpin.active .fpin-dot {
    width: 20px; height: 20px;
    box-shadow: 0 0 0 1px rgba(0,0,0,0.12), 0 3px 10px rgba(0,0,0,0.35);
  }
  .dark .fpin.active .fpin-dot { box-shadow: 0 0 14px var(--c), 0 0 30px var(--g), 0 0 50px var(--g); }

  .fpin-label {
    position: relative;
    z-index: 2;
    margin-top: 5px;
    font-size: 9px;
    font-weight: 800;
    font-family: 'Courier New', monospace;
    letter-spacing: 0.06em;
    color: var(--c);
    background: rgba(255,255,255,0.94);
    border: 1px solid color-mix(in srgb, var(--c) 50%, transparent);
    box-shadow: 0 1px 3px rgba(0,0,0,0.18);
    padding: 1px 5px;
    border-radius: 3px;
    white-space: nowrap;
    transition: all 0.2s;
  }
  .dark .fpin-label {
    text-shadow: 0 0 6px var(--c);
    background: rgba(2,15,12,0.88);
    box-shadow: none;
  }
  .fpin.active .fpin-label {
    font-size: 10px;
    padding: 2px 7px;
    background: #fff;
  }
  .dark .fpin.active .fpin-label { background: rgba(2,15,12,0.95); }

  @keyframes fpulse {
    0%,100% { transform: translateX(-50%) scale(0.6); opacity: 0.6; }
    50%      { transform: translateX(-50%) scale(1.4); opacity: 0.15; }
  }

  /* ---- Leaflet overrides: light, then dark (brand teal-green) ---- */
  .leaflet-container { background: #eaf0ed !important; }
  .dark .leaflet-container { background: #04120f !important; }
  .dark .leaflet-tile-pane { filter: brightness(0.92) contrast(1.05); }

  .leaflet-control-zoom {
    border: 1px solid rgba(11,81,52,0.18) !important;
    border-radius: 8px !important;
    box-shadow: 0 2px 10px rgba(0,0,0,0.12) !important;
    overflow: hidden;
    margin: 12px !important;
  }
  .dark .leaflet-control-zoom {
    border: 1px solid rgba(71,174,150,0.18) !important;
    box-shadow: 0 4px 20px rgba(0,0,0,0.5) !important;
  }
  .leaflet-control-zoom a {
    background: rgba(255,255,255,0.96) !important;
    border-bottom: 1px solid rgba(11,81,52,0.12) !important;
    color: rgba(11,81,52,0.85) !important;
    width: 30px !important;
    height: 30px !important;
    line-height: 30px !important;
    font-size: 16px !important;
    font-weight: 300 !important;
    transition: all 0.15s;
  }
  .dark .leaflet-control-zoom a {
    background: rgba(6,20,16,0.92) !important;
    border-bottom: 1px solid rgba(71,174,150,0.12) !important;
    color: rgba(71,174,150,0.7) !important;
  }
  .leaflet-control-zoom a:hover {
    background: #e8f3ed !important;
    color: rgba(11,81,52,1) !important;
  }
  .dark .leaflet-control-zoom a:hover {
    background: rgba(71,174,150,0.14) !important;
    color: rgba(71,174,150,1) !important;
  }
  .leaflet-control-zoom-in { border-radius: 0 !important; }
  .leaflet-control-zoom-out { border-radius: 0 !important; border-bottom: none !important; }

  .leaflet-control-attribution {
    background: rgba(255,255,255,0.8) !important;
    color: rgba(20,20,20,0.6) !important;
    font-size: 9px !important;
    backdrop-filter: blur(4px);
    border-top-left-radius: 4px;
  }
  .dark .leaflet-control-attribution {
    background: rgba(2,15,12,0.75) !important;
    color: rgba(255,255,255,0.25) !important;
  }
  .leaflet-control-attribution a { color: rgba(20,20,20,0.75) !important; }
  .dark .leaflet-control-attribution a { color: rgba(255,255,255,0.35) !important; }
  .leaflet-attribution-flag { display: none !important; }
`;

export function SaudiMap({ factories, selectedId, hoveredId, onHover, onSelect }: SaudiMapProps) {
  // No user-facing chrome rendered here (markers show factory codes — data only);
  // hook is wired for consistency / future labels.
  const { t: _t } = useTranslation('modules');
  void _t;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<typeof import('leaflet') | null>(null);
  const markersRef = useRef<Map<string, LeafletMarker>>(new Map());
  const [mapReady, setMapReady] = useState(false);

  // Stable callback refs — Leaflet event listeners capture these once
  const onSelectRef = useRef(onSelect);
  const onHoverRef = useRef(onHover);
  useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);
  useEffect(() => { onHoverRef.current = onHover; }, [onHover]);

  // Update .active class on markers without recreating them
  const activeId = selectedId ?? hoveredId;
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const el = marker.getElement();
      const pin = el?.querySelector<HTMLElement>('.fpin');
      if (!pin) return;
      pin.classList.toggle('active', id === activeId);
    });
  }, [activeId]);

  // Initialize map once
  useEffect(() => {
    if (!document.getElementById('fpin-css')) {
      const style = document.createElement('style');
      style.id = 'fpin-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    let map: LeafletMap | null = null;

    import('leaflet').then((L) => {
      if (!containerRef.current || mapRef.current) return;

      map = L.map(containerRef.current, {
        zoomControl: false,
        scrollWheelZoom: true,
        doubleClickZoom: true,
        attributionControl: true,
        minZoom: 5,
        maxZoom: 17,
      });

      // Zoom control at bottom-right
      L.control.zoom({ position: 'bottomright' }).addTo(map);

      // OpenStreetMap tiles: as they are on the light page, darkened with a CSS filter on the dark
      // one. CARTO's free basemaps now answer with "API KEY REQUIRED" tiles, so they are no longer
      // used. NEXT_PUBLIC_MAP_TILE_URL (build time) can point at a keyed provider instead; it is
      // then shown without the filter in both themes.
      const custom = process.env.NEXT_PUBLIC_MAP_TILE_URL;
      L.tileLayer(custom || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        className: custom ? '' : 'swg-osm-tiles',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);

      // Default view: Saudi Arabia — markers fit the bounds once factories load
      map.setView([24.2, 45.0], 6);

      leafletRef.current = L;
      mapRef.current = map;
      setMapReady(true);
    });

    return () => {
      map?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      markersRef.current.clear();
      setMapReady(false);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync markers whenever the factory list changes (it loads async from the API)
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!mapReady || !map || !L) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current.clear();

    factories.forEach((factory) => {
      const icon = L.divIcon({
        html: markerHTML(factory),
        className: '',
        iconSize: [70, 58],
        iconAnchor: [35, 28],
      });

      const marker = L.marker([factory.lat, factory.lng], { icon, riseOnHover: true })
        .addTo(map)
        .on('click', () => onSelectRef.current(factory))
        .on('mouseover', () => onHoverRef.current(factory.id))
        .on('mouseout', () => onHoverRef.current(null));

      markersRef.current.set(factory.id, marker);
    });

    // Fit view to contain all markers — only when bounds are valid (≥1 point)
    if (factories.length > 0) {
      const bounds = L.latLngBounds(factories.map((f) => [f.lat, f.lng] as [number, number]));
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [55, 55], maxZoom: 7 });
    }
  }, [factories, mapReady]);

  return <div ref={containerRef} className="absolute inset-0" style={{ zIndex: 0 }} />;
}

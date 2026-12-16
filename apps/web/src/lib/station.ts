'use client';

import { useEffect, useState } from 'react';

const KEY = 'swg360-station';

/** The station this terminal stands at, remembered on the device. */
export function useStationChoice() {
  const [stationId, setStationId] = useState<string | null>(null);
  useEffect(() => { setStationId(localStorage.getItem(KEY)); }, []);
  const choose = (id: string | null) => { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); setStationId(id); };
  return { stationId, choose };
}

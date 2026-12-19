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

const TEAM_KEY = 'swg360-team';

/** The team this tablet goes with, remembered on the device (the team tablet). */
export function useTeamChoice() {
  const [teamCode, setTeamCode] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { setTeamCode(localStorage.getItem(TEAM_KEY)); setReady(true); }, []);
  const choose = (code: string | null) => { if (code) localStorage.setItem(TEAM_KEY, code); else localStorage.removeItem(TEAM_KEY); setTeamCode(code); };
  return { teamCode, choose, ready };
}

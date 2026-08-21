import { useState, useEffect, useCallback } from 'react';
import { getCameras } from '../services/api';
import { dataEvents, EVENTS } from '../services/dataEvents';

export default function useCameraLocations() {
  const [options, setOptions] = useState([]);

  const load = useCallback(async () => {
    const cameras = await getCameras();
    const locations = [...new Set((cameras ?? []).map((c) => c.location).filter(Boolean))].sort();
    setOptions(locations.map((loc) => ({ value: loc, label: loc })));
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000);
    const unsub = dataEvents.on(EVENTS.CAMERAS_CHANGED, load);
    return () => {
      clearInterval(interval);
      unsub();
    };
  }, [load]);

  return options;
}
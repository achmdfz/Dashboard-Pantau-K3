import { useState, useEffect } from 'react';
import { getCameras } from '../services/api';

/**
 * Location filter options, derived from the actual camera list instead of
 * the hardcoded CAMERA_LOCATIONS constant. That constant was written before
 * the real backend's location naming was known and never matched it (e.g.
 * "Coal Handling" vs the real "Coal Yard", "Boiler" vs "Area Boiler") — so
 * any filter built from it silently matched nothing. This always reflects
 * whatever locations cameras actually report right now.
 */
export default function useCameraLocations() {
  const [options, setOptions] = useState([]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const cameras = await getCameras();
      if (!mounted || !cameras) return;
      const unique = [...new Set(cameras.map((c) => c.location).filter(Boolean))].sort();
      setOptions(unique.map((loc) => ({ value: loc, label: loc })));
    };
    load();
    const interval = setInterval(load, 30000);
    return () => { mounted = false; clearInterval(interval); };
  }, []);

  return options;
}

import { useState, useEffect } from 'react';
import { getCameras } from '../services/api';

export default function useCameraLocations() {
  const [options, setOptions] = useState([]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const cameras = await getCameras();
      if (!mounted) return;
      const locations = [...new Set((cameras ?? []).map((c) => c.location).filter(Boolean))].sort();
      setOptions(locations.map((loc) => ({ value: loc, label: loc })));
    };
    load();
    const interval = setInterval(load, 30000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  return options;
}
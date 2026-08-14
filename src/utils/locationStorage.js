const STORAGE_KEY = 'pln_master_locations';

const DEFAULT_LOCATIONS = [
  "Boiler",
  "Coal Handling",
  "Turbin",
  "Switchyard",
  "Control Room",
  "Gudang",
  "Workshop",
  "Gerbang Masuk",
  "Gerbang Keluar"
];

export function getMasterLocations() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('Failed to parse master locations:', err);
  }
  return DEFAULT_LOCATIONS;
}

export function saveMasterLocations(locations) {
  try {
    const unique = [...new Set(locations.map(l => l.trim()).filter(Boolean))];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(unique));
    window.dispatchEvent(new CustomEvent('locationsUpdated', { detail: unique }));
    return unique;
  } catch (err) {
    console.error('Failed to save master locations:', err);
    return getMasterLocations();
  }
}

export function addMasterLocation(newLoc) {
  const locs = getMasterLocations();
  const trimmed = newLoc.trim();
  if (!trimmed || locs.includes(trimmed)) return locs;
  return saveMasterLocations([...locs, trimmed]);
}

export function updateMasterLocation(oldLoc, newLoc) {
  const locs = getMasterLocations();
  const trimmed = newLoc.trim();
  if (!trimmed) return locs;
  const next = locs.map(l => (l === oldLoc ? trimmed : l));
  return saveMasterLocations(next);
}

export function deleteMasterLocation(targetLoc) {
  const locs = getMasterLocations();
  const next = locs.filter(l => l !== targetLoc);
  return saveMasterLocations(next);
}

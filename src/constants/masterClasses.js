/**
 * Master YOLO detection classes for APD monitoring.
 * These 11 classes are the single source of truth for all detection rules.
 * Reference: PRD §4.1
 */
export const MASTER_CLASSES = [
  "person",
  "helmet",
  "glasses",
  "boots",
  "gloves",
  "wearpack",
  "no helmet",
  "no glasses",
  "no boots",
  "no gloves",
  "no wearpack",
];

/** Classes that represent APD compliance (items being worn) */
export const COMPLIANT_CLASSES = ["helmet", "glasses", "boots", "gloves", "wearpack"];

/** Classes that represent APD violations (items missing) */
export const VIOLATION_CLASSES = ["no helmet", "no glasses", "no boots", "no gloves", "no wearpack"];

/** Human-readable labels in Bahasa Indonesia — used for violation feeds/reports ("Tanpa Helm") */
export const CLASS_LABELS_ID = {
  "person": "Orang",
  "helmet": "Helm",
  "glasses": "Kacamata",
  "boots": "Sepatu",
  "gloves": "Sarung Tangan",
  "wearpack": "Wearpack",
  "no helmet": "Tanpa Helm",
  "no glasses": "Tanpa Kacamata",
  "no boots": "Tanpa Sepatu",
  "no gloves": "Tanpa Sarung Tangan",
  "no wearpack": "Tanpa Wearpack",
};

/**
 * Plain equipment names for the same violation classes — used in the APD
 * rules editor, where "Helm" (toggling the equipment on) reads more
 * naturally than "Tanpa Helm" ("without helmet"). Same keys as
 * VIOLATION_CLASSES, just a different label for a different context.
 */
export const EQUIPMENT_LABELS_ID = {
  "no helmet": "Helm",
  "no glasses": "Kacamata",
  "no boots": "Sepatu",
  "no gloves": "Sarung Tangan",
  "no wearpack": "Wearpack",
};

/** Camera area locations */
export const CAMERA_LOCATIONS = [
  "Semua", "Boiler", "Turbin", "Switchyard", "Coal Handling", "Control Room",
  // Extra locations from the live legacy camera inventory — not in the
  // original 5, kept as their own categories rather than force-mapped
  // (HANDOFF_TO_ANTIGRAVITY.md §4.4 explicitly allows adding locations).
  "Gudang", "Workshop", "Gerbang Masuk", "Gerbang Keluar",
];

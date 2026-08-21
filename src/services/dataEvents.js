const bus = new EventTarget();

/** All event types used across the app. */
export const EVENTS = {
  /** Camera list or individual camera config changed (add/edit/delete/rules/ROI/AI). */
  CAMERAS_CHANGED: 'cameras:changed',
  /** Violation data changed (new violation ingested). */
  VIOLATIONS_CHANGED: 'violations:changed',
};

export const dataEvents = {
  /**
   * Emit an event so all subscribers refetch immediately.
   * @param {string} eventType — one of EVENTS.*
   * @param {object} [detail] — optional metadata (e.g. { cameraId })
   */
  emit(eventType, detail) {
    bus.dispatchEvent(new CustomEvent(eventType, { detail }));
  },

  /**
   * Subscribe to an event. Returns an unsubscribe function for useEffect cleanup.
   * @param {string} eventType
   * @param {function} handler
   * @returns {function} unsubscribe
   */
  on(eventType, handler) {
    bus.addEventListener(eventType, handler);
    return () => bus.removeEventListener(eventType, handler);
  },
};

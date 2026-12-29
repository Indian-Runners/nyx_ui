/**
 * Persistance du sélecteur global de temps entre deux chargements de page.
 *
 * Le store Vuex est recréé à chaque reload et `Main.vue` réappliquait les sept derniers jours :
 * la sélection de l'utilisateur (plage absolue, période relative, jour/semaine/mois/année ou plage
 * choisie sur un graphique) était perdue. La sélection est conservée dans `localStorage`, comme
 * la langue et le thème.
 */

export const TIME_SELECTION_STORAGE_KEY = "nyxTimeSelection";

const ABSOLUTE_SUBTYPES = ["classic", "day", "week", "month", "year"];
const RELATIVE_TYPES = ["m", "h", "d", "w"];

function storageOf(storage) {
  if (storage) return storage;
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch (e) {
    return null;
  }
}

function toTimestamp(value) {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

/** Normalise une sélection (événement `setTimeRange` ou objet stocké) en objet sérialisable. */
export function normalizeTimeSelection(selection) {
  if (!selection || typeof selection !== "object") return null;
  if (selection.type === "relative") {
    const relativeValue = Number(selection.relativeValue);
    if (!Number.isFinite(relativeValue) || relativeValue <= 0) return null;
    const relativeType = RELATIVE_TYPES.includes(selection.relativeType)
      ? selection.relativeType
      : "h";
    return {
      type: "relative",
      subtype: "classic",
      relativeType,
      relativeValue,
    };
  }
  if (selection.type !== "absolute") return null;
  if (!Array.isArray(selection.range) || selection.range.length !== 2) return null;
  const start = toTimestamp(selection.range[0]);
  const end = toTimestamp(selection.range[1]);
  if (start === null || end === null || end < start) return null;
  const subtype = ABSOLUTE_SUBTYPES.includes(selection.subtype)
    ? selection.subtype
    : "classic";
  return {
    type: "absolute",
    subtype,
    range: [new Date(start), new Date(end)],
  };
}

/** La sélection mémorisée, ou `null` si absente/illisible/invalide. */
export function readStoredTimeSelection(storage) {
  const store = storageOf(storage);
  if (!store) return null;
  let raw = null;
  try {
    raw = store.getItem(TIME_SELECTION_STORAGE_KEY);
  } catch (e) {
    return null;
  }
  if (!raw) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (parsed && parsed.type === "absolute" && Array.isArray(parsed.range)) {
    parsed = { ...parsed, range: parsed.range.map((value) => new Date(value)) };
  }
  return normalizeTimeSelection(parsed);
}

/** Mémorise la sélection ; les erreurs de stockage sont ignorées. */
export function storeTimeSelection(selection, storage) {
  const normalized = normalizeTimeSelection(selection);
  if (!normalized) return;
  const store = storageOf(storage);
  if (!store) return;
  const payload = {
    type: normalized.type,
    subtype: normalized.subtype,
  };
  if (normalized.type === "relative") {
    payload.relativeType = normalized.relativeType;
    payload.relativeValue = normalized.relativeValue;
  } else {
    payload.range = normalized.range.map((value) => value.getTime());
  }
  try {
    store.setItem(TIME_SELECTION_STORAGE_KEY, JSON.stringify(payload));
  } catch (e) {
    /* stockage refusé : la sélection reste en mémoire pour la session */
  }
}

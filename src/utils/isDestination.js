// A pin from the app: { name, lngLat: [lng, lat] }.
export const isDestination = (d) =>
  typeof d?.name === "string" &&
  Array.isArray(d.lngLat) &&
  d.lngLat.length === 2 &&
  d.lngLat.every((n) => typeof n === "number" && Number.isFinite(n));

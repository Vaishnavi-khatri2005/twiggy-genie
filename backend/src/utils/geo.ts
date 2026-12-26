import type { City } from "./normalizers.js";

export interface Coordinates {
  lat: number;
  lng: number;
}

export const CITY_CENTROIDS: Record<City, Coordinates> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function getCityCentroid(city: string): Coordinates {
  return (CITY_CENTROIDS as Record<string, Coordinates>)[city] ?? CITY_CENTROIDS.Bengaluru;
}

/**
 * Computes great-circle distance in kilometers between two WGS84 coordinates.
 */
export function haversineDistanceKm(a: Coordinates, b: Coordinates): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Estimates travel minutes from distance using urban delivery speed (~20 km/h) + 5 min pickup/dropoff buffer.
 */
export function estimateTravelMinutes(from: Coordinates, to: Coordinates): number {
  const distanceKm = haversineDistanceKm(from, to);
  const rideMins = Math.ceil((distanceKm / 20) * 60);
  return Math.max(5, rideMins + 5);
}

/**
 * Total delivery ETA = prep_minutes + travel_minutes(restaurant -> user address).
 */
export function calculateDeliveryEtaMinutes(
  prepMinutes: number,
  restaurantCoords: Coordinates,
  userCoords: Coordinates
): { distanceKm: number; travelMinutes: number; totalEtaMinutes: number } {
  const distanceKm = Math.round(haversineDistanceKm(restaurantCoords, userCoords) * 100) / 100;
  const travelMinutes = estimateTravelMinutes(restaurantCoords, userCoords);
  return {
    distanceKm,
    travelMinutes,
    totalEtaMinutes: prepMinutes + travelMinutes,
  };
}

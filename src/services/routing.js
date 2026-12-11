// OpenRouteService: OpenStreetMap-based routing. Free plan, needs an API key
// (ORS_API_KEY in .env). Called only from here, so the key never ships in
// the app.
// api.heigit.org replaces the deprecated api.openrouteservice.org, and only
// it gives the key its full quota (2000/day; the old domain allows 200).
const ORS_URL = "https://api.heigit.org/openrouteservice/v2/directions";

// The main route plus at most one alternative that shares no more than 60%
// of its road with it — so the two are never the same road. (With 3, the two
// alternatives could be almost identical to each other: ORS only compares
// each with the main route.) ORS allows this only for routes under 100 km.
const ALTERNATIVES = { target_count: 2, share_factor: 0.6, weight_factor: 1.6 };
// ORS's error code for "too long for alternative routes".
const TOO_LONG_FOR_ALTERNATIVES = 2004;
// How far (degrees, either side) a rerouted start may turn from the way the
// user is going: enough for a curve, not for turning around.
const COURSE_DEVIATION = 45;

async function request(profile, body) {
  let response;
  try {
    response = await fetch(`${ORS_URL}/${profile}/geojson`, {
      method: "POST",
      headers: {
        Authorization: process.env.ORS_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    // fetch itself failed: ORS unreachable. Marked so the app can retry.
    error.isNetworkError = true;
    throw error;
  }
  return { ok: response.ok, data: await response.json() };
}

// The main route plus an alternative; a long trip (no alternatives allowed)
// asks again for just the one route. `bearings` (optional) is ORS's
// [[direction, allowed deviation], ...], one pair per point.
async function requestRoutes(profile, coordinates, bearings) {
  const body = { coordinates, ...(bearings && { bearings }) };
  const result = await request(profile, {
    ...body,
    alternative_routes: ALTERNATIVES,
  });
  if (result.data.error?.code === TOO_LONG_FOR_ALTERNATIVES) {
    return request(profile, body);
  }
  return result;
}

// Routes between two [lng, lat] points. `profile` is an ORS profile:
// "driving-car", "cycling-regular", "foot-walking".
// Resolves to { routes, bounds }, or throws. The first route is ORS's best;
// each is { geometry, distance (m), duration (s), steps }. `bounds` covers
// them all.
//
// `course` (degrees from north, optional): the way the user is already
// travelling, so the route starts in that direction instead of turning them
// around (e.g. on the far side of a divided road). If no route starts that
// way (a dead end), it's asked again without it.
export async function fetchRoutes(start, end, profile, course = null) {
  const coordinates = [start, end];
  let { ok, data } = await requestRoutes(
    profile,
    coordinates,
    course == null
      ? null
      : [
          [Math.round(course), COURSE_DEVIATION],
          [0, 180], // any direction at the pin
        ],
  );
  if (course != null && (!ok || !data.features?.length)) {
    ({ ok, data } = await requestRoutes(profile, coordinates, null));
  }

  // Errors come back as { error: { code, message } } with a non-200 status.
  if (!ok || !data.features?.length) {
    throw new Error(data.error?.message ?? "No route found");
  }

  return {
    routes: data.features.map((feature) => ({
      geometry: feature.geometry, // GeoJSON LineString
      distance: feature.properties.summary.distance,
      duration: feature.properties.summary.duration,
      // ORS sends these by default (instructions: true). Each step covers
      // geometry points wayPoints[0]..wayPoints[1]; used for the time left.
      steps: (feature.properties.segments ?? []).flatMap((segment) =>
        segment.steps.map((step) => ({
          distance: step.distance,
          duration: step.duration,
          wayPoints: step.way_points,
        })),
      ),
    })),
    bounds: data.bbox, // [west, south, east, north]
  };
}

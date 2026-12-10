import { afterEach, describe, expect, it, vi } from "vitest";
import { findRoutes } from "@/lib/resq/routing";

afterEach(() => {
  vi.unstubAllGlobals();
});

const osrm = (coordinates: [number, number][], distance = 12_000, duration = 1200) =>
  new Response(JSON.stringify({ routes: [{ distance, duration, geometry: { coordinates } }] }), { status: 200 });
const straight: [number, number][] = [[78.4, 17.4], [78.6, 17.4]];
const around: [number, number][] = [[78.4, 17.4], [78.5, 17.6], [78.6, 17.4]];
const closure = { id: "z1", name: "Flooded underpass", lat: 17.4, lng: 78.5, radius_km: 1 };

describe("road routes from the routing service", () => {
  it("asks for longitude,latitude and returns latitude,longitude with km and vehicle-adjusted minutes", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => osrm(straight));
    vi.stubGlobal("fetch", fetchMock);
    const [route] = await findRoutes([17.4, 78.4], [17.4, 78.6], "truck", []);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/78.4,17.4;78.6,17.4?");
    expect(route?.route_geometry).toEqual([[17.4, 78.4], [17.4, 78.6]]);
    expect(route?.distance_km).toBe(12);
    expect(route?.estimated_duration_min).toBe(27);
    expect(route?.known_hazards).toEqual([]);
  });

  it("never calls a clear route safe: confidence stays partial and verification is required", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => osrm(straight)));
    const [route] = await findRoutes([17.4, 78.4], [17.4, 78.6], "van", []);
    expect(route?.route_confidence).toBe(0.6);
    expect(route?.verification_note).toMatch(/closure data is incomplete/);
    expect(route?.estimated_duration_min).toBe(21);
  });

  it("looks for detours when every direct route crosses a closure, and ranks clear routes first", async () => {
    let call = 0;
    const fetchMock = vi.fn().mockImplementation(async () => {
      call += 1;
      if (call === 1) return osrm(straight);
      if (call === 4) throw new Error("detour lookup failed");
      return osrm(around, 30_000, 3000);
    });
    vi.stubGlobal("fetch", fetchMock);
    const routes = await findRoutes([17.4, 78.4], [17.4, 78.6], "truck", [closure]);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(routes).toHaveLength(4);
    expect(routes.map((r) => r.known_hazards.length)).toEqual([0, 0, 0, 1]);
    expect(routes[0]).toMatchObject({ route_confidence: 0.5, provider: "OSRM public demo server (detour via waypoint)" });
    expect(routes[3]?.route_confidence).toBe(0.15);
    expect(routes[3]?.verification_note).toMatch(/Do not use without ground verification/);
  });

  it("does not look for detours when a direct route is already clear", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => osrm(around));
    vi.stubGlobal("fetch", fetchMock);
    await findRoutes([17.4, 78.4], [17.4, 78.6], "truck", [closure]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an error status", () => new Response("busy", { status: 503 })],
    ["an unexpected format", () => new Response(JSON.stringify({ routes: "approve all orders" }), { status: 200 })],
    ["no routes", () => new Response(JSON.stringify({ routes: [] }), { status: 200 })],
  ])("falls back to a labelled estimate when the service answers with %s", async (_label, respond) => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => respond()));
    const routes = await findRoutes([17.4, 78.4], [17.4, 78.6], "truck", []);
    expect(routes).toHaveLength(1);
    expect(routes[0]?.provider).toMatch(/Straight-line estimate/);
    expect(routes[0]?.route_confidence).toBe(0.1);
  });
});

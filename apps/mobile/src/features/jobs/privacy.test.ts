import { describe, expect, it } from 'vitest';
import { hasExactLocation, jobTelemetry, locationTelemetry, locationText } from './privacy.js';
import { makeJob, makeLocation } from './testing.js';

const EXACT = makeLocation({
  latitude: 51.5074,
  longitude: -0.1278,
  addressLine1: '10 Downing Street',
  addressLine2: 'Flat 3',
  city: 'London',
  postcode: 'SW1A 2AA',
  exact: true,
  radiusMeters: 0,
});

describe('location display', () => {
  it('shows the full address only when the API marked it exact', () => {
    expect(hasExactLocation(EXACT)).toBe(true);
    expect(locationText(EXACT)).toBe('10 Downing Street, Flat 3, London, SW1A 2AA');
  });

  it('falls back to an approximate area and never leaks coordinates', () => {
    const approximate = makeLocation({ city: 'London', radiusMeters: 2400 });
    const text = locationText(approximate);
    expect(hasExactLocation(approximate)).toBe(false);
    expect(text).toBe('Approximate area: about 2 km around London');
    expect(text).not.toContain('latitude');
    expect(text).not.toMatch(/-?\d+\.\d{3,}/);
  });
});

describe('telemetry', () => {
  it('is built by allow-list so no address, coordinates, or description escape', () => {
    const job = makeJob({ location: EXACT, description: 'The gate code is 4321.' });
    const telemetry = JSON.stringify(jobTelemetry(job));
    expect(telemetry).toContain(job.id);
    expect(telemetry).toContain('"hasExactLocation":true');
    expect(telemetry).not.toContain('Downing');
    expect(telemetry).not.toContain('4321');
    expect(telemetry).not.toContain('51.5074');
    expect(telemetry).not.toContain('latitude');
  });

  it('logs only exactness and radius for a location', () => {
    expect(JSON.stringify(locationTelemetry(EXACT))).toBe('{"exact":true,"radiusMeters":0}');
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RAIL_CORRIDORS,
  ROAD_ONLY_CORRIDORS,
  buildWesternFrontMap,
} from '../data/mapWesternFront.ts';
import { GMT_VECTOR_BASEMAP } from './gmtVectorBasemapData.ts';
import {
  buildAtlasVectorGeometry,
  buildCanonicalTransportPolylines,
  buildOrderedCorridorPolylines,
  chaikinSmooth,
  chainEdgeSegments,
  deterministicHash2D,
  geoToWorld,
  getAtlasSectorCaption,
  SECONDARY_TOWNS,
} from './mapAtlasBasemap.ts';

describe('mapAtlasBasemap — Pure-vector GMT boardgame geometry & helpers', () => {
  it('builds finite closed land polygons, international borders, biomes, and 18 river polylines', () => {
    const geo = buildAtlasVectorGeometry();
    assert.ok(geo.mainland.length >= 60, 'mainland polygon should be smoothly subdivided');
    assert.ok(geo.britain.length >= 20, 'britain polygon should be smoothly subdivided');
    assert.equal(geo.islands.length, 6, 'expected 6 Western Europe islands');
    assert.equal(geo.allLandPolys.length, 9, 'mainland + britain + denmark + 6 islands');
    assert.equal(geo.neutralPolys.length, 5, 'britain + denmark + switzerland + spain + italy');
    assert.equal(geo.intlBorders.length, 6, 'expected 6 international border chains');

    for (const poly of geo.allLandPolys) {
      for (const pt of poly) {
        assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y));
      }
    }

    for (const key of [
      'rhine', 'seine', 'loire', 'rhone', 'meuse', 'moselle',
      'scheldt', 'waal', 'orne', 'somme', 'marne', 'garonne',
      'dordogne', 'thames', 'saone', 'main', 'neckar', 'weser',
    ]) {
      const river = geo.rivers[key];
      assert.ok(river !== undefined && river.length >= 4, `expected river polyline for ${key}`);
    }
    assert.ok(SECONDARY_TOWNS.length >= 40, 'expected >= 40 secondary historical towns');
  });

  it('ships valid resolution-independent GMT_VECTOR_BASEMAP contour layers for coastlines, forests, bocage, and 3-tier hills', () => {
    assert.equal(GMT_VECTOR_BASEMAP.referenceHexSize, 28);
    assert.ok(GMT_VECTOR_BASEMAP.land.length >= 15, 'expected mainland + Britain + islands');
    assert.ok(GMT_VECTOR_BASEMAP.forest.length >= 50, 'expected detailed woodland contours');
    assert.ok(GMT_VECTOR_BASEMAP.hill1.length >= 40, 'expected tier-1 foothill contours');
    assert.ok(GMT_VECTOR_BASEMAP.hill2.length >= 20, 'expected tier-2 highland contours');
    assert.ok(GMT_VECTOR_BASEMAP.hill3.length >= 20, 'expected tier-3 alpine peak contours');
    assert.ok(GMT_VECTOR_BASEMAP.bocage.length >= 40, 'expected bocage contours');

    for (const layer of [
      GMT_VECTOR_BASEMAP.land,
      GMT_VECTOR_BASEMAP.bocage,
      GMT_VECTOR_BASEMAP.hill1,
      GMT_VECTOR_BASEMAP.hill2,
      GMT_VECTOR_BASEMAP.hill3,
      GMT_VECTOR_BASEMAP.forest,
    ]) {
      for (const flat of layer) {
        assert.equal(flat.length % 2, 0, 'flat polygon must have even coordinate count');
        assert.ok(flat.length >= 8, 'polygon must have at least 4 vertices');
        for (const v of flat) {
          assert.ok(Number.isFinite(v), 'all vector coordinates must be finite');
        }
      }
    }
  });

  it('produces deterministic hash values in [0, 1) and preserves open endpoints under chaikinSmooth', () => {
    const a = deterministicHash2D(9, 13, 11);
    const b = deterministicHash2D(9, 13, 11);
    assert.equal(a, b);
    assert.ok(a >= 0 && a < 1);

    const openPts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    const smoothed = chaikinSmooth(openPts, 2, false);
    assert.ok(smoothed.length > openPts.length);
    assert.deepEqual(smoothed[0], openPts[0]);
    assert.deepEqual(smoothed[smoothed.length - 1], openPts[openPts.length - 1]);
  });

  it('chains unordered frontline segments into continuous polylines cleanly', () => {
    const segs = [
      { p1: { x: 10, y: 0 }, p2: { x: 20, y: 0 } },
      { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } },
      { p1: { x: 20, y: 0 }, p2: { x: 20, y: 10 } },
    ];
    const chains = chainEdgeSegments(segs);
    assert.equal(chains.length, 1);
    assert.equal(chains[0]?.closed, false);
    assert.equal(chains[0]?.pts.length, 4);
  });

  it('expands all canonical RAIL_CORRIDORS and ROAD_ONLY_CORRIDORS into smooth polylines', () => {
    const hexes = buildWesternFrontMap();
    const rails = buildOrderedCorridorPolylines(hexes, RAIL_CORRIDORS);
    const roads = buildOrderedCorridorPolylines(hexes, ROAD_ONLY_CORRIDORS);
    const canonical = buildCanonicalTransportPolylines(hexes);
    assert.equal(rails.length, RAIL_CORRIDORS.length);
    assert.equal(roads.length, ROAD_ONLY_CORRIDORS.length);
    assert.equal(canonical.railPolylines.length, RAIL_CORRIDORS.length);
    assert.equal(canonical.roadPolylines.length, ROAD_ONLY_CORRIDORS.length);
    for (const line of [...rails, ...roads]) {
      assert.ok(line.length >= 2);
    }
  });

  it('maps fractional coordinates monotonically and formats dynamic sector captions', () => {
    const p1 = geoToWorld(7, 11);
    const p2 = geoToWorld(13, 15);
    assert.ok(p2.x > p1.x && p2.y > p1.y);
    assert.match(getAtlasSectorCaption({ col: 8, row: 13 }, 1.7), /NORMANDY/);
    assert.match(getAtlasSectorCaption({ col: 19, row: 8 }, 1.4), /BENELUX/);
    assert.match(getAtlasSectorCaption({ col: 15, row: 15 }, 0.8), /WESTERN FRONT/);
  });
});

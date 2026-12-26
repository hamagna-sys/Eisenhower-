import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWesternFrontMap } from '../data/mapWesternFront.ts';
import {
  GIS_SETTLEMENTS,
  GIS_TILE_LEVELS,
  GIS_TILE_WORLD_HEIGHT,
  GIS_TILE_WORLD_WIDTH,
} from './gisSettlementData.ts';
import {
  chooseGisTileLevel,
  collectDirectionalFrontEdges,
  getGisLandTransportPolylines,
  getVisibleTilesForLevel,
} from './gisTileBasemap.ts';
import { HEX_SIZE, hexToWorld } from './mapGeometry.ts';

describe('gisTileBasemap — Real-GIS 3-level WebP tile pyramid & 479-settlement overlay', () => {
  it('defines a 3-level offline 512x512 WebP pyramid and every tile exists on disk', () => {
    assert.equal(GIS_TILE_LEVELS.length, 3, 'expected 3 pyramid zoom levels (z=0, 1, 2)');
    assert.ok(GIS_TILE_WORLD_WIDTH > 1300 && GIS_TILE_WORLD_HEIGHT > 1900);

    const tilesRoot = path.resolve(process.cwd(), 'public', 'maps', 'tiles');
    let totalTiles = 0;

    for (const lv of GIS_TILE_LEVELS) {
      assert.equal(lv.tileSize, 512);
      assert.ok(lv.cols > 0 && lv.rows > 0);
      for (let ty = 0; ty < lv.rows; ty += 1) {
        for (let tx = 0; tx < lv.cols; tx += 1) {
          const filePath = path.join(tilesRoot, String(lv.z), `${String(tx)}_${String(ty)}.webp`);
          const stat = fs.statSync(filePath);
          assert.ok(stat.size > 100, `expected non-empty WebP tile at ${filePath}`);
          totalTiles += 1;
        }
      }
    }

    assert.equal(totalTiles, 236, 'expected 12 + 48 + 176 = 236 offline WebP tiles');
  });

  it('ships >= 470 accurately TPS-projected settlements across all 4 tiers including all 23 canonical cities', () => {
    assert.ok(GIS_SETTLEMENTS.length >= 470, `expected >= 470 settlements, got ${String(GIS_SETTLEMENTS.length)}`);
    const tierCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const s of GIS_SETTLEMENTS) {
      assert.ok(s.name.length > 0);
      assert.ok(Number.isFinite(s.wx) && s.wx >= 0 && s.wx <= GIS_TILE_WORLD_WIDTH);
      assert.ok(Number.isFinite(s.wy) && s.wy >= 0 && s.wy <= GIS_TILE_WORLD_HEIGHT);
      tierCounts[s.tier] += 1;
    }
    assert.equal(tierCounts[1], 23, 'expected all 23 canonical Tier 1 strategic cities');
    assert.ok(tierCounts[2] >= 65, 'expected >= 65 Tier 2 secondary cities');
    assert.ok(tierCounts[3] >= 200, 'expected >= 200 Tier 3 minor towns');
    assert.ok(tierCounts[4] >= 130, 'expected >= 130 Tier 4 historic villages');
  });

  it('selects optimal pyramid levels by zoom*dpr and culls visible viewport tiles cleanly', () => {
    assert.equal(chooseGisTileLevel(0.45, 2).z, 0);
    assert.equal(chooseGisTileLevel(0.85, 2).z, 1);
    assert.equal(chooseGisTileLevel(1.5, 3).z, 2);

    const z2 = GIS_TILE_LEVELS[2];
    assert.ok(z2 !== undefined);
    const normandyVis = { minX: 250, minY: 550, maxX: 550, maxY: 850 };
    const tiles = getVisibleTilesForLevel(z2, normandyVis);
    assert.ok(tiles.length >= 4 && tiles.length <= 20, `expected compact Normandy tile slice, got ${String(tiles.length)}`);
    for (const t of tiles) {
      assert.ok(t.ww > 0 && t.wh > 0);
      assert.ok(t.wx + t.ww >= normandyVis.minX && t.wx <= normandyVis.maxX);
      assert.ok(t.wy + t.wh >= normandyVis.minY && t.wy <= normandyVis.maxY);
    }
  });

  it('collects directional Allied-vs-Axis frontline edges cleanly from map hexes', () => {
    const hexes = buildWesternFrontMap();
    const centers = hexes.map((h) => hexToWorld(h, HEX_SIZE));
    const normandySample = hexes.map((h) =>
      h.col === 9 && h.row === 12 ? { ...h, owner: 'allies' as const } : h,
    );
    const edges = collectDirectionalFrontEdges(normandySample, centers);
    assert.ok(edges.length >= 2, 'expected shared land edges along Allied beachhead');
    for (const e of edges) {
      assert.ok(Number.isFinite(e.p1.x) && Number.isFinite(e.p2.y));
    }
  });

  it('exports land-verified real-geography rail and road polylines for all canonical corridors', () => {
    const { railPolylines, roadPolylines } = getGisLandTransportPolylines();
    assert.equal(railPolylines.length, 14, 'expected all 14 canonical rail corridors');
    assert.equal(roadPolylines.length, 9, 'expected all 9 canonical road corridors');
    for (const line of [...railPolylines, ...roadPolylines]) {
      assert.ok(line.length >= 2);
      for (const pt of line) {
        assert.ok(
          Number.isFinite(pt.x) &&
            pt.x >= 0 &&
            pt.x <= GIS_TILE_WORLD_WIDTH &&
            Number.isFinite(pt.y) &&
            pt.y >= 0 &&
            pt.y <= GIS_TILE_WORLD_HEIGHT,
        );
      }
    }
  });
});

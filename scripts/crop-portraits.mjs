#!/usr/bin/env node
// Milestone 3 — Frame-Edge-Detecting Commander Portrait Cropper.
// Reads all 6 raw portrait sheets in Graphics&Assets/ and extracts clean, centered,
// 256x256 square JPEGs into public/portraits/<commander_id>.jpg for all 33 IDs in
// COMMANDER_PORTRAIT_IDS (src/data/staffRoster.ts).
//
// Usage:
//   node scripts/crop-portraits.mjs
//   node scripts/crop-portraits.mjs --contact-sheet /path/to/contact_sheet.png

import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { COMMANDER_PORTRAIT_IDS } from '../src/data/staffRoster.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(REPO_ROOT, 'Graphics&Assets');
const OUTPUT_DIR = path.join(REPO_ROOT, 'public', 'portraits');

const TARGET_SIZE = 256;
const JPEG_QUALITY = 86;
const EDGE_SAFETY_INSET_PX = 2;

// Authoritative sheet-to-commander order verified against docs/00 Sec 2
// and visual inspection of all 6 sheets in Graphics&Assets/.
const SHEET_MANIFEST = [
  {
    file: 'allied_commanders_sheet1.jpg',
    cols: 3,
    rows: 2,
    ids: ['eisenhower', 'bradley', 'patton', 'montgomery', 'marshall', 'bedell_smith'],
  },
  {
    file: 'allied_commanders_sheet2.jpg',
    cols: 3,
    rows: 2,
    ids: ['devers', 'harris', 'spaatz', 'de_gaulle', 'jch_lee', 'k_strong'],
  },
  {
    file: 'allied_commanders_sheet3.jpg',
    cols: 3,
    rows: 2,
    ids: ['h_bull', 'ramsay', 'tedder', 'gerow', 'collins', 'horrocks'],
  },
  {
    file: 'allied_commanders_sheet4.jpg',
    cols: 3,
    rows: 2,
    ids: ['hodges', 'dempsey', 'crerar', 'simpson', 'patch', 'de_lattre'],
  },
  {
    file: 'allied_commanders_sheet5.jpg',
    cols: 3,
    rows: 2,
    ids: ['leigh_mallory', 'grasett', 'brereton', 'doolittle', 'vandenberg', 'coningham'],
  },
  {
    file: 'axis_commanders_silhouettes.jpg',
    cols: 3,
    rows: 1,
    ids: ['von_rundstedt', 'model', 'ob_west_hq'],
  },
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function extractSpans(flags, minLength) {
  const spans = [];
  let start = -1;
  for (let i = 0; i < flags.length; i += 1) {
    if (flags[i]) {
      if (start === -1) start = i;
    } else {
      if (start !== -1 && i - start >= minLength) {
        spans.push([start, i - 1]);
      }
      start = -1;
    }
  }
  if (start !== -1 && flags.length - start >= minLength) {
    spans.push([start, flags.length - 1]);
  }
  return spans;
}

function validateManifestAgainstRoster() {
  const manifestIds = SHEET_MANIFEST.flatMap((sheet) => sheet.ids);
  if (manifestIds.length !== COMMANDER_PORTRAIT_IDS.length) {
    throw new Error(
      `Manifest count (${manifestIds.length}) != COMMANDER_PORTRAIT_IDS (${COMMANDER_PORTRAIT_IDS.length})`,
    );
  }
  for (let i = 0; i < manifestIds.length; i += 1) {
    if (manifestIds[i] !== COMMANDER_PORTRAIT_IDS[i]) {
      throw new Error(
        `Manifest ID mismatch at index ${i}: expected '${COMMANDER_PORTRAIT_IDS[i]}', got '${manifestIds[i]}'`,
      );
    }
  }
}

/**
 * Detects each cell's inner portrait artwork rectangle on a sheet by:
 * 1. Finding pure-background column & row gutters separating framed portraits
 *    (ignoring floating nameplates/plaques below frames).
 * 2. Tightening to each cell's dark outer frame border and measuring border thickness.
 * 3. Detecting and stripping any 4-sided inner white mat + inner bevel shadow
 *    (e.g. Sheet 3 thin mat and Axis wide gallery mat).
 * 4. Otherwise detecting and stripping any embedded bottom nameplate band separated
 *    by an internal horizontal rule (e.g. Sheet 1).
 * 5. Applying a 2px safety inset and taking a centered square crop.
 */
function detectSheetPortraitBoxes(grayPixels, width, height, sheet) {
  const px = (x, y) => grayPixels[y * width + x];

  // 1. Locate column bands via full-height dark-pixel spans (pure off-white gutters separate columns).
  const colActive = new Array(width).fill(false);
  for (let x = 0; x < width; x += 1) {
    let dark = 0;
    for (let y = 0; y < height; y += 1) {
      if (px(x, y) < 140) dark += 1;
    }
    colActive[x] = dark >= 4;
  }
  const colBands = extractSpans(colActive, 220);
  if (colBands.length !== sheet.cols) {
    throw new Error(
      `${sheet.file}: expected ${sheet.cols} column bands, detected ${colBands.length} (${JSON.stringify(colBands)})`,
    );
  }

  const isDarkRow = (y, xA, xB, thresh = 115, minFrac = 0.85) => {
    let dark = 0;
    const total = xB - xA + 1;
    for (let x = xA; x <= xB; x += 1) {
      if (px(x, y) < thresh) dark += 1;
    }
    return dark / total >= minFrac;
  };

  const isDarkCol = (x, yA, yB, thresh = 115, minFrac = 0.85) => {
    let dark = 0;
    const total = yB - yA + 1;
    for (let y = yA; y <= yB; y += 1) {
      if (px(x, y) < thresh) dark += 1;
    }
    return dark / total >= minFrac;
  };

  // Detect vertical row bands independently per column (handles slight per-column alignment shifts).
  const colRowBands = colBands.map(([colL, colR], c) => {
    const rowActive = new Array(height).fill(false);
    for (let y = 0; y < height; y += 1) {
      let dark = 0;
      for (let x = colL; x <= colR; x += 1) {
        if (px(x, y) < 130) dark += 1;
      }
      rowActive[y] = dark >= 2;
    }
    const rowBands = extractSpans(rowActive, 220);
    if (rowBands.length !== sheet.rows) {
      throw new Error(
        `${sheet.file} col ${c}: expected ${sheet.rows} row bands, detected ${rowBands.length} (${JSON.stringify(rowBands)})`,
      );
    }
    return rowBands;
  });

  const results = [];

  for (let r = 0; r < sheet.rows; r += 1) {
    for (let c = 0; c < sheet.cols; c += 1) {
      const id = sheet.ids[r * sheet.cols + c];
      const [colL, colR] = colBands[c];
      const [rawT, rawB] = colRowBands[c][r];

      // 2. Tighten to exact outer dark frame edges for this cell.
      let outerL = colL;
      let outerR = colR;
      while (outerL < colR && !isDarkCol(outerL, rawT + 8, rawB - 8, 130, 0.85)) outerL += 1;
      while (outerR > colL && !isDarkCol(outerR, rawT + 8, rawB - 8, 130, 0.85)) outerR -= 1;

      let outerT = rawT;
      let outerB = rawB;
      while (outerT < rawB && !isDarkRow(outerT, outerL + 8, outerR - 8, 130, 0.85)) outerT += 1;
      while (outerB > rawT && !isDarkRow(outerB, outerL + 8, outerR - 8, 130, 0.85)) outerB -= 1;

      // Measure dark border thickness cleanly (allow up to 2px outer anti-aliasing < 135, then solid dark < 105).
      const measureBorderThickness = (probeFn) => {
        let d = 0;
        while (d < 2 && probeFn(d, 135)) d += 1;
        while (d < 24 && probeFn(d, 105)) d += 1;
        return d;
      };
      // Use upper 40% for left/right borders so dark uniforms near bottom cannot inflate border thickness.
      const upperSideEnd = outerT + Math.floor((outerB - outerT) * 0.4);
      const tThick = measureBorderThickness((d, th) =>
        isDarkRow(outerT + d, outerL + 15, outerR - 15, th, 0.88),
      );
      const lThick = measureBorderThickness((d, th) =>
        isDarkCol(outerL + d, outerT + 15, upperSideEnd, th, 0.88),
      );
      const rThick = measureBorderThickness((d, th) =>
        isDarkCol(outerR - d, outerT + 15, upperSideEnd, th, 0.88),
      );
      const frameThick = Math.max(1, median([tThick, lThick, rThick]));

      let inL = outerL + Math.min(lThick, frameThick + 2);
      let inR = outerR - Math.min(rThick, frameThick + 2);
      let inT = outerT + Math.min(tThick, frameThick + 2);
      let inB = outerB - frameThick;

      // 3. Check for a 4-sided inner white mat (present on Sheet 3 and Axis silhouettes).
      const findMatInnerEdge = (side) => {
        const maxScan = 55;
        const profile = [];
        for (let d = 0; d < maxScan; d += 1) {
          const samples = [];
          if (side === 'T') {
            for (let x = inL + 40; x <= inR - 40; x += 1) samples.push(px(x, inT + d));
          } else if (side === 'B') {
            for (let x = inL + 40; x <= inR - 40; x += 1) samples.push(px(x, inB - d));
          } else if (side === 'L') {
            for (let y = inT + 40; y <= inB - 40; y += 1) samples.push(px(inL + d, y));
          } else {
            for (let y = inT + 40; y <= inB - 40; y += 1) samples.push(px(inR - d, y));
          }
          const brightFrac = samples.filter((v) => v >= 212).length / samples.length;
          const med = median(samples);
          profile.push({ d, brightFrac, med });
        }

        // Locate the contiguous bright white mat band starting within 18px of inner frame edge
        // (allows for gallery frame inner shadow bevel before the white mat).
        let matStart = -1;
        let matEnd = -1;
        for (let d = 0; d < maxScan; d += 1) {
          if (profile[d].brightFrac >= 0.85 && profile[d].med >= 215) {
            if (matStart === -1) {
              if (d > 18) break;
              matStart = d;
            }
            matEnd = d;
          } else if (matStart !== -1) {
            break;
          }
        }

        if (matStart !== -1 && matEnd - matStart + 1 >= 3) {
          let edge = matEnd + 1;
          const maxEdge = Math.min(maxScan - 1, matEnd + 5);
          // Walk past the sharp anti-aliasing / bevel drop leaving the white mat
          // (bounded to <= 5px past matEnd so light-gray studio backdrops are never consumed).
          while (
            edge < maxEdge &&
            profile[edge].med < profile[edge - 1].med - 5
          ) {
            edge += 1;
          }
          // Skip a 1px dark bevel shadow groove if luminance immediately rebounds inside the artwork.
          if (edge + 1 < maxScan && profile[edge].med < profile[edge + 1].med - 6) {
            edge += 1;
          }
          return { found: true, edge };
        }
        return { found: false, edge: 0 };
      };

      const mT = findMatInnerEdge('T');
      const mB = findMatInnerEdge('B');
      const mL = findMatInnerEdge('L');
      const mR = findMatInnerEdge('R');
      const hasMat = mT.found && mB.found && mL.found && mR.found;
      let hasNameplate = false;

      if (hasMat) {
        inT += mT.edge;
        inB -= mB.edge;
        inL += mL.edge;
        inR -= mR.edge;
      } else {
        // 4. Otherwise check for an embedded bottom nameplate box inside the outer frame (Sheet 1).
        const rowBrightFrac = (y) => {
          let bright = 0;
          const xA = inL + 6;
          const xB = inR - 6;
          for (let x = xA; x <= xB; x += 1) {
            if (px(x, y) > 220) bright += 1;
          }
          return bright / (xB - xA + 1);
        };
        if (inB - 6 > inT + 120 && rowBrightFrac(inB - 6) >= 0.72) {
          for (let y = inB - 8; y >= Math.max(inT + 150, outerB - 80); y -= 1) {
            if (isDarkRow(y, inL + 6, inR - 6, 105, 0.92)) {
              inB = y - frameThick;
              hasNameplate = true;
              break;
            }
          }
        }
      }

      // 5. Apply uniform safety inset to remove 1-2px JPEG ringing or border halo, then square-crop.
      const artL = inL + EDGE_SAFETY_INSET_PX;
      const artR = inR - EDGE_SAFETY_INSET_PX;
      const artT = inT + EDGE_SAFETY_INSET_PX;
      const artB = inB - EDGE_SAFETY_INSET_PX;
      const artW = artR - artL + 1;
      const artH = artB - artT + 1;

      if (artW < 200 || artH < 200) {
        throw new Error(`${sheet.file} (${id}): detected artwork box too small (${artW}x${artH})`);
      }

      const side = Math.min(artW, artH);
      const cropLeft = artL + Math.floor((artW - side) / 2);
      // Slight top-bias if portrait is taller than wide so heads/caps are never clipped.
      const cropTop = artT + Math.floor((artH - side) * 0.25);

      if (
        cropLeft < 0 ||
        cropTop < 0 ||
        cropLeft + side > width ||
        cropTop + side > height
      ) {
        throw new Error(
          `${sheet.file} (${id}): crop out of bounds (${cropLeft},${cropTop},${side}) for ${width}x${height}`,
        );
      }

      results.push({
        id,
        sheetFile: sheet.file,
        hasMat,
        hasNameplate,
        artW,
        artH,
        crop: { left: cropLeft, top: cropTop, width: side, height: side },
      });
    }
  }

  return results;
}

function escapeXml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

async function generateContactSheet(entries, outputPath) {
  const cols = 6;
  const rows = Math.ceil(entries.length / cols);
  const tileSize = 180;
  const labelHeight = 28;
  const pad = 12;
  const headerHeight = 46;
  const cellW = tileSize + pad;
  const cellH = tileSize + labelHeight + pad;
  const canvasW = cols * cellW + pad;
  const canvasH = headerHeight + rows * cellH + pad;

  const composites = [];
  const svgRects = [];
  const svgTexts = [
    `<text x="${pad}" y="30" font-family="monospace" font-size="18" font-weight="bold" fill="#1F2326">EISENHOWER! — ALL ${entries.length} CROPPED COMMANDER PORTRAITS (256x256 SOURCE VERIFICATION)</text>`,
  ];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * cellW;
    const y = headerHeight + pad + row * cellH;

    const thumbBuf = await sharp(entry.outPath)
      .resize(tileSize, tileSize, { kernel: sharp.kernel.lanczos3 })
      .png()
      .toBuffer();

    composites.push({ input: thumbBuf, left: x, top: y });
    svgRects.push(
      `<rect x="${x - 1}" y="${y - 1}" width="${tileSize + 2}" height="${tileSize + 2}" fill="none" stroke="#1F2326" stroke-width="2" />`,
    );
    const label = `${String(i + 1).padStart(2, '0')}. ${entry.id}`;
    svgTexts.push(
      `<text x="${x + tileSize / 2}" y="${y + tileSize + 19}" text-anchor="middle" font-family="monospace" font-size="13" font-weight="bold" fill="#1F2326">${escapeXml(label)}</text>`,
    );
  }

  const overlaySvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}">${svgRects.join('')}${svgTexts.join('')}</svg>`,
  );

  await mkdir(path.dirname(outputPath), { recursive: true });
  await sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 4,
      background: { r: 245, g: 241, b: 230, alpha: 1 },
    },
  })
    .composite([...composites, { input: overlaySvg, left: 0, top: 0 }])
    .png()
    .toFile(outputPath);

  console.log(`\nContact sheet written to: ${outputPath} (${canvasW}x${canvasH})`);
}

async function main() {
  validateManifestAgainstRoster();

  const args = process.argv.slice(2);
  let contactSheetPath = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--contact-sheet' && args[i + 1]) {
      contactSheetPath = path.resolve(args[i + 1]);
      i += 1;
    }
  }

  await mkdir(OUTPUT_DIR, { recursive: true });
  await rm(path.join(OUTPUT_DIR, '.gitkeep'), { force: true });

  const processed = [];
  let totalBytes = 0;
  let minBytes = Infinity;
  let maxBytes = 0;

  for (const sheet of SHEET_MANIFEST) {
    const srcPath = path.join(ASSETS_DIR, sheet.file);
    const { data, info } = await sharp(srcPath)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const cells = detectSheetPortraitBoxes(data, info.width, info.height, sheet);
    console.log(`\n[${sheet.file}] (${info.width}x${info.height})`);

    for (const cell of cells) {
      const outPath = path.join(OUTPUT_DIR, `${cell.id}.jpg`);
      await sharp(srcPath)
        .extract(cell.crop)
        .resize(TARGET_SIZE, TARGET_SIZE, { kernel: sharp.kernel.lanczos3 })
        .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
        .toFile(outPath);

      // Verify decoded output immediately via sharp.
      const outInfo = await stat(outPath);
      const outImg = sharp(outPath);
      const outMeta = await outImg.metadata();
      const outStats = await outImg.stats();

      if (
        outMeta.format !== 'jpeg' ||
        outMeta.width !== TARGET_SIZE ||
        outMeta.height !== TARGET_SIZE
      ) {
        throw new Error(
          `Output verification failed for ${cell.id}: got ${outMeta.format} ${outMeta.width}x${outMeta.height}`,
        );
      }
      if (!outStats.channels.some((ch) => ch.stdev > 1)) {
        throw new Error(`Output image appears blank for ${cell.id}`);
      }

      totalBytes += outInfo.size;
      minBytes = Math.min(minBytes, outInfo.size);
      maxBytes = Math.max(maxBytes, outInfo.size);

      console.log(
        `  [OK] ${cell.id.padEnd(14)} crop=(${cell.crop.left},${cell.crop.top},${cell.crop.width}x${cell.crop.height}) art=${cell.artW}x${cell.artH} mat=${cell.hasMat ? 'Y' : 'N'} np=${cell.hasNameplate ? 'Y' : 'N'} -> ${TARGET_SIZE}x${TARGET_SIZE} (${(outInfo.size / 1024).toFixed(1)} KB)`,
      );

      processed.push({ ...cell, outPath, bytes: outInfo.size });
    }
  }

  console.log(
    `\nCropped & verified ${processed.length}/${COMMANDER_PORTRAIT_IDS.length} portraits: ` +
      `${TARGET_SIZE}x${TARGET_SIZE} JPEG (q=${JPEG_QUALITY}), ` +
      `per-file ${(minBytes / 1024).toFixed(1)}–${(maxBytes / 1024).toFixed(1)} KB, ` +
      `total ${(totalBytes / 1024).toFixed(1)} KB (${totalBytes.toLocaleString()} bytes).`,
  );

  if (contactSheetPath) {
    await generateContactSheet(processed, contactSheetPath);
  }
}

main().catch((err) => {
  console.error('Portrait cropper failed:', err);
  process.exit(1);
});

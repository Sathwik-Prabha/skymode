import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSnellDisplacement,
  convexGlassHeight,
  convexGlassSlope,
  generateDisplacementField,
  generateFresnelRimField,
  supportsSvgBackdropRefraction,
} from './liquidGlass';

test('convex squircle profile rises monotonically from 0 at outer rim to flat 1 in interior', () => {
  assert.equal(convexGlassHeight(0), 0);
  assert.equal(convexGlassHeight(1), 1);
  assert.ok(convexGlassHeight(0.25) > 0.5);
  assert.ok(convexGlassHeight(0.75) > convexGlassHeight(0.25));
  assert.equal(convexGlassSlope(1), 0);
  assert.ok(convexGlassSlope(0.05) > convexGlassSlope(0.5));
});

test('Snell law refraction returns zero for flat surfaces or n2 <= n1 and increases with IOR', () => {
  assert.equal(computeSnellDisplacement(0, 1.52), 0);
  assert.equal(computeSnellDisplacement(1.5, 1.0), 0);

  const glassLow = computeSnellDisplacement(1.8, 1.33);
  const glassHigh = computeSnellDisplacement(1.8, 1.65);
  assert.ok(glassLow > 0);
  assert.ok(glassHigh > glassLow, 'Higher IOR must bend incident rays more strongly');
});

test('generateDisplacementField keeps crystal interior undistorted and bends edges symmetrically', () => {
  const field = generateDisplacementField({
    width: 64,
    height: 64,
    cornerRadius: 14,
    bezelWidth: 10,
    ior: 1.52,
    thickness: 1.0,
  });

  assert.ok(field.maxDisplacement > 0);
  const pxAt = (x: number, y: number) => {
    const o = (y * field.width + x) * 4;
    return { r: field.data[o], g: field.data[o + 1], b: field.data[o + 2], a: field.data[o + 3] };
  };

  // Exact center must be neutral (128, 128) so card typography is razor-sharp and undistorted
  const center = pxAt(32, 32);
  assert.equal(center.r, 128);
  assert.equal(center.g, 128);
  assert.equal(center.a, 255);

  // Left and right bezels should refract inward symmetrically
  const leftBezel = pxAt(3, 32);
  const rightBezel = pxAt(60, 32);
  assert.ok(leftBezel.r > 140, `Expected left bezel positive X bend, got ${leftBezel.r}`);
  assert.ok(rightBezel.r < 116, `Expected right bezel negative X bend, got ${rightBezel.r}`);
  assert.ok(Math.abs((leftBezel.r - 128) + (rightBezel.r - 128)) <= 1);

  // Top and bottom bezels should refract vertically symmetrically
  const topBezel = pxAt(32, 3);
  const bottomBezel = pxAt(32, 60);
  assert.ok(topBezel.g > 140);
  assert.ok(bottomBezel.g < 116);
});

test('generateFresnelRimField concentrates specular reflection on curved rim and stays clear in interior', () => {
  const rim = generateFresnelRimField({
    width: 64,
    height: 64,
    cornerRadius: 14,
    bezelWidth: 10,
    ior: 1.52,
    thickness: 1.0,
  });

  const alphaAt = (x: number, y: number) => rim.data[(y * rim.width + x) * 4 + 3];
  assert.equal(alphaAt(32, 32), 0, 'Interior should have zero specular haze');
  assert.ok(alphaAt(2, 20) > 15, 'Top-left grazing edge should have bright Fresnel catchlight');
});

test('supportsSvgBackdropRefraction enables SVG refraction on Chromium/Edge and falls back gracefully on Safari/Firefox', () => {
  assert.equal(
    supportsSvgBackdropRefraction({
      userAgent: 'Mozilla/5.0 AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      hasChromeGlobal: true,
      cssSupportsBackdropUrl: true,
    }),
    true
  );

  assert.equal(
    supportsSvgBackdropRefraction({
      userAgent: 'Mozilla/5.0 AppleWebKit/537.36 Edg/131.0.0.0',
      hasChromeGlobal: false,
      cssSupportsBackdropUrl: true,
    }),
    true
  );

  // Safari WebKit lacks SVG backdrop-filter URL execution -> graceful fallback
  assert.equal(
    supportsSvgBackdropRefraction({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      hasChromeGlobal: false,
      cssSupportsBackdropUrl: true,
    }),
    false
  );

  // Firefox Gecko -> graceful fallback
  assert.equal(
    supportsSvgBackdropRefraction({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0',
      hasChromeGlobal: false,
      cssSupportsBackdropUrl: true,
    }),
    false
  );

  // No CSS support -> false even on Chromium
  assert.equal(
    supportsSvgBackdropRefraction({
      userAgent: 'Mozilla/5.0 Chrome/131.0.0.0',
      hasChromeGlobal: true,
      cssSupportsBackdropUrl: false,
    }),
    false
  );
});


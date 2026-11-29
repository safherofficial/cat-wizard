import test from 'node:test';
import assert from 'node:assert/strict';
import { smoothSpellPath, writeSpellRibbonVertices } from '../src/spell-trail.js';

test('smooth path keeps exact endpoints and adds stable intermediate samples', () => {
  const input = [
    { x: 0, y: 1, z: 0 },
    { x: 1, y: 1.2, z: 0 },
    { x: 2, y: 1.4, z: 1 },
    { x: 3, y: 1.6, z: 2 }
  ];
  const smooth = smoothSpellPath(input, 3);
  assert.equal(smooth.length, (input.length - 1) * 3 + 1);
  assert.deepEqual(smooth[0], input[0]);
  assert.deepEqual(smooth.at(-1), input.at(-1));
  assert.ok(smooth.every(point =>
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    Number.isFinite(point.z)
  ));
});

test('smoothing removes duplicate samples without changing gesture endpoints', () => {
  const input = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 2, y: 0, z: 0 }
  ];
  const smooth = smoothSpellPath(input, 2);
  assert.equal(smooth.length, 5);
  assert.deepEqual(smooth[0], input[0]);
  assert.deepEqual(smooth.at(-1), input.at(-1));
});

test('smoothing filters malformed samples and safely handles short paths', () => {
  assert.deepEqual(smoothSpellPath([]), []);
  assert.deepEqual(smoothSpellPath([null, { x: 1, y: 2, z: 3 }]), [
    { x: 1, y: 2, z: 3 }
  ]);
  assert.deepEqual(smoothSpellPath([
    { x: 0, y: 0, z: 0 },
    { x: Number.NaN, y: 1, z: 0 },
    { x: 1, y: 0, z: 0 }
  ]), [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 }
  ]);
});

test('ribbon vertices keep a horizontal path centered with symmetric width', () => {
  const points = [
    { x: 0, y: 1, z: 0 },
    { x: 2, y: 1, z: 0 }
  ];
  const vertices = new Float32Array(points.length * 6);
  assert.equal(writeSpellRibbonVertices(points, vertices, .1, .025), 4);
  assert.ok(Math.abs(vertices[0] - 0) < 1e-6);
  assert.ok(Math.abs(vertices[2] - .1) < 1e-6);
  assert.ok(Math.abs(vertices[3] - 0) < 1e-6);
  assert.ok(Math.abs(vertices[5] + .1) < 1e-6);
  assert.ok(Math.abs(vertices[1] - 1.025) < 1e-6);
});

test('ribbon generation remains finite on vertical and repeated paths', () => {
  const points = [
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 1, z: 2 },
    { x: 0, y: 1, z: 2 }
  ];
  const vertices = new Float32Array(points.length * 6);
  assert.equal(writeSpellRibbonVertices(points, vertices, .08), 6);
  assert.ok(Array.from(vertices).every(Number.isFinite));
});

test('ribbon writer rejects insufficient buffers and invalid widths', () => {
  const points = [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 }
  ];
  assert.equal(writeSpellRibbonVertices(points, new Float32Array(5), .1), 0);
  assert.equal(writeSpellRibbonVertices(points, new Float32Array(12), 0), 0);
});

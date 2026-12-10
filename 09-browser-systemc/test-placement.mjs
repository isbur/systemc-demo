/**
 * New blocks step to the right instead of landing on the previous one.
 */
import assert from 'node:assert/strict';
import { findFreeTopLeft, rectsOverlap } from './app/placement.js';

const bounds = { width: 900, height: 600 };
const width = 112;
const height = 78;
const blocks = [];

for (let i = 0; i < 4; i++) {
  const spot = findFreeTopLeft(blocks, width, height, null, bounds);
  const rect = { ...spot, width, height };
  for (const block of blocks) {
    assert.equal(rectsOverlap(rect, block, 28), false, `block ${i} overlaps an earlier one`);
  }
  blocks.push(rect);
}

assert.ok(blocks[1].x >= blocks[0].x + width, 'second block sits to the right of the first');
assert.ok(blocks[2].x > blocks[1].x, 'third block keeps moving aside');
assert.equal(blocks[0].y, blocks[1].y);

const dropped = findFreeTopLeft([], width, height, { x: 200, y: 180 }, bounds);
const beside = findFreeTopLeft(
  [{ ...dropped, width, height }],
  width,
  height,
  { x: dropped.x, y: dropped.y },
  bounds,
);
assert.equal(rectsOverlap({ ...dropped, width, height }, { ...beside, width, height }, 28), false);
assert.ok(beside.x > dropped.x, 'a drop on an occupied spot steps aside');

console.log('placement test passed', blocks.map((block) => `${block.x},${block.y}`).join(' '));

// PrunaAI/p-video on DeepInfra, and the defaults every clip now inherits.
//
// Two things are worth asserting without spending money: the price, because a spend cap that quotes a number the provider
// does not charge is not a cap; and the shape of the still, because p-video has no aspect argument — the plate is where
// a film's 16:9 or 9:16 is actually enforced.
import test from 'node:test';
import assert from 'node:assert/strict';

const { pvideoCost, PVIDEO_MODEL, PVIDEO_PER_SEC, PVIDEO_MAX_SECONDS, GEN_DEFAULTS, PLATE_SIZE, plateSizeFor } = await import('./genapi.js');

test('p-video is priced from its published per-second rate', () => {
  assert.equal(PVIDEO_MODEL, 'PrunaAI/p-video');
  assert.equal(pvideoCost(5, '720p'), 0.1, '5 s at 720p is ten cents, which is what the provider billed in testing');
  assert.equal(pvideoCost(5, '1080p'), 0.2);
  assert.equal(pvideoCost(10, '720p'), 0.2);
  // draft is a quarter price, the documented way to look before committing
  assert.equal(pvideoCost(5, '720p', true), 0.025);
  // an unknown resolution must not become free
  assert.equal(pvideoCost(5, '4k'), 0.2);
  for (const [res, rate] of Object.entries(PVIDEO_PER_SEC)) assert.ok(rate > 0, `${res} has a price`);
});

test('the studio defaults are p-video, 1080p and 16:9', () => {
  assert.equal(GEN_DEFAULTS.i2vModel, PVIDEO_MODEL);
  assert.equal(GEN_DEFAULTS.resolution, '1080p');
  assert.equal(GEN_DEFAULTS.aspect, '16:9');
  assert.equal(GEN_DEFAULTS.t2iModel, 'black-forest-labs/FLUX-2-klein-9b');
  assert.equal(PVIDEO_MAX_SECONDS, 10);
});

test('the plate carries the film shape, because the clip cannot ask for one', () => {
  assert.equal(PLATE_SIZE['16:9'], '1920x1080');
  assert.equal(PLATE_SIZE['9:16'], '1080x1920');
  assert.equal(plateSizeFor('9:16'), '1080x1920');
  assert.equal(plateSizeFor(), '1920x1080');
});

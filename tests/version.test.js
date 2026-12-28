import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_VERSION } from '../version.js';

test('VERSION-01: APP_VERSION — SemVer и совпадает с package.json', () => {
 const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
 assert.match(APP_VERSION, /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/);
 assert.equal(APP_VERSION, pkg.version);
});

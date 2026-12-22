import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const market = JSON.parse(fs.readFileSync(new URL('../prototypes/market/data/market.json', import.meta.url), 'utf8'));
const steam = JSON.parse(fs.readFileSync(new URL('../prototypes/market/data/steam-prices.json', import.meta.url), 'utf8'));
const numericSteamIds = market.games.filter(game => game.platform === 'steam' && /^\d+$/.test(game.id)).map(game => game.id);

test('payback data: проверенный Steam ID имеет цену или код причины', () => {
  const validReasons = new Set(['no_price', 'unavailable']);
  for (const id of numericSteamIds) {
    const priced = Object.hasOwn(steam.games, id);
    const reason = steam.unpriced?.[id];
    assert.ok(priced !== validReasons.has(reason), `Steam ID ${id}: expected exactly price or reason`);
  }
  assert.equal(steam.checked, numericSteamIds.length);
  assert.equal(steam.priced, Object.keys(steam.games).length);
  assert.equal(steam.priced + Object.keys(steam.unpriced || {}).length, steam.checked);
});

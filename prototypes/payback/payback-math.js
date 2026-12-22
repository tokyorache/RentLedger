// Pure purchase-payback calculations. No DOM and no personal session data.
export const FALLBACK_STANDARD_RATE = 7;
export const FALLBACK_OWNER_SHARE = 0.5;

function positive(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function localDateISO(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

/**
 * Resolve the public rental tariff for one catalog game.
 * Expired premium rows fall back to the standard hourly rate but remain flagged.
 */
export function resolveTariff(game, tariffs, now = new Date()) {
  const standard = positive(tariffs?.standardHourly, FALLBACK_STANDARD_RATE);
  const ownerShare = positive(tariffs?.ownerShare, FALLBACK_OWNER_SHARE);
  const raw = tariffs?.games?.[game.id] || null;
  const until = raw?.validUntil || null;
  const expired = Boolean(until && until < localDateISO(now));
  const risk = Boolean(raw?.risk);
  if (raw && !expired && raw.billingUnit === 'day') {
    return { rate: positive(raw.rate, 0), billingUnit: 'day', coefficient: null, validUntil: until, risk, isPremium: true, expired, standard, ownerShare };
  }
  if (raw && !expired) {
    const rate = positive(raw.rate, standard);
    return { rate, billingUnit: 'hour', coefficient: rate / standard, validUntil: until, risk, isPremium: Math.abs(rate - standard) > 1e-9, expired, standard, ownerShare };
  }
  return { rate: standard, billingUnit: 'hour', coefficient: 1, validUntil: until, risk, isPremium: false, expired, standard, ownerShare };
}

/** Number of billing units (hours or days) of rental needed to return the purchase price. */
export function paybackUnits(price, tariff) {
  const value = Number(price);
  if (!Number.isFinite(value) || value <= 0 || !tariff || !(tariff.rate > 0) || !(tariff.ownerShare > 0)) return null;
  return value / (tariff.rate * tariff.ownerShare);
}


/** Steam rows are stored in their region currency. KZ rows also carry *Rub fields. */
export function steamRubValue(steam, field) {
  if (!steam) return null;
  const value = steam[field + 'Rub'] ?? steam[field];
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Build all calculator rows. Steam data is informational and does not affect payback. */
export function buildPurchaseView(games, price, tariffs, steamPrices, now = new Date()) {
  const rows = games.map(game => {
    const tariff = resolveTariff(game, tariffs, now);
    const steam = steamPrices?.games?.[game.id] || null;
    return { game, tariff, units: paybackUnits(price, tariff), steam };
  });
  rows.sort((a, b) => {
    if (a.units === null) return b.units === null ? 0 : 1;
    if (b.units === null) return -1;
    const unitOrder = (a.tariff.billingUnit === 'hour' ? 0 : 1) - (b.tariff.billingUnit === 'hour' ? 0 : 1);
    return unitOrder || a.units - b.units;
  });
  const hourly = rows.filter(row => row.units !== null && row.tariff.billingUnit === 'hour');
  const best = hourly.length ? hourly[0] : null;
  let steamInitial = 0, steamFinal = 0, steamKnown = 0, steamKz = 0;
  for (const row of rows) {
    if (row.steam) {
      steamKnown++;
      if (row.steam.region === 'kz') steamKz++;
      steamInitial += steamRubValue(row.steam, 'initial') || 0;
      steamFinal += steamRubValue(row.steam, 'final') || 0;
    }
  }
  return { rows, best, steamInitial, steamFinal, steamKnown, steamKz };
}

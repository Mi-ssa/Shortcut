import { z } from 'zod';
import { redis } from './redis.js';

export const daysSchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(7),
});

function utcDates(days) {
  const today = new Date();
  const dates = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - offset);
    dates.push(date.toISOString().slice(0, 10));
  }

  return dates;
}

function valueAt(results, index) {
  const result = results[index];
  if (!result) throw new Error('Respuesta incompleta al consultar Redis.');
  if (result[0]) throw result[0];
  return result[1];
}

function numericValue(value) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

function hashValue(value) {
  return Object.fromEntries(
    Object.entries(value ?? {}).map(([key, count]) => [key, numericValue(count)]),
  );
}

async function readCounters({ totalKey, dailyKey, countryKey, deviceKey }, days) {
  const dates = utcDates(days);
  const pipeline = redis.pipeline();

  pipeline.get(totalKey);
  for (const date of dates) pipeline.get(dailyKey(date));
  pipeline.hgetall(countryKey);
  pipeline.hgetall(deviceKey);

  const results = await pipeline.exec();
  if (!results) throw new Error('Redis no devolvió resultados para las estadísticas.');

  const byDay = dates.map((date, index) => ({
    date,
    clicks: numericValue(valueAt(results, index + 1)),
  }));
  const countryIndex = dates.length + 1;

  return {
    total: numericValue(valueAt(results, 0)),
    byDay,
    byCountry: hashValue(valueAt(results, countryIndex)),
    byDevice: hashValue(valueAt(results, countryIndex + 1)),
  };
}

export function readLinkStats(code, days) {
  return readCounters({
    totalKey: `clicks:${code}`,
    dailyKey: (date) => `clicks:${code}:${date}`,
    countryKey: `clicks:${code}:country`,
    deviceKey: `clicks:${code}:device`,
  }, days);
}

export function readCampaignStats(userId, campaign, days) {
  const prefix = `campaign:${userId}:${campaign}`;
  return readCounters({
    totalKey: `${prefix}:total`,
    dailyKey: (date) => `${prefix}:daily:${date}`,
    countryKey: `${prefix}:country`,
    deviceKey: `${prefix}:device`,
  }, days);
}

export async function readLinkTotals(codes) {
  if (codes.length === 0) return [];

  const pipeline = redis.pipeline();
  for (const code of codes) pipeline.get(`clicks:${code}`);

  const results = await pipeline.exec();
  if (!results) throw new Error('Redis no devolvió los totales de los enlaces.');

  return codes.map((code, index) => ({
    code,
    clicks: numericValue(valueAt(results, index)),
  }));
}

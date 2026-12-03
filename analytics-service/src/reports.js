import { pool } from './db.js';
import { redis } from './redis.js';
import { readCampaignStats, readLinkTotals } from './stats.js';

function valueAt(results, index) {
  const result = results[index];
  if (!result) throw new Error('Respuesta incompleta al consultar Redis.');
  if (result[0]) throw result[0];
  return result[1];
}

export async function listCampaigns(userId) {
  const { rows } = await pool.query(
    `SELECT campaign, COUNT(*)::int AS links
     FROM links
     WHERE user_id = $1 AND campaign IS NOT NULL
     GROUP BY campaign
     ORDER BY campaign`,
    [userId],
  );

  if (rows.length === 0) return { campaigns: [] };

  const pipeline = redis.pipeline();
  for (const row of rows) {
    pipeline.get(`campaign:${userId}:${row.campaign}:total`);
  }

  const results = await pipeline.exec();
  if (!results) throw new Error('Redis no devolvió los totales de campañas.');

  return {
    campaigns: rows.map((row, index) => ({
      campaign: row.campaign,
      total: Number(valueAt(results, index) ?? 0),
      links: row.links,
    })),
  };
}

export async function getCampaignReport(userId, campaign, days) {
  const { rows } = await pool.query(
    `SELECT code
     FROM links
     WHERE user_id = $1 AND campaign = $2`,
    [userId, campaign],
  );

  if (rows.length === 0) return null;

  const [stats, linkTotals] = await Promise.all([
    readCampaignStats(userId, campaign, days),
    readLinkTotals(rows.map((row) => row.code)),
  ]);
  const topLinks = linkTotals
    .sort((left, right) => right.clicks - left.clicks || left.code.localeCompare(right.code))
    .slice(0, 10);

  return { campaign, ...stats, topLinks };
}

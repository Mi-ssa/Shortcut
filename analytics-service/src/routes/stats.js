import { z } from 'zod';
import { pool } from '../db.js';
import { getCampaignReport, listCampaigns } from '../reports.js';
import { readLinkStats, daysSchema } from '../stats.js';

const codeSchema = z.string().regex(/^[0-9a-zA-Z]{6,16}$/);
const campaignSchema = z.string().trim().min(1).max(200);

function notFound(reply) {
  return reply.code(404).send({
    error: 'not_found',
    message: 'Recurso no encontrado.',
  });
}

export default async function statsRoutes(app) {
  app.get('/stats/:code', { preHandler: app.authenticate }, async (request, reply) => {
    const parsedCode = codeSchema.safeParse(request.params.code);
    if (!parsedCode.success) return notFound(reply);
    const code = parsedCode.data;
    const { days } = daysSchema.parse(request.query);
    const { rowCount } = await pool.query(
      'SELECT 1 FROM links WHERE code = $1 AND user_id = $2',
      [code, request.user.sub],
    );

    if (rowCount === 0) return notFound(reply);

    return {
      code,
      ...await readLinkStats(code, days),
    };
  });

  app.get('/reports/campaigns', { preHandler: app.authenticate }, async (request) => {
    return listCampaigns(request.user.sub);
  });

  app.get('/reports/campaigns/:campaign', { preHandler: app.authenticate }, async (request, reply) => {
    const campaign = campaignSchema.parse(request.params.campaign);
    const { days } = daysSchema.parse(request.query);
    const report = await getCampaignReport(request.user.sub, campaign, days);

    if (!report) return notFound(reply);
    return report;
  });
}

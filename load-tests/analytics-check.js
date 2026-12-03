import { check, sleep } from 'k6';
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import {
  BASE_URL,
  createLink,
  registerAndLogin,
  requireCreatedLink,
} from './lib/helpers.js';

http.setResponseCallback(http.expectedStatuses(200, 201, 302));

const clickCount = Number(__ENV.CLICKS || 500);
const timeoutSeconds = Number(__ENV.ANALYTICS_TIMEOUT_SECONDS || 60);
if (!Number.isSafeInteger(clickCount) || clickCount < 1) {
  throw new Error('CLICKS debe ser un entero positivo.');
}
if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
  throw new Error('ANALYTICS_TIMEOUT_SECONDS debe ser un número positivo.');
}

const successfulClicks = new Counter('successful_analytics_redirects');

export const options = {
  scenarios: {
    clicks: {
      executor: 'per-vu-iterations',
      vus: 1,
      iterations: clickCount,
      maxDuration: '10m',
    },
  },
  thresholds: {
    successful_analytics_redirects: [`count==${clickCount}`],
    checks: ['rate==1'],
  },
};

export function setup() {
  const user = registerAndLogin('analytics');
  const response = createLink(
    user.token,
    'https://example.com/k6-analytics',
    'k6-analytics',
  );
  const code = requireCreatedLink(response);

  return { code, token: user.token };
}

export default function (data) {
  const response = http.get(`${BASE_URL}/${data.code}`, {
    redirects: 0,
    tags: { type: 'analytics_redirect' },
  });
  const passed = check(response, {
    'redirección responde 302': (result) => result.status === 302,
    'Location coincide con la URL larga': (result) =>
      result.headers.Location === 'https://example.com/k6-analytics',
  });

  if (passed) successfulClicks.add(1);
}

export function teardown(data) {
  const deadline = Date.now() + timeoutSeconds * 1000;
  let total = 0;

  while (true) {
    const response = http.get(`${BASE_URL}/stats/${data.code}`, {
      headers: { Authorization: `Bearer ${data.token}` },
    });
    if (response.status !== 200) {
      throw new Error(`GET /stats/${data.code} respondió HTTP ${response.status}.`);
    }

    const stats = response.json();
    total = Number(stats.total);
    if (!Number.isSafeInteger(total) || total < 0) {
      throw new Error(`El total de estadísticas no es válido: ${stats.total}`);
    }
    if (total === clickCount) {
      check(stats, {
        [`el total de clics es exactamente ${clickCount}`]: (result) =>
          Number(result.total) === clickCount,
      });
      return;
    }
    if (total > clickCount) {
      throw new Error(`Se detectaron duplicados: total ${total}, esperado ${clickCount}.`);
    }
    if (Date.now() >= deadline) break;

    sleep(1);
  }

  throw new Error(
    `Tiempo agotado esperando analítica: total ${total}, esperado ${clickCount}.`,
  );
}

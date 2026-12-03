import { Counter } from 'k6/metrics';
import { check } from 'k6';
import http from 'k6/http';
import exec from 'k6/execution';
import {
  BASE_URL,
  createLink,
  registerAndLogin,
  requireCreatedLink,
} from './lib/helpers.js';

const requestedRates = [100, 500, 1000, 2000];
const maxRate = Number(__ENV.MAX_RATE || 2000);
if (!Number.isSafeInteger(maxRate) || maxRate < 1 || maxRate > 2000) {
  throw new Error('MAX_RATE debe ser un entero entre 1 y 2000.');
}

const ratesBelowMaximum = requestedRates.filter((rate) => rate < maxRate);
const stages = [...ratesBelowMaximum, maxRate].flatMap((target) => [
  { target, duration: '1s' },
  { target, duration: '25s' },
]);
const preAllocatedVUs = Number(
  __ENV.PRE_ALLOCATED_VUS || Math.min(maxRate, 400),
);
const maxVUs = Number(
  __ENV.MAX_VUS || Math.max(preAllocatedVUs, Math.min(2500, Math.ceil(maxRate * 1.25))),
);

const successfulRedirects = new Counter('successful_redirects');

export const options = {
  scenarios: {
    redirects: {
      executor: 'ramping-arrival-rate',
      startRate: 0,
      timeUnit: '1s',
      preAllocatedVUs,
      maxVUs,
      stages,
      gracefulStop: '30s',
    },
  },
  thresholds: {
    'http_req_failed{type:redirect}': ['rate<0.01'],
    'http_req_duration{type:redirect}': ['p(95)<100', 'p(99)<250'],
    'successful_redirects': ['count>0'],
    dropped_iterations: ['count==0'],
  },
};

export function setup() {
  const user = registerAndLogin('redirect');
  const links = [];

  for (let index = 0; index < 5; index += 1) {
    const targetUrl = `https://example.com/k6-redirect/${index}`;
    const response = createLink(user.token, targetUrl, 'k6-redirect');
    links.push({
      code: requireCreatedLink(response),
      targetUrl,
    });
  }

  return { links };
}

export default function (data) {
  const index = exec.scenario.iterationInTest % data.links.length;
  const link = data.links[index];
  const response = http.get(`${BASE_URL}/${link.code}`, {
    redirects: 0,
    tags: { type: 'redirect' },
  });

  const passed = check(
    response,
    {
      'redirección responde 302': (result) => result.status === 302,
      'Location coincide con la URL larga': (result) =>
        result.headers.Location === link.targetUrl,
    },
    { type: 'redirect' },
  );

  if (passed) successfulRedirects.add(1);
}

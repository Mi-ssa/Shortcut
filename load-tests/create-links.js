import { check } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import {
  BASE_URL,
  createLink,
  registerAndLogin,
} from './lib/helpers.js';

http.setResponseCallback(http.expectedStatuses(200, 201, 429));

const createdLinks = new Counter('links_created_201');
const limitedLinks = new Counter('links_rate_limited_429');

export const options = {
  scenarios: {
    createLinks: {
      executor: 'per-vu-iterations',
      vus: 1,
      iterations: 10,
      maxDuration: '2m',
    },
  },
  thresholds: {
    links_created_201: ['count==5'],
    links_rate_limited_429: ['count==5'],
    checks: ['rate==1'],
  },
};

export function setup() {
  const user = registerAndLogin('create-links');
  return { token: user.token };
}

export default function (data) {
  const response = createLink(
    data.token,
    `https://example.com/k6-create/${exec.scenario.iterationInTest}`,
    'k6-create',
  );

  if (response.status === 201) createdLinks.add(1);
  if (response.status === 429) limitedLinks.add(1);

  check(response, {
    'las primeras cinco creaciones responden 201': (result) =>
      exec.scenario.iterationInTest < 5 ? result.status === 201 : true,
    'las siguientes cinco responden 429 con Retry-After': (result) =>
      exec.scenario.iterationInTest < 5
        || (result.status === 429 && Boolean(result.headers['Retry-After'])),
  });
}

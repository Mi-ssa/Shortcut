import { check, sleep } from 'k6';
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import {
  BASE_URL,
  PASSWORD,
  requireStatus,
  uniqueEmail,
} from './lib/helpers.js';

http.setResponseCallback(http.expectedStatuses(200, 201, 401, 429));

const rate = Number(__ENV.AUTH_RATE || 100);
const duration = __ENV.AUTH_DURATION || '5s';
const invalidResponses401 = new Counter('invalid_login_401');
const rateLimitedResponses = new Counter('nginx_rate_limited_429');

if (!Number.isSafeInteger(rate) || rate < 1) {
  throw new Error('AUTH_RATE debe ser un entero positivo.');
}

export const options = {
  scenarios: {
    invalidLogins: {
      executor: 'constant-arrival-rate',
      rate,
      timeUnit: '1s',
      duration,
      preAllocatedVUs: Number(__ENV.AUTH_PRE_ALLOCATED_VUS || 50),
      maxVUs: Number(__ENV.AUTH_MAX_VUS || 200),
    },
  },
  thresholds: {
    invalid_login_401: ['count>0'],
    nginx_rate_limited_429: ['count>0'],
    checks: ['rate==1'],
  },
};

export function setup() {
  const email = uniqueEmail('auth-ratelimit');
  const runPrefix = email.slice(0, email.lastIndexOf('@'));
  const password = PASSWORD;
  const response = http.post(
    `${BASE_URL}/auth/register`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  requireStatus(response, 201, 'Registro para comprobar el login');
  return { email, password, runPrefix };
}

export default function (data) {
  const response = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({
      email: `${data.runPrefix}-invalid-${__VU}-${__ITER}@example.com`,
      password: 'DefinitelyWrong123!',
    }),
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { type: 'invalid_login' },
    },
  );

  if (response.status === 401) invalidResponses401.add(1);
  if (response.status === 429) rateLimitedResponses.add(1);

  check(response, {
    'login inválido responde 401 o Nginx responde 429': (result) =>
      result.status === 401 || result.status === 429,
  });
}

export function teardown(data) {
  sleep(Number(__ENV.AUTH_RECOVERY_SECONDS || 3));

  const health = http.get(`${BASE_URL}/health`);
  if (health.status !== 200) {
    throw new Error(`El healthcheck del gateway respondió HTTP ${health.status}.`);
  }
  check(health, { 'gateway sigue disponible': (response) => response.status === 200 });

  const login = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: data.email, password: data.password }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (login.status !== 200) {
    throw new Error(`El login válido posterior a la ráfaga respondió HTTP ${login.status}.`);
  }
  check(login, { 'auth-service sigue procesando logins': (response) => response.status === 200 });
}

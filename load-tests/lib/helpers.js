import http from 'k6/http';

export const PASSWORD = 'LoadTest123!';
export const BASE_URL = (__ENV.BASE_URL || 'http://gateway:80').replace(/\/+$/, '');

export function uniqueEmail(prefix) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `k6-${prefix}-${suffix}@example.com`;
}

export function requireStatus(response, expectedStatus, operation) {
  if (response.status !== expectedStatus) {
    throw new Error(
      `${operation}: se esperaba HTTP ${expectedStatus}, se recibió ${response.status}: ${response.body}`,
    );
  }
}

export function registerAndLogin(prefix) {
  const email = uniqueEmail(prefix);
  const credentials = { email, password: PASSWORD };
  const params = { headers: { 'Content-Type': 'application/json' } };

  const registration = http.post(
    `${BASE_URL}/auth/register`,
    JSON.stringify(credentials),
    params,
  );
  requireStatus(registration, 201, 'Registro de usuario de prueba');

  const login = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify(credentials),
    params,
  );
  requireStatus(login, 200, 'Login de usuario de prueba');

  const token = login.json('token');
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('El login no devolvió un token JWT válido.');
  }

  return { email, password: PASSWORD, token };
}

export function createLink(token, url, campaign) {
  const body = { url };
  if (campaign) body.campaign = campaign;

  return http.post(
    `${BASE_URL}/links`,
    JSON.stringify(body),
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    },
  );
}

export function requireCreatedLink(response) {
  requireStatus(response, 201, 'Creación de enlace de prueba');
  const code = response.json('code');
  if (typeof code !== 'string' || code.length === 0) {
    throw new Error('La creación de enlace no devolvió un código corto.');
  }
  return code;
}

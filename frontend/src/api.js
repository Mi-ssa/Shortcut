const TOKEN_KEY = 'url-shortener-token';
const NOTICE_KEY = 'url-shortener-notice';

export const gatewayUrl = __GATEWAY_URL__.replace(/\/+$/, '');

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

export function takeNotice() {
  const notice = sessionStorage.getItem(NOTICE_KEY);
  sessionStorage.removeItem(NOTICE_KEY);
  return notice;
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request(path, { method = 'GET', body, authenticated = true } = {}) {
  const headers = new Headers();
  if (body !== undefined) headers.set('Content-Type', 'application/json');

  const token = authenticated ? getToken() : null;
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 204) return null;

  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(`El servidor devolvió una respuesta inválida (HTTP ${response.status}).`, response.status);
  }

  if (!response.ok) {
    const message = typeof payload.message === 'string'
      ? payload.message
      : `No se pudo completar la solicitud (HTTP ${response.status}).`;

    if (response.status === 401 && authenticated && token) {
      clearToken();
      sessionStorage.setItem(NOTICE_KEY, message);
      window.location.hash = '#/login';
    }

    const retryAfter = response.headers.get('Retry-After');
    let retrySeconds = null;
    if (response.status === 429 && retryAfter) {
      if (/^\d+$/.test(retryAfter)) {
        retrySeconds = Number(retryAfter);
      } else {
        const retryAt = Date.parse(retryAfter);
        if (Number.isFinite(retryAt)) retrySeconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      }
    }
    const fullMessage = response.status === 429 && retrySeconds !== null
      ? `${message} Reintenta en ${retrySeconds} s.`
      : message;
    throw new ApiError(fullMessage, response.status);
  }

  return payload;
}

export const api = {
  register: (data) => request('/auth/register', {
    method: 'POST',
    body: data,
    authenticated: false,
  }),
  login: (data) => request('/auth/login', {
    method: 'POST',
    body: data,
    authenticated: false,
  }),
  me: () => request('/auth/me'),
  listLinks: ({ limit, offset }) => request(`/links?limit=${limit}&offset=${offset}`),
  createLink: (data) => request('/links', { method: 'POST', body: data }),
  updateLink: (code, active) => request(`/links/${encodeURIComponent(code)}`, {
    method: 'PATCH',
    body: { active },
  }),
  deleteLink: (code) => request(`/links/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  linkStats: (code, days) => request(`/stats/${encodeURIComponent(code)}?days=${days}`),
  campaigns: () => request('/reports/campaigns'),
  campaignReport: (campaign, days) => request(
    `/reports/campaigns/${encodeURIComponent(campaign)}?days=${days}`,
  ),
};

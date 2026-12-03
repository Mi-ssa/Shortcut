import geoip from 'geoip-lite';
import { UAParser } from 'ua-parser-js';
import { config } from './config.js';
import { redis } from './redis.js';

function countryFromIp(ip) {
  if (!ip) return 'XX';

  const result = geoip.lookup(ip);
  const country = result?.country;
  return typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : 'XX';
}

function deviceFromUserAgent(userAgent) {
  if (!userAgent) return 'unknown';

  const parser = new UAParser(userAgent);
  const type = parser.getDevice().type;
  if (type === 'mobile' || type === 'tablet') return type;
  if (type === undefined && parser.getBrowser().name && parser.getOS().name) {
    return 'desktop';
  }
  return 'unknown';
}

export function publishClickEvent({ code, ip, userAgent }) {
  const event = {
    code,
    ts: String(Date.now()),
    country: countryFromIp(ip),
    device: deviceFromUserAgent(userAgent),
  };

  return redis.xadd(
    config.clickStreamKey,
    'MAXLEN',
    '~',
    config.clickStreamMaxLen,
    '*',
    'code',
    event.code,
    'ts',
    event.ts,
    'country',
    event.country,
    'device',
    event.device,
  );
}

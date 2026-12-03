import { HttpError } from './errors.js';

const incrementAndSetExpiry = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
  end
  return { count, redis.call('TTL', KEYS[1]) }
`;

export async function enforceRateLimit(redis, userId, plan, config) {
  const limit = plan === 'premium' ? config.rateLimitPremium : config.rateLimitFree;
  const key = `ratelimit:${userId}`;
  const [count, ttl] = await redis.eval(
    incrementAndSetExpiry,
    1,
    key,
    config.rateLimitWindowSeconds,
  );

  if (Number(count) > limit) {
    throw new HttpError(
      429,
      'rate_limit_exceeded',
      'Se alcanzó el límite de creación de enlaces.',
      { 'Retry-After': String(Math.max(Number(ttl), 1)) },
    );
  }
}

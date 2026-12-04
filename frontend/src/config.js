const maxIntegerSeconds = 2_147_483_647;

function positiveInteger(name, fallback) {
  const raw = import.meta.env[name];
  if (raw === undefined || raw === '') return fallback;

  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0 || value > maxIntegerSeconds) {
    throw new Error(`${name} debe ser un entero positivo.`);
  }
  return value;
}

export const frontendConfig = {
  defaultTtlSeconds: positiveInteger('VITE_DEFAULT_TTL_SECONDS', 2_592_000),
  rateLimitFree: positiveInteger('VITE_RATE_LIMIT_FREE', 5),
  rateLimitPremium: positiveInteger('VITE_RATE_LIMIT_PREMIUM', 20),
  rateLimitWindowSeconds: positiveInteger('VITE_RATE_LIMIT_WINDOW_SECONDS', 60),
  maxTtlSeconds: maxIntegerSeconds,
};

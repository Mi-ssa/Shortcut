const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const minimumLength = 6;

export function encodeBase62(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('El contador de códigos está fuera del rango seguro.');
  }

  if (value === 0) return '0'.padStart(minimumLength, '0');

  let remaining = value;
  let code = '';

  while (remaining > 0) {
    code = alphabet[remaining % 62] + code;
    remaining = Math.floor(remaining / 62);
  }

  return code.padStart(minimumLength, '0');
}

export async function generateShortCode(redis) {
  const counter = await redis.incr('counter:links');
  return encodeBase62(counter);
}

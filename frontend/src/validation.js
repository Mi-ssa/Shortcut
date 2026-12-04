import { z } from 'zod';
import { frontendConfig } from './config.js';

const emailSchema = z.string().trim().email();
const httpUrlSchema = z.string().trim().min(1).max(2048).url().refine((value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
});
const campaignSchema = z.string().trim().min(1).max(200).optional();
const ttlSchema = z.number().int().positive().max(frontendConfig.maxTtlSeconds);
const daysSchema = z.coerce.number().int().min(1).max(90);
const unitSeconds = {
  minutes: 60,
  hours: 60 * 60,
  days: 24 * 60 * 60,
  weeks: 7 * 24 * 60 * 60,
  months: 30 * 24 * 60 * 60,
};

export function normalizeEmail(value) {
  return value.trim().toLowerCase();
}

export function validateEmail(value) {
  const email = normalizeEmail(value);
  if (!email) return 'Escribe el correo.';
  if (!emailSchema.safeParse(email).success) return 'Correo no válido. Usa nombre@dominio.com.';
  return '';
}

export function validatePassword(value) {
  if (!value) return 'Escribe la contraseña.';
  if (value.length < 8) return 'Mínimo 8 caracteres.';
  return '';
}

export function normalizeUrl(value) {
  return value.trim();
}

export function validateUrl(value) {
  const url = normalizeUrl(value);
  if (!url) return 'Escribe una URL.';
  if (url.length > 2048) return 'URL demasiado larga. Máximo 2048 caracteres.';

  try {
    if (!['http:', 'https:'].includes(new URL(url).protocol)) {
      return 'Usa http:// o https://.';
    }
  } catch {
    return 'URL no válida. Corrige el formato.';
  }
  if (!httpUrlSchema.safeParse(url).success) return 'URL no válida. Corrige el formato.';

  return '';
}

export function normalizeCampaign(value) {
  return value.trim();
}

export function validateCampaign(value) {
  const campaign = normalizeCampaign(value);
  if (campaign.length === 0) return '';
  if (!campaignSchema.safeParse(campaign).success) {
    return 'Campaña demasiado larga. Máximo 200 caracteres.';
  }
  return '';
}

export function ttlSeconds(value, unit) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  const multiplier = unitSeconds[unit];
  if (!multiplier) return null;
  return amount * multiplier;
}

export function validateTtl(value, unit, plan) {
  if (value === '') return '';
  const seconds = ttlSeconds(value, unit);
  if (seconds === null) return 'Escribe un entero positivo.';
  if (!Number.isSafeInteger(seconds) || !ttlSchema.safeParse(seconds).success) {
    return 'TTL supera el máximo admitido.';
  }
  if (plan === 'free' && seconds > frontendConfig.defaultTtlSeconds) {
    return `Máximo Free: ${formatDuration(frontendConfig.defaultTtlSeconds)}.`;
  }
  return '';
}

export function validateDays(value) {
  if (!daysSchema.safeParse(value).success) {
    return 'Elige entre 1 y 90 días.';
  }
  return '';
}

export function formatDuration(seconds) {
  const units = [
    ['día', 24 * 60 * 60],
    ['hora', 60 * 60],
    ['minuto', 60],
  ];
  const unit = units.find(([, size]) => seconds % size === 0) || ['segundo', 1];
  const count = seconds / unit[1];
  return `${count.toLocaleString('es')} ${unit[0]}${count === 1 ? '' : 's'}`;
}

export function durationFromNow(seconds) {
  const expiresAt = new Date(Date.now() + seconds * 1000);
  return {
    date: expiresAt.toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }),
  };
}

export function unitMultiplier(unit) {
  return unitSeconds[unit];
}

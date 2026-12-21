import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppData } from '../src/types.ts';
import { INITIAL_APP_DATA } from '../src/lib/seedData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'store.json');

interface PersistedEnvelope {
  data: AppData;
  adminAuth: { salt: string; hash: string } | null;
}

// Ephemeral in-memory signing secret (used only for active server sessions; never written to disk)
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

let memoryEnvelope: PersistedEnvelope | null = null;

function ensureStorePathSafe(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Caminho de armazenamento inválido.');
  }
  return resolved;
}

export function loadEnvelope(): PersistedEnvelope {
  if (memoryEnvelope) return memoryEnvelope;

  try {
    const safePath = ensureStorePathSafe(STORE_FILE);
    if (fs.existsSync(safePath)) {
      const raw = fs.readFileSync(safePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedEnvelope>;
      if (parsed && parsed.data && Array.isArray(parsed.data.products)) {
        memoryEnvelope = {
          data: parsed.data,
          adminAuth: parsed.adminAuth ?? null,
        };
        return memoryEnvelope;
      }
    }
  } catch (err) {
    console.warn('[store] Falha ao ler data/store.json, recarregando dados iniciais:', err);
  }

  memoryEnvelope = {
    data: structuredClone(INITIAL_APP_DATA),
    adminAuth: null,
  };
  saveEnvelope(memoryEnvelope);
  return memoryEnvelope;
}

export function saveEnvelope(envelope: PersistedEnvelope): void {
  memoryEnvelope = envelope;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const safePath = ensureStorePathSafe(STORE_FILE);
    const tmpPath = ensureStorePathSafe(path.resolve(DATA_DIR, `store.${process.pid}.tmp`));
    fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), 'utf-8');
    fs.renameSync(tmpPath, safePath);
  } catch (err) {
    console.error('[store] Erro ao gravar data/store.json:', err);
  }
}

export function getData(): AppData {
  return loadEnvelope().data;
}

export function updateData(updater: (current: AppData) => AppData): AppData {
  const env = loadEnvelope();
  const next = updater(env.data);
  saveEnvelope({ ...env, data: next });
  return next;
}

export function nextOrderCode(data: AppData): string {
  const maxNum = data.orders.reduce((acc, ord) => {
    const match = ord.code.match(/(\d+)/);
    const num = match ? parseInt(match[1], 10) : 0;
    return Math.max(acc, num);
  }, 1045);
  return `IM-${maxNum + 1}`;
}

export function getAdminMode(): 'env' | 'claimed' | 'unclaimed' {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) return 'env';
  return loadEnvelope().adminAuth ? 'claimed' : 'unclaimed';
}

export function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAdminPasscode(passcode: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    return timingSafeEqualStr(passcode, envPass);
  }
  const auth = loadEnvelope().adminAuth;
  if (!auth) return false;
  const { hash } = hashPassword(passcode, auth.salt);
  return timingSafeEqualStr(hash, auth.hash);
}

export function claimAdminPasscode(passcode: string): boolean {
  const mode = getAdminMode();
  if (mode !== 'unclaimed') return false;
  const env = loadEnvelope();
  const hashed = hashPassword(passcode);
  saveEnvelope({ ...env, adminAuth: hashed });
  return true;
}

export function issueAdminToken(): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!timingSafeEqualStr(sig, expected)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function sanitizeImageUrl(url: string | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    // Cap data URLs at ~1.2 MB so JSON stays snappy
    return trimmed.length <= 1_600_000 ? trimmed : '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function normalizePhoneBR(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

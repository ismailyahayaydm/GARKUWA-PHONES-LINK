import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';

dotenv.config();

interface StoredPhone {
  id: string;
  name: string;
  brand: string;
  category: string;
  condition: string;
  storage: string;
  ram: string;
  battery: string;
  colors: string[];
  description: string;
  imageUrl: string;
  mediaId: string;
  priceLabel: string;
  discountTag: string;
  inStock: boolean;
  featured: boolean;
  model3dPreset: string;
  accentHex: string;
  updatedAt?: string;
}

interface StoredPromotion {
  id: string;
  title: string;
  message: string;
  discountText: string;
  brand: string;
  code: string;
  active: boolean;
  expiresAt?: string;
}

interface StoredSettings {
  storeName: string;
  whatsappNumber: string;
  address: string;
  email: string;
  announcement: string;
  showPrices: boolean;
}

interface StoredInquiry {
  id: string;
  customerName: string;
  customerAddress: string;
  phoneWanted: string;
  question: string;
  attachmentUrl?: string;
  status: 'New' | 'Replied' | 'Completed';
  createdAt: string;
}

interface StoreState {
  phones: StoredPhone[];
  promotions: StoredPromotion[];
  settings: StoredSettings;
  inquiries: StoredInquiry[];
  media: Record<string, string>;
  adminPin: string;
}

const AUTHORIZED_EMAILS = new Set([
  'limamingyarakayanka@gmail.com',
  'ismailyahaya4real@gmail.com',
]);

const DATA_FILE = '/tmp/garkuwa-store-data.json';
const SEED_FILE = path.resolve(process.cwd(), 'src/data/seedCatalog.json');
const TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function loadInitialState(): StoreState {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as StoreState;
      if (parsed && Array.isArray(parsed.phones) && parsed.settings) {
        return parsed;
      }
    }
  } catch {
    // fallback to seed
  }

  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')) as {
    phones: StoredPhone[];
    promotions: StoredPromotion[];
    settings: StoredSettings;
  };

  return {
    phones: seed.phones,
    promotions: seed.promotions,
    settings: seed.settings,
    inquiries: [],
    media: {},
    adminPin: process.env.ADMIN_PIN || '0194',
  };
}

let storeState: StoreState = loadInitialState();

function persistState(): void {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(storeState), 'utf8');
  } catch {
    // ignore ephemeral disk errors
  }
}

function signToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ email, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): { email: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      email?: string;
      exp?: number;
    };
    if (!parsed.email || !parsed.exp || Date.now() > parsed.exp) return null;
    if (!AUTHORIZED_EMAILS.has(parsed.email.toLowerCase())) return null;
    return { email: parsed.email.toLowerCase() };
  } catch {
    return null;
  }
}

function safeCompareString(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

interface AuthedRequest extends Request {
  adminEmail?: string;
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const verified = token ? verifyToken(token) : null;
  if (!verified) {
    res.status(401).json({ error: 'Unauthorized admin session.' });
    return;
  }
  req.adminEmail = verified.email;
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Public Storefront Read
  app.get('/api/store', (_req: Request, res: Response) => {
    res.json({
      phones: storeState.phones,
      promotions: storeState.promotions,
      settings: storeState.settings,
    });
  });

  // Serve uploaded photos cleanly as raster image binaries
  app.get('/api/media/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const dataUrl = storeState.media[id];
    if (!dataUrl) {
      res.status(404).end();
      return;
    }
    const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(404).end();
      return;
    }
    const contentType = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buffer);
  });

  // Public Customer Inquiry Log
  app.post('/api/inquiries', (req: Request, res: Response) => {
    const body = req.body as Partial<StoredInquiry> & { attachmentDataUrl?: string };
    const customerName = String(body.customerName || '').trim().slice(0, 100);
    const customerAddress = String(body.customerAddress || '').trim().slice(0, 250);
    const phoneWanted = String(body.phoneWanted || '').trim().slice(0, 200);
    const question = String(body.question || '').trim().slice(0, 500);
    if (!customerName || !customerAddress || !phoneWanted || !question) {
      res.status(400).json({ error: 'Missing inquiry fields.' });
      return;
    }

    let attachmentUrl: string | undefined;
    if (
      typeof body.attachmentDataUrl === 'string' &&
      body.attachmentDataUrl.length <= 420000 &&
      /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.attachmentDataUrl)
    ) {
      const mediaId = `inq_m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      storeState.media[mediaId] = body.attachmentDataUrl;
      attachmentUrl = `/api/media/${mediaId}`;
    }

    const inquiry: StoredInquiry = {
      id: `inq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      customerName,
      customerAddress,
      phoneWanted,
      question,
      ...(attachmentUrl ? { attachmentUrl } : {}),
      status: 'New',
      createdAt: new Date().toISOString(),
    };
    storeState.inquiries.unshift(inquiry);
    if (storeState.inquiries.length > 100) {
      storeState.inquiries = storeState.inquiries.slice(0, 100);
    }
    persistState();
    res.status(201).json({ ok: true, inquiry });
  });

  // Simple Owner Admin Login (Email + PIN)
  app.post('/api/admin/login', (req: Request, res: Response) => {
    const body = req.body as { email?: string; pin?: string };
    const email = String(body.email || '').trim().toLowerCase();
    const pin = String(body.pin || '').trim();

    if (!AUTHORIZED_EMAILS.has(email)) {
      res.status(403).json({
        error: 'Use authorized owner email (limamingyarakayanka@gmail.com or ismailyahaya4real@gmail.com).',
      });
      return;
    }
    if (!safeCompareString(pin, storeState.adminPin)) {
      res.status(401).json({ error: 'Incorrect Owner PIN.' });
      return;
    }
    const token = signToken(email);
    res.json({ token, email });
  });

  app.get('/api/admin/verify', requireAdmin, (req: AuthedRequest, res: Response) => {
    res.json({ ok: true, email: req.adminEmail });
  });

  // Admin Phone CRUD
  app.post('/api/admin/phones', requireAdmin, (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<StoredPhone> & { uploadedDataUrl?: string };
    const name = String(body.name || '').trim().slice(0, 120);
    if (!name) {
      res.status(400).json({ error: 'Phone name is required.' });
      return;
    }

    const id =
      String(body.id || '').replace(/[^a-zA-Z0-9_-]/g, '') ||
      `phone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    let finalImageUrl = String(body.imageUrl || '').trim().slice(0, 500);
    if (
      typeof body.uploadedDataUrl === 'string' &&
      body.uploadedDataUrl.startsWith('data:image/') &&
      body.uploadedDataUrl.length <= 420000
    ) {
      const mediaId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      storeState.media[mediaId] = body.uploadedDataUrl;
      finalImageUrl = `/api/media/${mediaId}`;
    }

    const nextPhone: StoredPhone = {
      id,
      name,
      brand: String(body.brand || 'Samsung').slice(0, 30),
      category: String(body.category || 'Mid-Range').slice(0, 30),
      condition: 'Brand New Sealed',
      storage: String(body.storage || '128GB').trim().slice(0, 40),
      ram: String(body.ram || '6GB').trim().slice(0, 30),
      battery: String(body.battery || '5000mAh').trim().slice(0, 40),
      colors: Array.isArray(body.colors) && body.colors.length > 0
        ? body.colors.slice(0, 6).map((c) => String(c).trim().slice(0, 40))
        : ['Standard'],
      description: String(body.description || '').trim().slice(0, 600),
      imageUrl: finalImageUrl,
      mediaId: '',
      priceLabel: String(body.priceLabel || 'Ask Live Price on WhatsApp').trim().slice(0, 80),
      discountTag: String(body.discountTag || '').trim().slice(0, 60),
      inStock: body.inStock !== false,
      featured: Boolean(body.featured),
      model3dPreset: String(body.model3dPreset || 'triple-cam').slice(0, 30),
      accentHex: /^#[0-9a-fA-F]{6}$/.test(String(body.accentHex || ''))
        ? String(body.accentHex)
        : '#1D4ED8',
      updatedAt: new Date().toISOString(),
    };

    const existingIdx = storeState.phones.findIndex((p) => p.id === id);
    if (existingIdx >= 0) {
      storeState.phones[existingIdx] = nextPhone;
    } else {
      storeState.phones.unshift(nextPhone);
    }

    persistState();
    res.json({ ok: true, phone: nextPhone, phones: storeState.phones });
  });

  app.patch('/api/admin/phones/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const idx = storeState.phones.findIndex((p) => p.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Phone not found.' });
      return;
    }
    const body = req.body as Partial<StoredPhone>;
    const current = storeState.phones[idx];
    storeState.phones[idx] = {
      ...current,
      ...(typeof body.priceLabel === 'string'
        ? { priceLabel: body.priceLabel.trim().slice(0, 80) || 'Ask Live Price on WhatsApp' }
        : {}),
      ...(typeof body.discountTag === 'string'
        ? { discountTag: body.discountTag.trim().slice(0, 60) }
        : {}),
      ...(typeof body.inStock === 'boolean' ? { inStock: body.inStock } : {}),
      ...(typeof body.featured === 'boolean' ? { featured: body.featured } : {}),
      updatedAt: new Date().toISOString(),
    };
    persistState();
    res.json({ ok: true, phone: storeState.phones[idx], phones: storeState.phones });
  });

  app.delete('/api/admin/phones/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '');
    storeState.phones = storeState.phones.filter((p) => p.id !== id);
    persistState();
    res.json({ ok: true, phones: storeState.phones });
  });

  // Admin Promotions
  app.post('/api/admin/promotions', requireAdmin, (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<StoredPromotion>;
    const title = String(body.title || '').trim().slice(0, 100);
    const message = String(body.message || '').trim().slice(0, 300);
    const discountText = String(body.discountText || '').trim().slice(0, 40);
    const rawExpires = String(body.expiresAt || '').trim().slice(0, 20);
    const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(rawExpires) ? rawExpires : '';
    if (!title || !message || !discountText) {
      res.status(400).json({ error: 'Title, discount text, and message are required.' });
      return;
    }
    const promo: StoredPromotion = {
      id: `promo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      message,
      discountText,
      brand: String(body.brand || 'All Brands').trim().slice(0, 40),
      code: String(body.code || '').trim().toUpperCase().slice(0, 30),
      active: true,
      expiresAt,
    };
    storeState.promotions.unshift(promo);
    persistState();
    res.status(201).json({ ok: true, promotions: storeState.promotions });
  });

  app.patch('/api/admin/promotions/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const idx = storeState.promotions.findIndex((p) => p.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Promotion not found.' });
      return;
    }
    const body = req.body as { active?: boolean };
    storeState.promotions[idx] = {
      ...storeState.promotions[idx],
      active: typeof body.active === 'boolean' ? body.active : !storeState.promotions[idx].active,
    };
    persistState();
    res.json({ ok: true, promotions: storeState.promotions });
  });

  app.delete('/api/admin/promotions/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '');
    storeState.promotions = storeState.promotions.filter((p) => p.id !== id);
    persistState();
    res.json({ ok: true, promotions: storeState.promotions });
  });

  // Admin Inquiries & Settings
  app.get('/api/admin/inquiries', requireAdmin, (_req: AuthedRequest, res: Response) => {
    res.json({ inquiries: storeState.inquiries });
  });

  app.patch('/api/admin/inquiries/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const status = String((req.body as { status?: string }).status || '');
    if (!['New', 'Replied', 'Completed'].includes(status)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    storeState.inquiries = storeState.inquiries.map((item) =>
      item.id === id
        ? { ...item, status: status as 'New' | 'Replied' | 'Completed' }
        : item,
    );
    persistState();
    res.json({ ok: true, inquiries: storeState.inquiries });
  });

  app.delete('/api/admin/inquiries/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '');
    storeState.inquiries = storeState.inquiries.filter((item) => item.id !== id);
    persistState();
    res.json({ ok: true, inquiries: storeState.inquiries });
  });

  app.put('/api/admin/settings', requireAdmin, (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<StoredSettings> & { newPin?: string };
    storeState.settings = {
      ...storeState.settings,
      ...(typeof body.whatsappNumber === 'string' && body.whatsappNumber.trim()
        ? { whatsappNumber: body.whatsappNumber.trim().slice(0, 30) }
        : {}),
      ...(typeof body.announcement === 'string'
        ? { announcement: body.announcement.trim().slice(0, 200) }
        : {}),
      ...(typeof body.showPrices === 'boolean' ? { showPrices: body.showPrices } : {}),
    };
    if (typeof body.newPin === 'string' && body.newPin.trim().length >= 4) {
      storeState.adminPin = body.newPin.trim().slice(0, 20);
    }
    persistState();
    res.json({ ok: true, settings: storeState.settings });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Garkuwa Phones Links running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

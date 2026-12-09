import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';

dotenv.config();

const MARKET_BROWSE_TTL_MS = 30 * 60 * 1000;
const MARKET_DETAIL_TTL_MS = 24 * 60 * 60 * 1000;
const EXTERNAL_API_HEADERS = {
  'User-Agent': 'GarkuwaPhonesLinks/1.0 (https://garkuwa.shop; limamingyarakayanka@gmail.com)',
  Accept: 'application/json',
};

interface MarketSource {
  title: string;
  uri: string;
}

interface MarketPhoneSummaryPayload {
  name: string;
  wikiTitle?: string;
  brand: string;
  category: string;
  releaseYear: string;
  storage: string;
  ram: string;
  battery: string;
  highlight: string;
  accentHex: string;
  model3dPreset: string;
}

interface MarketPhoneFullRecord extends MarketPhoneSummaryPayload {
  display: string;
  chipset: string;
  camera: string;
  colors: string[];
  description: string;
  highlights: string[];
}

interface MarketPhoneGeneratedPayload extends MarketPhoneFullRecord {
  imageUrl: string;
  candidateCount?: number;
  sources: MarketSource[];
}

const LATEST_MARKET_FILE = path.resolve(process.cwd(), 'src/data/latestMarketPhones.json');

function loadMarketCatalog(): MarketPhoneFullRecord[] {
  try {
    const raw = fs.readFileSync(LATEST_MARKET_FILE, 'utf8');
    const parsed = JSON.parse(raw) as MarketPhoneFullRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const MARKET_CATALOG: MarketPhoneFullRecord[] = loadMarketCatalog();

const marketBrowseCache = new Map<
  string,
  { timestamp: number; models: MarketPhoneSummaryPayload[]; sources: MarketSource[] }
>();
const marketDetailCache = new Map<
  string,
  { timestamp: number; phone: MarketPhoneGeneratedPayload; candidateImages: string[] }
>();

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: EXTERNAL_API_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text.trim().startsWith('{') && !text.trim().startsWith('[')) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cleanWikiMarkup(raw: string): string {
  return (raw || '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^/>]*\/>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, ', ')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\{(?:nowrap|small|ubl|unbulleted list|plainlist|flatlist|hlist)\|?([\s\S]*?)\}\}/gi, '$1')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/''+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,;\s|]+|[,;\s|]+$/g, '')
    .trim();
}

function parseInfoboxFields(wikitext: string): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!wikitext) return fields;
  const lines = wikitext.split('\n');
  for (const line of lines) {
    const match = line.match(/^\|\s*([a-zA-Z0-9_]+)\s*=\s*(.+)$/);
    if (!match) continue;
    const key = match[1].toLowerCase().trim();
    const val = cleanWikiMarkup(match[2]);
    if (val) fields[key] = val;
  }
  return fields;
}

function isGoodHardwarePhotoUrl(titleOrUrl: string, mime?: string): boolean {
  const low = (titleOrUrl || '').toLowerCase();
  if (mime && (!mime.startsWith('image/') || mime.includes('svg'))) return false;
  if (
    low.endsWith('.svg') ||
    low.includes('logo') ||
    low.includes('wordmark') ||
    low.includes('icon') ||
    low.includes('flag_') ||
    low.includes('commons-logo')
  ) {
    return false;
  }
  return true;
}

async function fetchWikipediaModelInfo(titleOrQuery: string): Promise<{
  title?: string;
  pageUrl?: string;
  extract?: string;
  imageUrl?: string;
  infobox: Record<string, string>;
}> {
  const tryTitles = [titleOrQuery];
  // Resolve exact title via Wikipedia search first if needed
  const searchData = await fetchJsonWithTimeout<{
    query?: { search?: Array<{ title?: string }> };
  }>(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(titleOrQuery)}&srlimit=3&format=json`,
  );
  const searchedTitle = searchData?.query?.search?.[0]?.title;
  if (searchedTitle && !tryTitles.includes(searchedTitle)) {
    tryTitles.push(searchedTitle);
  }

  for (const candidateTitle of tryTitles) {
    const pageData = await fetchJsonWithTimeout<{
      query?: {
        pages?: Record<
          string,
          {
            missing?: unknown;
            title?: string;
            fullurl?: string;
            extract?: string;
            thumbnail?: { source?: string };
            revisions?: Array<{ slots?: { main?: { '*'?: string } } }>;
          }
        >;
      };
    }>(
      `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
        candidateTitle,
      )}&prop=pageimages|extracts|info|revisions&inprop=url&exintro=1&explaintext=1&pithumbsize=960&rvprop=content&rvslots=main&redirects=1&format=json`,
    );

    const pages = Object.values(pageData?.query?.pages || {});
    const page = pages.find((p) => p && p.missing === undefined && p.title);
    if (!page) continue;

    const wikitext = page.revisions?.[0]?.slots?.main?.['*'] || '';
    const infobox = parseInfoboxFields(wikitext);
    const thumb = page.thumbnail?.source || '';
    return {
      title: page.title,
      pageUrl: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent((page.title || '').replace(/ /g, '_'))}`,
      extract: page.extract?.trim(),
      imageUrl: isGoodHardwarePhotoUrl(thumb) ? thumb : undefined,
      infobox,
    };
  }
  return { infobox: {} };
}

async function fetchExternalHardwareImages(
  modelName: string,
  brand: string,
  wikiImageUrl?: string,
): Promise<string[]> {
  const candidates: string[] = [];
  const addUnique = (url?: string) => {
    if (!url || candidates.includes(url)) return;
    if (!isGoodHardwarePhotoUrl(url)) return;
    candidates.push(url);
  };

  addUnique(wikiImageUrl);

  // 1. Wikimedia Commons free hardware photo search
  const commonsSearch = await fetchJsonWithTimeout<{
    query?: {
      pages?: Record<
        string,
        {
          index?: number;
          title?: string;
          imageinfo?: Array<{ thumburl?: string; url?: string; mime?: string }>;
        }
      >;
    };
  }>(
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      `${modelName} smartphone filetype:bitmap`,
    )}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=900&format=json`,
  );

  const commonsPages = Object.values(commonsSearch?.query?.pages || {}).sort(
    (a, b) => (a.index || 0) - (b.index || 0),
  );
  for (const p of commonsPages) {
    const info = p.imageinfo?.[0];
    const url = info?.thumburl || info?.url;
    if (url && isGoodHardwarePhotoUrl(p.title || url, info?.mime)) {
      addUnique(url);
    }
  }

  // 2. Openverse free Creative Commons image API (model-specific then brand fallback)
  const openverseQueries = [modelName, `${brand} smartphone`];
  for (const oq of openverseQueries) {
    if (candidates.length >= 5) break;
    const ov = await fetchJsonWithTimeout<{
      results?: Array<{ thumbnail?: string; url?: string; title?: string }>;
    }>(
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(oq)}&page_size=6`,
    );
    for (const item of ov?.results || []) {
      const thumb = item.thumbnail || item.url;
      if (thumb && isGoodHardwarePhotoUrl(item.title || thumb)) {
        addUnique(thumb);
      }
      if (candidates.length >= 6) break;
    }
  }

  return candidates;
}

async function cacheRemoteImageAsMedia(imageUrl: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(imageUrl, {
      headers: {
        'User-Agent': EXTERNAL_API_HEADERS['User-Agent'],
        Accept: 'image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const rawType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!/^image\/(?:jpeg|jpg|png|webp|gif)$/.test(rawType)) return null;
    const mime = rawType === 'image/jpg' ? 'image/jpeg' : rawType;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 1024 || buf.byteLength > 2_500_000) return null;

    const mediaId = `mkt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    storeState.media[mediaId] = `data:${mime};base64,${buf.toString('base64')}`;

    const marketMediaKeys = Object.keys(storeState.media).filter((k) => k.startsWith('mkt_'));
    if (marketMediaKeys.length > 40) {
      for (const oldKey of marketMediaKeys.slice(0, marketMediaKeys.length - 40)) {
        delete storeState.media[oldKey];
      }
    }
    persistState();
    return `/api/media/${mediaId}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizePhoneBrand(brand: string): string {
  const b = (brand || '').toLowerCase();
  if (b.includes('samsung')) return 'Samsung';
  if (b.includes('infinix')) return 'Infinix';
  if (b.includes('redmi')) return 'Redmi';
  if (b.includes('xiaomi')) return 'Xiaomi';
  if (b.includes('tecno')) return 'Tecno';
  if (b.includes('pixel') || b.includes('google')) return 'Pixel';
  return 'Other';
}

function normalizePhoneCategory(cat: string): string {
  const c = (cat || '').toLowerCase();
  if (c.includes('fold') || c.includes('flip')) return 'Foldable';
  if (c.includes('flagship') || c.includes('ultra') || c.includes('pro')) return 'Flagship';
  if (c.includes('value') || c.includes('budget') || c.includes('entry')) return 'Everyday Value';
  return 'Mid-Range';
}

function infer3dPreset(brand: string, category: string, name: string): string {
  const low = `${brand} ${category} ${name}`.toLowerCase();
  if (low.includes('fold') || low.includes('flip')) return 'foldable';
  if (low.includes('pixel')) return 'pixel-visor';
  if (low.includes('samsung') || low.includes('galaxy')) return 'triple-cam';
  return 'flagship-bar';
}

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
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')) as {
    phones: StoredPhone[];
    promotions: StoredPromotion[];
    settings: StoredSettings;
  };

  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as StoreState;
      if (parsed && Array.isArray(parsed.phones) && parsed.settings) {
        if (parsed.phones.length === 0) {
          parsed.phones = seed.phones;
        }
        return parsed;
      }
    }
  } catch {
    // fallback to seed
  }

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

  // Browse Latest Smartphones Available on the Market (100% Free Catalog + Live Wikipedia Search)
  app.post('/api/market/browse', async (req: Request, res: Response) => {
    const body = req.body as { brand?: string; category?: string; query?: string };
    const brand = String(body.brand || 'All').trim().slice(0, 40) || 'All';
    const category = String(body.category || 'All').trim().slice(0, 40) || 'All';
    const searchFocus = String(body.query || '').trim().slice(0, 80);

    const cacheKey = `${brand.toLowerCase()}::${category.toLowerCase()}::${searchFocus.toLowerCase()}`;
    const hit = marketBrowseCache.get(cacheKey);
    if (hit && Date.now() - hit.timestamp < MARKET_BROWSE_TTL_MS) {
      res.json({ models: hit.models, sources: hit.sources, cached: true });
      return;
    }

    const qLow = searchFocus.toLowerCase();
    const matchedLocal = MARKET_CATALOG.filter((item) => {
      if (brand !== 'All' && item.brand.toLowerCase() !== brand.toLowerCase()) return false;
      if (category !== 'All' && item.category.toLowerCase() !== category.toLowerCase()) return false;
      if (qLow) {
        const hay = `${item.name} ${item.brand} ${item.category} ${item.highlight} ${item.chipset}`.toLowerCase();
        if (!hay.includes(qLow)) return false;
      }
      return true;
    });

    const models: MarketPhoneSummaryPayload[] = matchedLocal.slice(0, 12).map((item) => ({
      name: item.name,
      wikiTitle: item.wikiTitle,
      brand: item.brand,
      category: item.category,
      releaseYear: item.releaseYear,
      storage: item.storage,
      ram: item.ram,
      battery: item.battery,
      highlight: item.highlight,
      accentHex: item.accentHex,
      model3dPreset: item.model3dPreset,
    }));

    const sources: MarketSource[] = [
      {
        title: 'Wikipedia Smartphone Directory',
        uri: `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(
          `${brand !== 'All' ? brand + ' ' : ''}${searchFocus || 'smartphone'}`,
        )}`,
      },
      {
        title: 'Wikimedia Commons Device Photos',
        uri: `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(
          `${brand !== 'All' ? brand + ' ' : ''}${searchFocus || 'smartphone'}`,
        )}`,
      },
    ];

    // Live free external Wikipedia discovery when user types a search or needs more models
    if (searchFocus.length >= 2 || models.length < 4) {
      const wikiQuery = `${brand !== 'All' ? brand + ' ' : ''}${searchFocus || (category !== 'All' ? category : '')} smartphone`.trim();
      const wikiRes = await fetchJsonWithTimeout<{
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      }>(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
          wikiQuery,
        )}&srlimit=6&format=json`,
      );

      for (const hitItem of wikiRes?.query?.search || []) {
        const title = String(hitItem.title || '').trim();
        if (!title) continue;
        if (models.some((m) => m.name.toLowerCase() === title.toLowerCase())) continue;
        // Skip generic brand company overview pages when browsing specific phones
        if (/^(samsung electronics|xiaomi|tecno mobile|infinix mobile|google)$/i.test(title)) {
          continue;
        }
        const detectedBrand =
          brand !== 'All' ? brand : normalizePhoneBrand(title);
        const detectedCat =
          category !== 'All' ? category : normalizePhoneCategory(title);
        const snippetClean = cleanWikiMarkup(hitItem.snippet || '').slice(0, 120);
        models.push({
          name: title,
          wikiTitle: title,
          brand: detectedBrand,
          category: detectedCat,
          releaseYear: 'Market',
          storage: '128GB / 256GB',
          ram: '8GB',
          battery: '5000mAh',
          highlight: snippetClean || `Latest ${detectedBrand} smartphone release found on Wikipedia.`,
          accentHex: '#1D4ED8',
          model3dPreset: infer3dPreset(detectedBrand, detectedCat, title),
        });
        if (models.length >= 12) break;
      }
    }

    marketBrowseCache.set(cacheKey, { timestamp: Date.now(), models, sources });
    res.json({ models, sources, cached: false });
  });

  // Fetch Real Device Picture + Verified Specifications via Free External APIs
  app.post('/api/market/generate', async (req: Request, res: Response) => {
    const body = req.body as {
      modelName?: string;
      brand?: string;
      category?: string;
      forceRefresh?: boolean;
      variantIndex?: number;
    };
    const modelName = String(body.modelName || '').trim().slice(0, 120);
    if (!modelName) {
      res.status(400).json({ error: 'Phone model name is required.' });
      return;
    }

    const brandHint = String(body.brand || '').trim().slice(0, 40);
    const catHint = String(body.category || '').trim().slice(0, 40);
    const variantIdx = Math.max(0, Number(body.variantIndex || 0) || 0);
    const cacheKey = modelName.toLowerCase();

    const cachedEntry = marketDetailCache.get(cacheKey);
    if (
      cachedEntry &&
      Date.now() - cachedEntry.timestamp < MARKET_DETAIL_TTL_MS &&
      !body.forceRefresh &&
      variantIdx === 0
    ) {
      res.json({ phone: cachedEntry.phone, cached: true });
      return;
    }

    // Check matching curated entry for accurate hardware specs
    const curated =
      MARKET_CATALOG.find((m) => m.name.toLowerCase() === cacheKey) ||
      MARKET_CATALOG.find(
        (m) =>
          m.name.toLowerCase().includes(cacheKey) || cacheKey.includes(m.name.toLowerCase()),
      );

    const cleanBrand =
      curated?.brand ||
      (brandHint && brandHint !== 'All'
        ? normalizePhoneBrand(brandHint)
        : normalizePhoneBrand(modelName));
    const cleanCat =
      curated?.category ||
      (catHint && catHint !== 'All'
        ? normalizePhoneCategory(catHint)
        : normalizePhoneCategory(modelName));
    const cleanName = curated?.name || modelName;

    try {
      // If cycling photo variants with cached candidate URLs, avoid extra Wikipedia calls
      let candidateImages = cachedEntry?.candidateImages || [];
      let wikiInfo: Awaited<ReturnType<typeof fetchWikipediaModelInfo>> = { infobox: {} };

      if (!cachedEntry || body.forceRefresh || candidateImages.length === 0) {
        wikiInfo = await fetchWikipediaModelInfo(curated?.wikiTitle || cleanName);
        candidateImages = await fetchExternalHardwareImages(
          cleanName,
          cleanBrand,
          wikiInfo.imageUrl,
        );
      }

      // Download chosen candidate image through our server proxy so it never fails hotlinking
      let resolvedImageUrl = '';
      if (candidateImages.length > 0) {
        for (let offset = 0; offset < candidateImages.length; offset++) {
          const pickedUrl = candidateImages[(variantIdx + offset) % candidateImages.length];
          const cachedPath = await cacheRemoteImageAsMedia(pickedUrl);
          if (cachedPath) {
            resolvedImageUrl = cachedPath;
            break;
          }
        }
      }

      // Graceful store-brand fallback photo if external image CDNs are unreachable
      if (!resolvedImageUrl) {
        const brandFallback =
          storeState.phones.find((p) => p.brand.toLowerCase() === cleanBrand.toLowerCase()) ||
          storeState.phones[0];
        resolvedImageUrl = brandFallback?.imageUrl || '/assets/aistudio/IMG-20261209-WA0056_1__aa1e5467.jpg';
      }

      const ib = wikiInfo.infobox;
      const parsedColors = ib.colors
        ? ib.colors
            .split(/[,;/]/)
            .map((c) => c.trim())
            .filter((c) => c.length > 1 && c.length < 32)
            .slice(0, 5)
        : [];

      const existingSources: MarketSource[] = cachedEntry?.phone.sources || [];
      const sources: MarketSource[] =
        existingSources.length > 0
          ? existingSources
          : [
              ...(wikiInfo.pageUrl
                ? [{ title: `Wikipedia: ${wikiInfo.title || cleanName}`, uri: wikiInfo.pageUrl }]
                : []),
              {
                title: `Wikimedia Commons: ${cleanName}`,
                uri: `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(cleanName)}`,
              },
            ];

      const phonePayload: MarketPhoneGeneratedPayload = {
        name: cleanName,
        wikiTitle: curated?.wikiTitle || wikiInfo.title,
        brand: cleanBrand,
        category: cleanCat,
        releaseYear: curated?.releaseYear || (ib.released?.match(/20\d{2}/)?.[0] || 'Latest'),
        display: curated?.display || ib.display || cachedEntry?.phone.display || 'High-Refresh AMOLED Display',
        chipset: curated?.chipset || ib.soc || cachedEntry?.phone.chipset || 'Latest Multi-Core Processor',
        camera:
          curated?.camera ||
          ib.rear_camera ||
          cachedEntry?.phone.camera ||
          'Pro Multi-Lens Camera System',
        storage: curated?.storage || ib.storage || cachedEntry?.phone.storage || '128GB / 256GB',
        ram: curated?.ram || ib.memory || cachedEntry?.phone.ram || '8GB / 12GB',
        battery: curated?.battery || ib.battery || cachedEntry?.phone.battery || '5000mAh Fast Charge',
        colors:
          curated?.colors ||
          (parsedColors.length > 0
            ? parsedColors
            : cachedEntry?.phone.colors || ['Obsidian Black', 'Sapphire Blue', 'Silver']),
        description:
          curated?.description ||
          wikiInfo.extract?.slice(0, 320) ||
          cachedEntry?.phone.description ||
          `Brand-new factory-sealed ${cleanName} available on inquiry at Garkuwa Phones Links, Farm Center Kano.`,
        highlights:
          curated?.highlights ||
          cachedEntry?.phone.highlights || [
            '100% Brand-New Factory Sealed Unit',
            ib.display ? `Display: ${ib.display.slice(0, 60)}` : 'Vivid High-Refresh Display',
            ib.soc ? `Processor: ${ib.soc.slice(0, 50)}` : 'Fast Flagship Performance',
            'Instant Live Store Price on WhatsApp',
          ],
        highlight:
          curated?.highlight ||
          cachedEntry?.phone.highlight ||
          `Latest brand-new ${cleanBrand} release available via live WhatsApp inquiry.`,
        accentHex: curated?.accentHex || '#1D4ED8',
        model3dPreset: curated?.model3dPreset || infer3dPreset(cleanBrand, cleanCat, cleanName),
        imageUrl: resolvedImageUrl,
        candidateCount: candidateImages.length,
        sources,
      };

      marketDetailCache.set(cacheKey, {
        timestamp: Date.now(),
        phone: phonePayload,
        candidateImages,
      });

      res.json({ phone: phonePayload, cached: false });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to fetch phone information right now.',
      });
    }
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

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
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

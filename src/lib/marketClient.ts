import catalogRaw from '../data/latestMarketPhones.json';
import { INITIAL_PHONES } from '../data/initialCatalog';
import {
  GroundingSource,
  MarketPhoneGenerated,
  MarketPhoneSummary,
  Model3DPreset,
  PhoneBrand,
  PhoneCategory,
} from '../types';

interface CuratedMarketRecord extends MarketPhoneSummary {
  wikiTitle?: string;
  display: string;
  chipset: string;
  camera: string;
  colors: string[];
  description: string;
  highlights: string[];
}

const MARKET_CATALOG = catalogRaw as CuratedMarketRecord[];

const browseCache = new Map<
  string,
  { timestamp: number; models: MarketPhoneSummary[]; sources: GroundingSource[] }
>();

const detailCache = new Map<
  string,
  { timestamp: number; phone: MarketPhoneGenerated; candidateImages: string[] }
>();

const CACHE_TTL_MS = 20 * 60 * 1000;

export async function safeReadJson<T>(res: Response): Promise<T | null> {
  try {
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return null;
    }
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

function normalizePhoneBrand(brand: string): PhoneBrand {
  const b = (brand || '').toLowerCase();
  if (b.includes('samsung')) return 'Samsung';
  if (b.includes('infinix')) return 'Infinix';
  if (b.includes('redmi')) return 'Redmi';
  if (b.includes('xiaomi')) return 'Xiaomi';
  if (b.includes('tecno')) return 'Tecno';
  if (b.includes('pixel') || b.includes('google')) return 'Pixel';
  return 'Other';
}

function normalizePhoneCategory(cat: string): PhoneCategory {
  const c = (cat || '').toLowerCase();
  if (c.includes('fold') || c.includes('flip')) return 'Foldable';
  if (c.includes('flagship') || c.includes('ultra') || c.includes('pro')) return 'Flagship';
  if (c.includes('value') || c.includes('budget') || c.includes('entry')) return 'Everyday Value';
  return 'Mid-Range';
}

function infer3dPreset(brand: string, category: string, name: string): Model3DPreset {
  const low = `${brand} ${category} ${name}`.toLowerCase();
  if (low.includes('fold') || low.includes('flip')) return 'foldable';
  if (low.includes('pixel')) return 'pixel-visor';
  if (low.includes('samsung') || low.includes('galaxy')) return 'triple-cam';
  return 'flagship-bar';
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
  for (const line of wikitext.split('\n')) {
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

async function fetchExternalJson<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await safeReadJson<T>(res);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchBrowserWikipediaModelInfo(titleOrQuery: string): Promise<{
  title?: string;
  pageUrl?: string;
  extract?: string;
  imageUrl?: string;
  infobox: Record<string, string>;
}> {
  const tryTitles = [titleOrQuery];
  const searchData = await fetchExternalJson<{
    query?: { search?: Array<{ title?: string }> };
  }>(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      titleOrQuery,
    )}&srlimit=3&origin=*&format=json`,
  );
  const searchedTitle = searchData?.query?.search?.[0]?.title;
  if (searchedTitle && !tryTitles.includes(searchedTitle)) {
    tryTitles.push(searchedTitle);
  }

  for (const candidateTitle of tryTitles) {
    const pageData = await fetchExternalJson<{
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
      )}&prop=pageimages|extracts|info|revisions&inprop=url&exintro=1&explaintext=1&pithumbsize=960&rvprop=content&rvslots=main&redirects=1&origin=*&format=json`,
    );

    const pages = Object.values(pageData?.query?.pages || {});
    const page = pages.find((p) => p && p.missing === undefined && p.title);
    if (!page) continue;

    const wikitext = page.revisions?.[0]?.slots?.main?.['*'] || '';
    const infobox = parseInfoboxFields(wikitext);
    const thumb = page.thumbnail?.source || '';
    return {
      title: page.title,
      pageUrl:
        page.fullurl ||
        `https://en.wikipedia.org/wiki/${encodeURIComponent((page.title || '').replace(/ /g, '_'))}`,
      extract: page.extract?.trim(),
      imageUrl: isGoodHardwarePhotoUrl(thumb) ? thumb : undefined,
      infobox,
    };
  }
  return { infobox: {} };
}

async function fetchBrowserHardwareImages(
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

  const commonsSearch = await fetchExternalJson<{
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
    )}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=900&origin=*&format=json`,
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

  for (const oq of [modelName, `${brand} smartphone`]) {
    if (candidates.length >= 5) break;
    const ov = await fetchExternalJson<{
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

export async function browseMarketModels(params: {
  brand: 'All' | PhoneBrand;
  category: 'All' | PhoneCategory;
  query: string;
}): Promise<{ models: MarketPhoneSummary[]; sources: GroundingSource[] }> {
  const brand = params.brand || 'All';
  const category = params.category || 'All';
  const searchFocus = params.query.trim();

  // 1. Try server proxy first when Express is running
  try {
    const res = await fetch('/api/market/browse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brand, category, query: searchFocus }),
    });
    const data = await safeReadJson<{
      models?: MarketPhoneSummary[];
      sources?: GroundingSource[];
    }>(res);
    if (res.ok && data && Array.isArray(data.models)) {
      return {
        models: data.models,
        sources: Array.isArray(data.sources) ? data.sources : [],
      };
    }
  } catch {
    // Fall through smoothly to direct browser catalog + CORS Wikipedia lookup
  }

  // 2. Direct browser fallback (works on static Vercel / offline / CDN hosts)
  const cacheKey = `${brand.toLowerCase()}::${category.toLowerCase()}::${searchFocus.toLowerCase()}`;
  const hit = browseCache.get(cacheKey);
  if (hit && Date.now() - hit.timestamp < CACHE_TTL_MS) {
    return { models: hit.models, sources: hit.sources };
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

  const models: MarketPhoneSummary[] = matchedLocal.slice(0, 12).map((item) => ({
    name: item.name,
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

  const sources: GroundingSource[] = [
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

  if (searchFocus.length >= 2 || models.length < 4) {
    const wikiQuery = `${brand !== 'All' ? brand + ' ' : ''}${
      searchFocus || (category !== 'All' ? category : '')
    } smartphone`.trim();
    const wikiRes = await fetchExternalJson<{
      query?: { search?: Array<{ title?: string; snippet?: string }> };
    }>(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        wikiQuery,
      )}&srlimit=6&origin=*&format=json`,
    );

    for (const hitItem of wikiRes?.query?.search || []) {
      const title = String(hitItem.title || '').trim();
      if (!title) continue;
      if (models.some((m) => m.name.toLowerCase() === title.toLowerCase())) continue;
      if (/^(samsung electronics|xiaomi|tecno mobile|infinix mobile|google)$/i.test(title)) {
        continue;
      }
      const detectedBrand = brand !== 'All' ? brand : normalizePhoneBrand(title);
      const detectedCat = category !== 'All' ? category : normalizePhoneCategory(title);
      const snippetClean = cleanWikiMarkup(hitItem.snippet || '').slice(0, 120);
      models.push({
        name: title,
        brand: detectedBrand,
        category: detectedCat,
        releaseYear: 'Market',
        storage: '128GB / 256GB',
        ram: '8GB',
        battery: '5000mAh',
        highlight: snippetClean || `Latest ${detectedBrand} smartphone release.`,
        accentHex: '#1D4ED8',
        model3dPreset: infer3dPreset(detectedBrand, detectedCat, title),
      });
      if (models.length >= 12) break;
    }
  }

  browseCache.set(cacheKey, { timestamp: Date.now(), models, sources });
  return { models, sources };
}

export async function lookupMarketPhoneDetails(params: {
  modelName: string;
  brand?: 'All' | PhoneBrand;
  category?: 'All' | PhoneCategory;
  forceRefresh?: boolean;
  variantIndex?: number;
}): Promise<MarketPhoneGenerated> {
  const modelName = params.modelName.trim();
  const brandHint = params.brand && params.brand !== 'All' ? params.brand : '';
  const catHint = params.category && params.category !== 'All' ? params.category : '';
  const variantIdx = Math.max(0, Number(params.variantIndex || 0) || 0);

  // 1. Try server proxy first when Express is running
  try {
    const res = await fetch('/api/market/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelName,
        brand: params.brand || 'All',
        category: params.category || 'All',
        forceRefresh: Boolean(params.forceRefresh),
        variantIndex: variantIdx,
      }),
    });
    const data = await safeReadJson<{ phone?: MarketPhoneGenerated; error?: string }>(res);
    if (res.ok && data?.phone) {
      return data.phone;
    }
  } catch {
    // Fall through smoothly to direct browser lookup
  }

  // 2. Direct browser fallback (static hosts / serverless frontend)
  const cacheKey = modelName.toLowerCase();
  const cachedEntry = detailCache.get(cacheKey);
  if (
    cachedEntry &&
    Date.now() - cachedEntry.timestamp < CACHE_TTL_MS &&
    !params.forceRefresh &&
    variantIdx === 0
  ) {
    return cachedEntry.phone;
  }

  const curated =
    MARKET_CATALOG.find((m) => m.name.toLowerCase() === cacheKey) ||
    MARKET_CATALOG.find(
      (m) => m.name.toLowerCase().includes(cacheKey) || cacheKey.includes(m.name.toLowerCase()),
    );

  const cleanBrand = curated?.brand || normalizePhoneBrand(brandHint || modelName);
  const cleanCat = curated?.category || normalizePhoneCategory(catHint || modelName);
  const cleanName = curated?.name || modelName;

  let candidateImages = cachedEntry?.candidateImages || [];
  let wikiInfo: Awaited<ReturnType<typeof fetchBrowserWikipediaModelInfo>> = { infobox: {} };

  if (!cachedEntry || params.forceRefresh || candidateImages.length === 0) {
    wikiInfo = await fetchBrowserWikipediaModelInfo(curated?.wikiTitle || cleanName);
    candidateImages = await fetchBrowserHardwareImages(
      cleanName,
      cleanBrand,
      wikiInfo.imageUrl,
    );
  }

  const brandFallback =
    INITIAL_PHONES.find((p) => p.brand.toLowerCase() === cleanBrand.toLowerCase()) ||
    INITIAL_PHONES[0];
  const fallbackPhoto =
    brandFallback?.imageUrl || '/assets/aistudio/IMG-20261209-WA0056_1__aa1e5467.jpg';

  const resolvedImageUrl =
    candidateImages.length > 0
      ? candidateImages[variantIdx % candidateImages.length]
      : fallbackPhoto;

  const ib = wikiInfo.infobox;
  const parsedColors = ib.colors
    ? ib.colors
        .split(/[,;/]/)
        .map((c) => c.trim())
        .filter((c) => c.length > 1 && c.length < 32)
        .slice(0, 5)
    : [];

  const sources: GroundingSource[] = cachedEntry?.phone.sources?.length
    ? cachedEntry.phone.sources
    : [
        ...(wikiInfo.pageUrl
          ? [{ title: `Wikipedia: ${wikiInfo.title || cleanName}`, uri: wikiInfo.pageUrl }]
          : []),
        {
          title: `Wikimedia Commons: ${cleanName}`,
          uri: `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(cleanName)}`,
        },
      ];

  const phonePayload: MarketPhoneGenerated = {
    name: cleanName,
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

  detailCache.set(cacheKey, {
    timestamp: Date.now(),
    phone: phonePayload,
    candidateImages,
  });

  return phonePayload;
}

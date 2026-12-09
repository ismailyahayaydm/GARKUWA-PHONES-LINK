import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BatteryCharging,
  Camera,
  CheckCircle2,
  Cpu,
  ExternalLink,
  HardDrive,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  GroundingSource,
  MarketPhoneGenerated,
  MarketPhoneSummary,
  PhoneBrand,
  PhoneCategory,
  PhoneItem,
} from '../types';

interface MarketBrowserModalProps {
  isOpen: boolean;
  initialBrand: 'All' | PhoneBrand;
  initialCategory: 'All' | PhoneCategory;
  initialQuery?: string;
  onClose: () => void;
  onAskWhatsappPrice: (phone: PhoneItem) => void;
}

const BRANDS: ('All' | PhoneBrand)[] = [
  'All',
  'Samsung',
  'Tecno',
  'Redmi',
  'Infinix',
  'Xiaomi',
  'Pixel',
];

const CATEGORIES: ('All' | PhoneCategory)[] = [
  'All',
  'Flagship',
  'Foldable',
  'Mid-Range',
  'Everyday Value',
];

export function MarketBrowserModal({
  isOpen,
  initialBrand,
  initialCategory,
  initialQuery = '',
  onClose,
  onAskWhatsappPrice,
}: MarketBrowserModalProps) {
  const [brand, setBrand] = useState<'All' | PhoneBrand>(initialBrand);
  const [category, setCategory] = useState<'All' | PhoneCategory>(initialCategory);
  const [queryText, setQueryText] = useState(initialQuery);

  const [models, setModels] = useState<MarketPhoneSummary[]>([]);
  const [browseSources, setBrowseSources] = useState<GroundingSource[]>([]);
  const [loadingBrowse, setLoadingBrowse] = useState(false);
  const [browseError, setBrowseError] = useState('');

  const [selectedModelName, setSelectedModelName] = useState<string>('');
  const [generatedPhone, setGeneratedPhone] = useState<MarketPhoneGenerated | null>(null);
  const [loadingGenerate, setLoadingGenerate] = useState(false);
  const [generateError, setGenerateError] = useState('');
  const [photoVariant, setPhotoVariant] = useState(0);

  const fetchMarketModels = useCallback(
    async (
      targetBrand: 'All' | PhoneBrand,
      targetCategory: 'All' | PhoneCategory,
      targetQuery: string,
    ) => {
      setLoadingBrowse(true);
      setBrowseError('');
      try {
        const res = await fetch('/api/market/browse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brand: targetBrand,
            category: targetCategory,
            query: targetQuery.trim(),
          }),
        });
        const data = (await res.json()) as {
          models?: MarketPhoneSummary[];
          sources?: GroundingSource[];
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.models)) {
          throw new Error(data.error || 'Could not load latest market models.');
        }
        setModels(data.models);
        setBrowseSources(Array.isArray(data.sources) ? data.sources : []);
      } catch (err) {
        setBrowseError(
          err instanceof Error ? err.message : 'Unable to fetch latest smartphones right now.',
        );
      } finally {
        setLoadingBrowse(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) return;
    setBrand(initialBrand);
    setCategory(initialCategory);
    setQueryText(initialQuery);
    setGeneratedPhone(null);
    setSelectedModelName('');
    setGenerateError('');
    void fetchMarketModels(initialBrand, initialCategory, initialQuery);
  }, [isOpen, initialBrand, initialCategory, initialQuery, fetchMarketModels]);

  if (!isOpen) return null;

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setGeneratedPhone(null);
    setSelectedModelName('');
    void fetchMarketModels(brand, category, queryText);
  };

  const handleGeneratePhone = async (
    modelName: string,
    hintBrand?: 'All' | PhoneBrand,
    hintCategory?: 'All' | PhoneCategory,
    forceRefresh = false,
    nextVariant?: number,
  ) => {
    const resolvedVariant =
      typeof nextVariant === 'number' ? nextVariant : forceRefresh ? photoVariant + 1 : 0;
    setPhotoVariant(resolvedVariant);
    setSelectedModelName(modelName);
    setLoadingGenerate(true);
    setGenerateError('');
    if (!forceRefresh) {
      setGeneratedPhone(null);
    }

    try {
      const res = await fetch('/api/market/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelName,
          brand: hintBrand || brand,
          category: hintCategory || category,
          forceRefresh: false,
          variantIndex: resolvedVariant,
        }),
      });
      const data = (await res.json()) as {
        phone?: MarketPhoneGenerated;
        error?: string;
      };
      if (!res.ok || !data.phone) {
        throw new Error(data.error || 'Could not load phone details and picture.');
      }
      setGeneratedPhone(data.phone);
    } catch (err) {
      setGenerateError(
        err instanceof Error ? err.message : 'Failed to load phone preview.',
      );
    } finally {
      setLoadingGenerate(false);
    }
  };

  const handleAskPriceGenerated = (item: MarketPhoneGenerated) => {
    const slug = item.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const asPhoneItem: PhoneItem = {
      id: `mkt-${slug || Date.now()}`,
      name: item.name,
      brand: item.brand,
      category: item.category,
      condition: 'Brand New Sealed',
      storage: item.storage,
      ram: item.ram,
      battery: item.battery,
      colors: item.colors,
      description: `${item.description} (${item.display}, ${item.chipset}, ${item.camera})`,
      imageUrl: item.imageUrl,
      mediaId: '',
      priceLabel: 'Ask Live Price on WhatsApp',
      discountTag: `${item.releaseYear} Market Edition`,
      inStock: true,
      featured: false,
      model3dPreset: item.model3dPreset,
      accentHex: item.accentHex,
    };
    onClose();
    onAskWhatsappPrice(asPhoneItem);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80"
      role="dialog"
      aria-modal="true"
      aria-labelledby="market-browser-title"
    >
      <div className="w-full max-w-5xl bg-[#091632] border border-[#D4AF37]/35 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Top Modal Header */}
        <div className="px-5 py-4 bg-[#061024] border-b border-white/10 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-[#D4AF37] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Live Market Explorer · Latest Brand-New Models
            </div>
            <h2
              id="market-browser-title"
              className="font-display text-lg sm:text-xl font-semibold text-white truncate mt-0.5"
            >
              Browse Latest Smartphones &amp; Load Picture + Specs
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close market explorer"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="px-5 py-3.5 bg-[#08132B] border-b border-white/10 space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {BRANDS.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => {
                  setBrand(b);
                  setGeneratedPhone(null);
                  setSelectedModelName('');
                  void fetchMarketModels(b, category, queryText);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  brand === b
                    ? 'bg-[#D4AF37] text-[#061024]'
                    : 'bg-[#0C1A36] border border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {b === 'All' ? 'All Brands' : b}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategory(cat);
                    setGeneratedPhone(null);
                    setSelectedModelName('');
                    void fetchMarketModels(brand, cat, queryText);
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    category === cat
                      ? 'bg-[#173673] text-[#F5D061] border border-[#D4AF37]/40'
                      : 'bg-[#061024] text-slate-400 hover:text-slate-200 border border-white/5'
                  }`}
                >
                  {cat === 'All' ? 'All Categories' : cat}
                </button>
              ))}
            </div>

            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 shrink-0">
              <div className="relative flex-1 sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={queryText}
                  onChange={(e) => setQueryText(e.target.value)}
                  placeholder="Series or model (e.g. Galaxy Z)"
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#061024] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
              <button
                type="submit"
                disabled={loadingBrowse}
                className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] disabled:opacity-60 whitespace-nowrap"
              >
                {loadingBrowse ? 'Searching...' : 'Search'}
              </button>
            </form>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {/* Generated Detail View OR Loading State */}
          {(loadingGenerate || generatedPhone || generateError) && selectedModelName ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedModelName('');
                    setGeneratedPhone(null);
                    setGenerateError('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#061024] border border-white/15 text-xs font-medium text-slate-200 hover:text-[#F5D061] inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to {brand === 'All' ? 'Latest Models' : `${brand} Models`}
                </button>

                {generatedPhone && (
                  <button
                    type="button"
                    disabled={loadingGenerate}
                    onClick={() =>
                      void handleGeneratePhone(
                        generatedPhone.name,
                        generatedPhone.brand,
                        generatedPhone.category,
                        true,
                        photoVariant + 1,
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#0E2046] border border-[#D4AF37]/30 text-xs font-medium text-[#F5D061] hover:bg-[#173066] disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingGenerate ? 'animate-spin' : ''}`} />
                    {generatedPhone.candidateCount && generatedPhone.candidateCount > 1
                      ? `Try Another Photo (${(photoVariant % generatedPhone.candidateCount) + 1}/${generatedPhone.candidateCount})`
                      : 'Refresh Photo'}
                  </button>
                )}
              </div>

              {loadingGenerate && !generatedPhone ? (
                <div className="py-16 px-6 rounded-2xl bg-[#061024] border border-[#D4AF37]/25 flex flex-col items-center justify-center text-center gap-3">
                  <Loader2 className="w-8 h-8 text-[#D4AF37] animate-spin" />
                  <div>
                    <p className="font-display text-lg font-semibold text-white">
                      Loading Real Phone Picture &amp; Full Specs
                    </p>
                    <p className="text-xs text-slate-400 mt-1 max-w-md">
                      Fetching official device images and verified hardware specifications for{' '}
                      <span className="text-[#F5D061] font-medium">{selectedModelName}</span>...
                    </p>
                  </div>
                </div>
              ) : generateError ? (
                <div className="p-5 rounded-xl bg-rose-500/10 border border-rose-400/30 space-y-3 text-center">
                  <p className="text-xs text-rose-200">{generateError}</p>
                  <button
                    type="button"
                    onClick={() =>
                      void handleGeneratePhone(
                        selectedModelName,
                        brand,
                        category,
                        true,
                        photoVariant,
                      )
                    }
                    className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#061024] text-xs font-bold"
                  >
                    Try Loading Again
                  </button>
                </div>
              ) : generatedPhone ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-[#061024] border border-[#D4AF37]/25 rounded-2xl overflow-hidden p-4 sm:p-6">
                  {/* Left: Generated Picture */}
                  <div className="lg:col-span-5 space-y-3">
                    <div className="relative aspect-[4/3] rounded-xl overflow-hidden bg-[#040B1A] border border-white/10">
                      <img
                        src={generatedPhone.imageUrl}
                        alt={generatedPhone.name}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#061024]/90 border border-[#D4AF37]/40 text-[11px] font-semibold text-[#F5D061]">
                        {generatedPhone.releaseYear} Release · Brand New
                      </div>
                    </div>

                    <div>
                      <p className="text-[11px] text-slate-400 mb-1.5">Available Official Finishes</p>
                      <div className="flex flex-wrap gap-1.5">
                        {generatedPhone.colors.map((c) => (
                          <span
                            key={c}
                            className="px-2.5 py-1 rounded-md bg-[#0C1A36] border border-white/10 text-[11px] text-slate-200"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right: Full Specs & WhatsApp Action */}
                  <div className="lg:col-span-7 flex flex-col justify-between gap-5">
                    <div className="space-y-4">
                      <div>
                        <div className="text-xs font-medium text-[#D4AF37]">
                          {generatedPhone.brand} · {generatedPhone.category} · Brand New Sealed
                        </div>
                        <h3 className="font-display text-2xl font-semibold text-white mt-1">
                          {generatedPhone.name}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
                          {generatedPhone.description}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div className="p-3 rounded-xl bg-[#091632] border border-white/10 flex items-start gap-2.5">
                          <Smartphone className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                          <div>
                            <div className="text-[10px] text-slate-400">Display</div>
                            <div className="text-slate-100 font-medium">{generatedPhone.display}</div>
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#091632] border border-white/10 flex items-start gap-2.5">
                          <Cpu className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                          <div>
                            <div className="text-[10px] text-slate-400">Processor</div>
                            <div className="text-slate-100 font-medium">{generatedPhone.chipset}</div>
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#091632] border border-white/10 flex items-start gap-2.5">
                          <Camera className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                          <div>
                            <div className="text-[10px] text-slate-400">Camera System</div>
                            <div className="text-slate-100 font-medium">{generatedPhone.camera}</div>
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#091632] border border-white/10 flex items-start gap-2.5">
                          <HardDrive className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                          <div>
                            <div className="text-[10px] text-slate-400">Storage &amp; RAM</div>
                            <div className="text-slate-100 font-medium font-mono-num">
                              {generatedPhone.storage} · {generatedPhone.ram} RAM
                            </div>
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#091632] border border-white/10 flex items-start gap-2.5 sm:col-span-2">
                          <BatteryCharging className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                          <div>
                            <div className="text-[10px] text-slate-400">Battery &amp; Charging</div>
                            <div className="text-slate-100 font-medium">{generatedPhone.battery}</div>
                          </div>
                        </div>
                      </div>

                      {generatedPhone.highlights.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-[#F5D061]">
                            Key Highlights
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {generatedPhone.highlights.map((hl) => (
                              <div
                                key={hl}
                                className="flex items-start gap-1.5 text-xs text-slate-300"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                <span>{hl}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {generatedPhone.sources.length > 0 && (
                        <div className="pt-2 border-t border-white/10">
                          <div className="text-[10px] text-slate-400 mb-1">
                            Verified Market Sources
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {generatedPhone.sources.slice(0, 3).map((src) => (
                              <a
                                key={src.uri}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-[#93C5FD] hover:text-[#F5D061] underline"
                              >
                                <span className="truncate max-w-[180px]">{src.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handleAskPriceGenerated(generatedPhone)}
                        className="flex-1 py-3 px-5 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4" />
                        Ask Store Price on WhatsApp
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            /* Latest Market Models Listing Grid */
            <>
              {loadingBrowse ? (
                <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
                  <Loader2 className="w-7 h-7 text-[#D4AF37] animate-spin" />
                  <p className="text-xs text-slate-300">
                    Finding latest {brand === 'All' ? 'market' : brand}{' '}
                    {category === 'All' ? 'smartphones' : category.toLowerCase()} models...
                  </p>
                </div>
              ) : browseError ? (
                <div className="p-6 rounded-xl bg-rose-500/10 border border-rose-400/30 text-center space-y-3">
                  <p className="text-xs text-rose-200">{browseError}</p>
                  <button
                    type="button"
                    onClick={() => void fetchMarketModels(brand, category, queryText)}
                    className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#061024] text-xs font-bold"
                  >
                    Retry Market Search
                  </button>
                </div>
              ) : (
                <>
                  {/* Direct Generate Option for Custom Typed Query */}
                  {queryText.trim().length >= 3 && (
                    <div className="p-3.5 rounded-xl bg-[#0D214A] border border-[#D4AF37]/30 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-slate-200">
                        Want picture &amp; full specs for{' '}
                        <span className="font-semibold text-[#F5D061]">
                          &ldquo;{queryText.trim()}&rdquo;
                        </span>{' '}
                        directly?
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleGeneratePhone(queryText.trim(), brand, category, false, 0)
                        }
                        className="px-3.5 py-2 rounded-lg bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] whitespace-nowrap"
                      >
                        Load Picture &amp; Specs
                      </button>
                    </div>
                  )}

                  {models.length === 0 ? (
                    <div className="py-12 px-6 rounded-2xl bg-[#061024] border border-white/10 text-center space-y-3">
                      <p className="text-sm text-slate-200 font-medium">
                        No models matched that exact filter.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setBrand('All');
                          setCategory('All');
                          setQueryText('');
                          void fetchMarketModels('All', 'All', '');
                        }}
                        className="px-4 py-2 rounded-lg bg-[#0E2046] border border-[#D4AF37]/30 text-xs font-semibold text-[#F5D061] hover:bg-[#173066]"
                      >
                        Show All Latest Models
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {models.map((item) => (
                        <div
                          key={`${item.brand}-${item.name}`}
                          className="p-4 rounded-xl bg-[#061024] border border-white/10 hover:border-[#D4AF37]/45 flex flex-col justify-between gap-4 transition-colors"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-[#D4AF37] font-semibold">
                                {item.brand} · {item.category}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-[#0C1A36] border border-white/10 text-slate-300 font-mono-num">
                                {item.releaseYear}
                              </span>
                            </div>

                            <h3 className="font-display text-base font-semibold text-white">
                              {item.name}
                            </h3>

                            <p className="text-xs text-slate-300 leading-relaxed">
                              {item.highlight}
                            </p>

                            <div className="pt-1 flex flex-wrap gap-1.5 text-[11px] font-mono-num text-slate-400">
                              <span className="px-2 py-0.5 rounded bg-[#091632] border border-white/10">
                                {item.storage}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-[#091632] border border-white/10">
                                {item.ram} RAM
                              </span>
                              <span className="px-2 py-0.5 rounded bg-[#091632] border border-white/10">
                                {item.battery}
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              void handleGeneratePhone(item.name, item.brand, item.category, false, 0)
                            }
                            className="w-full py-2.5 px-3 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] transition-colors inline-flex items-center justify-center gap-1.5"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            View Picture &amp; Info
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {browseSources.length > 0 && (
                    <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                      <span>Market sources:</span>
                      {browseSources.slice(0, 4).map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#93C5FD] hover:text-[#F5D061] underline"
                        >
                          <span className="truncate max-w-[160px]">{src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

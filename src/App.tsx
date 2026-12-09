import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Search,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PhoneImage } from './components/PhoneImage';

const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })),
);
const BagDrawer = lazy(() =>
  import('./components/BagDrawer').then((m) => ({ default: m.BagDrawer })),
);
const MarketBrowserModal = lazy(() =>
  import('./components/MarketBrowserModal').then((m) => ({ default: m.MarketBrowserModal })),
);
const Phone3DViewer = lazy(() =>
  import('./components/Phone3DViewer').then((m) => ({ default: m.Phone3DViewer })),
);
const PhoneDetailModal = lazy(() =>
  import('./components/PhoneDetailModal').then((m) => ({ default: m.PhoneDetailModal })),
);
const WhatsappInquiryModal = lazy(() =>
  import('./components/WhatsappInquiryModal').then((m) => ({ default: m.WhatsappInquiryModal })),
);
import {
  DEFAULT_STORE_SETTINGS,
  INITIAL_PHONES,
  INITIAL_PROMOTIONS,
  STORE_COVER_SLIDES,
  STORE_SIGN_PHOTO,
} from './data/initialCatalog';
import {
  BOOTSTRAPPED_ADMIN_EMAILS,
  OperationType,
  auth,
  db,
  handleFirestoreError,
} from './lib/firebase';
import { safeReadJson } from './lib/marketClient';
import { fetchInquiryMediaDataUrl } from './lib/whatsapp';
import {
  BagItem,
  PhoneBrand,
  PhoneCategory,
  PhoneItem,
  PromotionItem,
  StoreSettings,
} from './types';

type SortOption = 'featured' | 'brand-asc' | 'storage-desc';

const BRAND_FILTERS: ('All' | PhoneBrand)[] = [
  'All',
  'Samsung',
  'Infinix',
  'Redmi',
  'Xiaomi',
  'Tecno',
  'Pixel',
  'Other',
];

const CATEGORY_FILTERS: ('All' | PhoneCategory)[] = [
  'All',
  'Flagship',
  'Foldable',
  'Mid-Range',
  'Everyday Value',
];

function parseStorageNumber(storage: string): number {
  const match = storage.match(/(\d+)/g);
  if (!match) return 0;
  return Math.max(...match.map((n) => parseInt(n, 10)));
}

function StorefrontApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [cloudPhones, setCloudPhones] = useState<PhoneItem[]>([]);
  const [cloudPromos, setCloudPromos] = useState<PromotionItem[]>([]);
  const [hasCloudPhones, setHasCloudPhones] = useState(false);
  const [cloudSettings, setCloudSettings] = useState<StoreSettings | null>(null);

  const [serverPhones, setServerPhones] = useState<PhoneItem[] | null>(null);
  const [serverPromos, setServerPromos] = useState<PromotionItem[] | null>(null);
  const [serverSettings, setServerSettings] = useState<StoreSettings | null>(null);
  const [preferServerPhones, setPreferServerPhones] = useState(false);
  const [preferServerPromos, setPreferServerPromos] = useState(false);
  const [preferServerSettings, setPreferServerSettings] = useState(false);

  const [viewMode, setViewMode] = useState<'store' | 'admin'>('store');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [activeCoverIdx, setActiveCoverIdx] = useState(0);

  // Filters & sorting
  const [selectedBrand, setSelectedBrand] = useState<'All' | PhoneBrand>('All');
  const [selectedCategory, setSelectedCategory] = useState<'All' | PhoneCategory>('All');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [searchTerm, setSearchTerm] = useState('');

  // Interactive 3D Phone Selection & Lazy Mount
  const [studioPhoneId, setStudioPhoneId] = useState<string>(INITIAL_PHONES[0].id);
  const [shouldLoad3D, setShouldLoad3D] = useState(false);
  const studioSectionRef = useRef<HTMLElement | null>(null);

  // Modals & Drawers
  const [detailPhone, setDetailPhone] = useState<PhoneItem | null>(null);
  const [marketOpen, setMarketOpen] = useState(false);
  const [marketBrand, setMarketBrand] = useState<'All' | PhoneBrand>('All');
  const [marketCategory, setMarketCategory] = useState<'All' | PhoneCategory>('All');
  const [marketQuery, setMarketQuery] = useState('');
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [inquiryPhone, setInquiryPhone] = useState<PhoneItem | null>(null);
  const [inquiryInitialWanted, setInquiryInitialWanted] = useState<string | undefined>(undefined);
  const [bagOpen, setBagOpen] = useState(false);
  const [bagItems, setBagItems] = useState<BagItem[]>(() => {
    try {
      const saved = localStorage.getItem('garkuwa_bag_v1');
      return saved ? (JSON.parse(saved) as BagItem[]) : [];
    } catch {
      return [];
    }
  });
  const [bagToast, setBagToast] = useState('');
  const [sharedPhotoUrl, setSharedPhotoUrl] = useState<string | null>(null);
  const [sharedPhotoLoading, setSharedPhotoLoading] = useState(false);

  // Load 3D Studio chunk only when scrolled near it (or clicked explicitly)
  useEffect(() => {
    if (shouldLoad3D || viewMode !== 'store') return;
    const target = studioSectionRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') {
      setShouldLoad3D(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShouldLoad3D(true);
          observer.disconnect();
        }
      },
      { rootMargin: '350px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [shouldLoad3D, viewMode]);

  // Open shared ?photo= or ?phone= deep links sent via WhatsApp
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const photoParam = params.get('photo');
    if (photoParam && /^[a-zA-Z0-9_-]+$/.test(photoParam)) {
      setSharedPhotoLoading(true);
      fetchInquiryMediaDataUrl(photoParam)
        .then((dataUrl) => {
          if (dataUrl) {
            setSharedPhotoUrl(dataUrl);
          } else {
            setSharedPhotoUrl(`/api/media/${encodeURIComponent(photoParam)}`);
          }
        })
        .finally(() => setSharedPhotoLoading(false));
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('garkuwa_bag_v1', JSON.stringify(bagItems));
    } catch {
      // ignore storage quota errors
    }
  }, [bagItems]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Auto-cycle hero cover gently
  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveCoverIdx((prev) => (prev + 1) % STORE_COVER_SLIDES.length);
    }, 6500);
    return () => clearInterval(timer);
  }, []);

  // Live Firestore phones subscription
  useEffect(() => {
    const q = query(collection(db, 'phones'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          const list = snap.docs.map((d) => d.data() as PhoneItem);
          setCloudPhones(list);
          setHasCloudPhones(true);
        } else {
          setCloudPhones([]);
          setHasCloudPhones(false);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'phones');
      },
    );
    return unsub;
  }, []);

  // Live Firestore promotions subscription (respecting query security rules)
  const isKnownAdmin = Boolean(
    user?.emailVerified &&
      user.email &&
      BOOTSTRAPPED_ADMIN_EMAILS.includes(user.email.toLowerCase()),
  );

  useEffect(() => {
    const promosRef = collection(db, 'promotions');
    const q =
      viewMode === 'admin' && isKnownAdmin
        ? query(promosRef, limit(30))
        : query(promosRef, where('active', '==', true), limit(20));

    const unsub = onSnapshot(
      q,
      (snap) => {
        setCloudPromos(snap.docs.map((d) => d.data() as PromotionItem));
      },
      () => {
        // Non-admin fallback if query transitions during sign-out
        setCloudPromos([]);
      },
    );
    return unsub;
  }, [viewMode, isKnownAdmin]);

  // Hydrate initial store state from Express API (/api/store)
  useEffect(() => {
    let active = true;
    fetch('/api/store')
      .then((res) =>
        res.ok
          ? safeReadJson<{
              phones?: PhoneItem[];
              promotions?: PromotionItem[];
              settings?: StoreSettings;
            }>(res)
          : null,
      )
      .then(
        (
          data: {
            phones?: PhoneItem[];
            promotions?: PromotionItem[];
            settings?: StoreSettings;
          } | null,
        ) => {
          if (!active || !data) return;
          if (Array.isArray(data.phones)) setServerPhones(data.phones);
          if (Array.isArray(data.promotions)) setServerPromos(data.promotions);
          if (data.settings) setServerSettings(data.settings);
        },
      )
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Live Firestore store settings
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'store'),
      (snap) => {
        if (snap.exists()) {
          setCloudSettings(snap.data() as StoreSettings);
        }
      },
      () => undefined,
    );
    return unsub;
  }, []);

  const settings = useMemo(() => {
    if (preferServerSettings && serverSettings) return serverSettings;
    return cloudSettings ?? serverSettings ?? DEFAULT_STORE_SETTINGS;
  }, [preferServerSettings, serverSettings, cloudSettings]);

  const catalogPhones = useMemo(() => {
    if (preferServerPhones && serverPhones) return serverPhones;
    if (hasCloudPhones) return cloudPhones;
    if (serverPhones && serverPhones.length > 0) return serverPhones;
    return INITIAL_PHONES;
  }, [preferServerPhones, serverPhones, hasCloudPhones, cloudPhones]);

  const [handledPhoneDeepLink, setHandledPhoneDeepLink] = useState(false);
  useEffect(() => {
    if (handledPhoneDeepLink || catalogPhones.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const phoneParam = params.get('phone');
    if (phoneParam) {
      const match = catalogPhones.find((p) => p.id === phoneParam);
      if (match) {
        setDetailPhone(match);
        setHandledPhoneDeepLink(true);
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  }, [catalogPhones, handledPhoneDeepLink]);

  const adminPromosList = useMemo(() => {
    if (preferServerPromos && serverPromos) return serverPromos;
    if (cloudPromos.length > 0) return cloudPromos;
    if (hasCloudPhones) return [];
    return serverPromos ?? INITIAL_PROMOTIONS;
  }, [preferServerPromos, serverPromos, cloudPromos, hasCloudPhones]);

  const activePromos = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    return adminPromosList.filter((p) => p.active && (!p.expiresAt || p.expiresAt >= todayStr));
  }, [adminPromosList]);

  const handleStoreUpdated = (patch: {
    phones?: PhoneItem[];
    promotions?: PromotionItem[];
    settings?: StoreSettings;
  }) => {
    if (patch.phones) {
      setServerPhones(patch.phones);
      setPreferServerPhones(true);
    }
    if (patch.promotions) {
      setServerPromos(patch.promotions);
      setPreferServerPromos(true);
    }
    if (patch.settings) {
      setServerSettings(patch.settings);
      setPreferServerSettings(true);
    }
  };

  const filteredPhones = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = catalogPhones.filter((p) => {
      if (selectedBrand !== 'All' && p.brand !== selectedBrand) return false;
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (q) {
        const hay = `${p.name} ${p.brand} ${p.storage} ${p.category} ${p.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'brand-asc') {
        return a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name);
      }
      if (sortBy === 'storage-desc') {
        return parseStorageNumber(b.storage) - parseStorageNumber(a.storage);
      }
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [catalogPhones, selectedBrand, selectedCategory, searchTerm, sortBy]);

  const studioPhone = useMemo(() => {
    return (
      catalogPhones.find((p) => p.id === studioPhoneId) ||
      catalogPhones[0] ||
      INITIAL_PHONES[0]
    );
  }, [catalogPhones, studioPhoneId]);

  const totalBagCount = useMemo(
    () => bagItems.reduce((sum, item) => sum + item.quantity, 0),
    [bagItems],
  );

  const openAskPrice = (phone: PhoneItem | null, customColor?: string) => {
    setInquiryPhone(phone);
    if (phone && customColor) {
      setInquiryInitialWanted(`${phone.name} (${phone.storage} · ${customColor}, Brand New Sealed)`);
    } else {
      setInquiryInitialWanted(undefined);
    }
    setInquiryOpen(true);
  };

  const openMarketBrowser = (
    brand: 'All' | PhoneBrand,
    category: 'All' | PhoneCategory,
    focusQuery = '',
  ) => {
    setMarketBrand(brand);
    setMarketCategory(category);
    setMarketQuery(focusQuery);
    setMarketOpen(true);
  };

  const openBagWhatsappCheckout = (summaryPhoneWanted: string) => {
    setBagOpen(false);
    setInquiryPhone(null);
    setInquiryInitialWanted(summaryPhoneWanted);
    setInquiryOpen(true);
  };

  const handleAddToBag = (phone: PhoneItem, color?: string) => {
    const chosenColor = color || phone.colors[0] || 'Standard';
    setBagItems((prev) => {
      const idx = prev.findIndex(
        (item) => item.phone.id === phone.id && item.selectedColor === chosenColor,
      );
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { phone, selectedColor: chosenColor, quantity: 1 }];
    });
    setBagToast(`Added ${phone.name} to bag`);
    window.setTimeout(() => setBagToast(''), 2500);
  };

  const handleUpdateBagQty = (phoneId: string, color: string, delta: number) => {
    setBagItems((prev) =>
      prev
        .map((item) =>
          item.phone.id === phoneId && item.selectedColor === color
            ? { ...item, quantity: item.quantity + delta }
            : item,
        )
        .filter((item) => item.quantity > 0),
    );
  };

  const handleRemoveBagItem = (phoneId: string, color: string) => {
    setBagItems((prev) =>
      prev.filter(
        (item) => !(item.phone.id === phoneId && item.selectedColor === color),
      ),
    );
  };

  const handleInspectIn3D = (phone: PhoneItem) => {
    setStudioPhoneId(phone.id);
    setShouldLoad3D(true);
    setViewMode('store');
    window.setTimeout(() => {
      document.getElementById('studio-3d')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const navigateToSection = (sectionId: string) => {
    if (sectionId === 'studio-3d') {
      setShouldLoad3D(true);
    }
    setViewMode('store');
    setMobileMenuOpen(false);
    window.setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const currentSlide = STORE_COVER_SLIDES[activeCoverIdx] || STORE_COVER_SLIDES[0];

  return (
    <div className="min-h-screen flex flex-col text-slate-100">
      {/* Slim Dismissible Announcement Bar */}
      {!bannerDismissed && settings.announcement && viewMode === 'store' && (
        <div className="bg-gradient-to-r from-[#0B1F48] via-[#13326E] to-[#0B1F48] border-b border-[#D4AF37]/30 px-4 py-2 text-center relative">
          <p className="text-xs text-[#F7E39C] font-medium pr-8 truncate max-w-6xl mx-auto">
            {settings.announcement}
          </p>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss announcement"
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Bar Contract: 3 Zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-[#061024]/95 border-b border-[#D4AF37]/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setViewMode('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#FF3B3B] hover:text-[#FF5C5C] transition-colors whitespace-nowrap shrink-0"
          >
            Garkuwa Phones Links
          </a>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            <a
              href="#showcase"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('showcase');
              }}
              className="hover:text-[#F5D061] transition-colors whitespace-nowrap shrink-0"
            >
              Showcase
            </a>
            <a
              href="#studio-3d"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('studio-3d');
              }}
              className="hover:text-[#F5D061] transition-colors whitespace-nowrap shrink-0"
            >
              3D Studio
            </a>
            <a
              href="#catalog"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('catalog');
              }}
              className="hover:text-[#F5D061] transition-colors whitespace-nowrap shrink-0"
            >
              Catalog
            </a>
            <a
              href="#visit-store"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('visit-store');
              }}
              className="hover:text-[#F5D061] transition-colors whitespace-nowrap shrink-0"
            >
              Visit Store
            </a>
            <button
              type="button"
              onClick={() => {
                setViewMode(viewMode === 'admin' ? 'store' : 'admin');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'admin' ? 'text-[#F5D061]' : 'hover:text-[#F5D061]'
              }`}
            >
              Admin
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              className="px-4 py-2 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              Bag ({totalBagCount})
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 rounded-lg text-slate-200 hover:bg-white/10"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/10 bg-[#081530] px-4 py-4 flex flex-col gap-3 text-sm font-medium">
            <a
              href="#showcase"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('showcase');
              }}
              className="py-1.5 text-slate-200 hover:text-[#F5D061]"
            >
              Showcase
            </a>
            <a
              href="#studio-3d"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('studio-3d');
              }}
              className="py-1.5 text-slate-200 hover:text-[#F5D061]"
            >
              3D Studio
            </a>
            <a
              href="#catalog"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('catalog');
              }}
              className="py-1.5 text-slate-200 hover:text-[#F5D061]"
            >
              Catalog
            </a>
            <a
              href="#visit-store"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection('visit-store');
              }}
              className="py-1.5 text-slate-200 hover:text-[#F5D061]"
            >
              Visit Store
            </a>
            <button
              type="button"
              onClick={() => {
                setViewMode(viewMode === 'admin' ? 'store' : 'admin');
                setMobileMenuOpen(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="py-1.5 text-left text-[#F5D061]"
            >
              {viewMode === 'admin' ? 'Back to Storefront' : 'Owner Admin Panel'}
            </button>
          </div>
        )}
      </header>

      {/* Bag Added Toast */}
      <AnimatePresence>
        {bagToast && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl bg-[#0C1A36] border border-[#D4AF37]/50 text-xs font-semibold text-[#F5D061] shadow-2xl flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-[#D4AF37]" />
            {bagToast}
          </motion.div>
        )}
      </AnimatePresence>

      <main className="flex-1">
        {viewMode === 'admin' ? (
          <Suspense
            fallback={
              <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-slate-300">
                Loading Owner Admin Panel...
              </div>
            }
          >
            <AdminPanel
              user={user}
              authReady={authReady}
              phones={catalogPhones}
              hasCloudPhones={hasCloudPhones}
              promotions={adminPromosList}
              settings={settings}
              onStoreUpdated={handleStoreUpdated}
              onExitAdmin={() => setViewMode('store')}
            />
          </Suspense>
        ) : (
          <>
            {/* HERO SECTION */}
            <section id="showcase" className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-12">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                {/* Left Editorial Column */}
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45 }}
                  className="lg:col-span-5 bg-[#0A1734] border border-[#D4AF37]/25 rounded-2xl p-7 sm:p-9 flex flex-col justify-between"
                >
                  <div className="space-y-5">
                    <p className="text-xs font-medium text-[#D4AF37]">
                      Farm Center Kano · Shop 13 Lukoro B Plaza
                    </p>
                    <h1
                      className="font-display font-semibold text-white leading-[1.12]"
                      style={{
                        fontSize: 'clamp(2.1rem, 3.6vw, 3.25rem)',
                        textWrap: 'balance',
                      }}
                    >
                      Luxury Brand-New Smartphones in Kano
                    </h1>
                    <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-prose">
                      Factory-sealed Samsung, Google Pixel, Infinix, Redmi, Xiaomi, and Tecno devices. Every unit is 100% brand new—zero second-hand—with live daily store pricing confirmed directly on WhatsApp.
                    </p>
                  </div>

                  <div className="pt-8 space-y-5">
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href="#catalog"
                        className="px-6 py-3 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                      >
                        Browse Phones
                        <ArrowRight className="w-4 h-4" />
                      </a>
                      <button
                        type="button"
                        onClick={() => openAskPrice(null)}
                        className="px-5 py-3 rounded-xl bg-[#0F234B] border border-[#D4AF37]/35 text-sm font-semibold text-[#F5D061] hover:bg-[#163268] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="w-4 h-4" />
                        Ask Today’s Price
                      </button>
                    </div>

                    {/* Cover Slide Switcher */}
                    <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-400 truncate">
                        {currentSlide.title}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {STORE_COVER_SLIDES.map((slide, idx) => (
                          <button
                            key={slide.id}
                            type="button"
                            aria-label={`View cover ${slide.title}`}
                            onClick={() => setActiveCoverIdx(idx)}
                            className={`h-2 rounded-full transition-all ${
                              activeCoverIdx === idx
                                ? 'w-6 bg-[#D4AF37]'
                                : 'w-2 bg-white/25 hover:bg-white/45'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </motion.div>

                {/* Right Modern Blue & Gold Cover Showcase */}
                <div className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-[#D4AF37]/25 min-h-[320px] sm:min-h-[420px] bg-[#091632]">
                  <AnimatePresence mode="wait">
                    <motion.img
                      key={currentSlide.id}
                      src={currentSlide.imageUrl}
                      alt={currentSlide.title}
                      referrerPolicy="no-referrer"
                      loading="eager"
                      decoding="async"
                      fetchPriority={activeCoverIdx === 0 ? 'high' : 'auto'}
                      initial={{ opacity: 0.35, scale: 1.02 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0.35 }}
                      transition={{ duration: 0.55 }}
                      className="w-full h-full object-cover lg:h-full"
                    />
                  </AnimatePresence>
                  <div className="absolute inset-0 bg-gradient-to-t from-[#061024]/90 via-[#061024]/25 to-transparent pointer-events-none" />
                  <div className="absolute bottom-5 left-6 right-6 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-[#F5D061]">
                        Garkuwa Flagship Showcase
                      </p>
                      <h2 className="font-display text-xl sm:text-2xl font-semibold text-white mt-0.5">
                        {currentSlide.title}
                      </h2>
                      <p className="text-xs text-slate-200 mt-1 max-w-md">
                        {currentSlide.subtitle}
                      </p>
                    </div>
                    <a
                      href="#studio-3d"
                      onClick={() => setShouldLoad3D(true)}
                      className="px-4 py-2 rounded-xl bg-[#061024]/90 border border-[#D4AF37]/40 text-xs font-semibold text-[#F5D061] hover:bg-[#0D214A] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 w-fit"
                    >
                      <Box className="w-3.5 h-3.5" />
                      Launch 3D View
                    </a>
                  </div>
                </div>
              </div>

              {/* 4-Column Store Guarantee Strip Below Hero */}
              <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Condition Guarantee', value: '100% Brand New Sealed' },
                  { label: 'Official Brands', value: 'Samsung · Pixel · Xiaomi · Infinix · Tecno' },
                  { label: 'Live Store Pricing', value: 'Direct WhatsApp Check' },
                  { label: 'Kano Showroom', value: 'Shop 13, Lukoro B Plaza' },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="p-4 rounded-xl bg-[#0A1734] border border-white/10"
                  >
                    <div className="text-[11px] text-[#D4AF37] font-medium">{item.label}</div>
                    <div className="text-xs sm:text-sm font-semibold text-white mt-1">
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* ACTIVE PROMOTIONS BANNER (IF ANY) */}
            {activePromos.length > 0 && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-8">
                <div className="p-5 rounded-2xl bg-gradient-to-r from-[#0D2149] via-[#132E63] to-[#0D2149] border border-[#D4AF37]/35 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 text-[#D4AF37]" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-[#F5D061]">
                        {activePromos[0].discountText} · {activePromos[0].brand}
                        {activePromos[0].code ? ` · Code ${activePromos[0].code}` : ''}
                        {activePromos[0].expiresAt ? ` · Valid until ${activePromos[0].expiresAt}` : ''}
                      </div>
                      <h2 className="font-display text-lg font-semibold text-white">
                        {activePromos[0].title}
                      </h2>
                      <p className="text-xs text-slate-300 mt-0.5">
                        {activePromos[0].message}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAskPrice(null)}
                    className="px-4 py-2.5 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] transition-colors whitespace-nowrap shrink-0 w-fit"
                  >
                    Claim on WhatsApp
                  </button>
                </div>
              </section>
            )}

            {/* INTERACTIVE 3D STUDIO SECTION */}
            <section
              id="studio-3d"
              ref={studioSectionRef}
              className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6"
            >
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#D4AF37]">
                    Interactive Hardware Inspection
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-1">
                    3D Smartphone Showcase Studio
                  </h2>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {catalogPhones.slice(0, 6).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setStudioPhoneId(p.id);
                        setShouldLoad3D(true);
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        studioPhone.id === p.id
                          ? 'bg-[#D4AF37] text-[#061024]'
                          : 'bg-[#0C1A36] border border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              {shouldLoad3D ? (
                <Suspense
                  fallback={
                    <div className="w-full h-[520px] md:h-[580px] rounded-2xl border border-[#D4AF37]/25 bg-gradient-to-b from-[#0A1836] via-[#061024] to-[#040B18] flex flex-col items-center justify-center gap-3">
                      <Box className="w-7 h-7 text-[#D4AF37] animate-pulse" />
                      <p className="text-xs text-slate-300">Loading interactive 3D showcase...</p>
                    </div>
                  }
                >
                  <Phone3DViewer
                    phone={studioPhone}
                    onRequestPrice={(p) => openAskPrice(p)}
                  />
                </Suspense>
              ) : (
                <div className="w-full h-[520px] md:h-[580px] rounded-2xl border border-[#D4AF37]/25 bg-gradient-to-b from-[#0A1836] via-[#061024] to-[#040B18] flex flex-col items-center justify-center gap-4 p-6 text-center">
                  <div className="w-12 h-12 rounded-2xl border border-[#D4AF37]/30 bg-[#D4AF37]/10 flex items-center justify-center">
                    <Box className="w-6 h-6 text-[#D4AF37]" />
                  </div>
                  <div>
                    <p className="font-display text-lg text-white">{studioPhone.name}</p>
                    <p className="text-xs text-slate-400 mt-1">
                      3D hardware studio activates automatically as you scroll here
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShouldLoad3D(true)}
                    className="px-4 py-2 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] transition-colors"
                  >
                    Load 3D View Now
                  </button>
                </div>
              )}
            </section>

            {/* MAIN CATALOG & FILTERS SECTION */}
            <section id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-7">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
                <div>
                  <p className="text-xs font-medium text-[#D4AF37]">
                    100% Brand-New Sealed Inventory
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-1">
                    Explore All Available Brands
                  </h2>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search model or storage..."
                      className="w-full sm:w-64 pl-10 pr-4 py-2.5 rounded-xl bg-[#0C1A36] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                  <select
                    aria-label="Sort phones"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="px-3.5 py-2.5 rounded-xl bg-[#0C1A36] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  >
                    <option value="featured">Sort: Featured First</option>
                    <option value="brand-asc">Sort: Brand (A–Z)</option>
                    <option value="storage-desc">Sort: Highest Storage</option>
                  </select>
                </div>
              </div>

              {/* Brand & Category Filter Controls */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {BRAND_FILTERS.map((brand) => (
                    <button
                      key={brand}
                      type="button"
                      onClick={() => setSelectedBrand(brand)}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        selectedBrand === brand
                          ? 'bg-[#D4AF37] text-[#061024]'
                          : 'bg-[#0C1A36] border border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {brand === 'All' ? 'All Brands' : brand}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {CATEGORY_FILTERS.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          selectedCategory === cat
                            ? 'bg-[#173673] text-[#F5D061] border border-[#D4AF37]/40'
                            : 'bg-[#08132B] text-slate-400 hover:text-slate-200 border border-white/5'
                        }`}
                      >
                        {cat === 'All' ? 'All Categories' : cat}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => openMarketBrowser(selectedBrand, selectedCategory, searchTerm)}
                    className="px-3.5 py-2 rounded-xl bg-[#102654] border border-[#D4AF37]/45 text-xs font-semibold text-[#F5D061] hover:bg-[#173470] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Browse Latest{' '}
                    {selectedBrand !== 'All'
                      ? selectedBrand
                      : selectedCategory !== 'All'
                        ? selectedCategory
                        : 'Market'}{' '}
                    Models
                  </button>
                </div>
              </div>

              {/* Product Grid */}
              {filteredPhones.length === 0 ? (
                <div className="py-16 text-center rounded-2xl bg-[#0A1734] border border-white/10 space-y-3">
                  <p className="font-display text-xl text-white">No matching phones found</p>
                  <p className="text-xs text-slate-400">
                    Try another brand filter or browse all latest releases available in the market.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => openMarketBrowser(selectedBrand, selectedCategory, searchTerm)}
                      className="px-4 py-2 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Browse Latest in Market
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBrand('All');
                        setSelectedCategory('All');
                        setSearchTerm('');
                      }}
                      className="px-4 py-2 rounded-xl bg-[#0E2046] border border-white/15 text-xs font-semibold text-white"
                    >
                      Reset Filters
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
                  {filteredPhones.map((phone) => {
                    const showCustomPrice =
                      settings.showPrices &&
                      phone.priceLabel &&
                      !phone.priceLabel.toLowerCase().includes('whatsapp');

                    return (
                      <article
                        key={phone.id}
                        className="group bg-[#0A1734] border border-white/10 hover:border-[#D4AF37]/45 rounded-2xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
                      >
                        {/* 4:3 Product Image Container */}
                        <div
                          onClick={() => setDetailPhone(phone)}
                          className="relative aspect-[4/3] bg-[#061024] overflow-hidden cursor-pointer"
                        >
                          <PhoneImage
                            imageUrl={phone.imageUrl}
                            mediaId={phone.mediaId}
                            alt={phone.name}
                            brand={phone.brand}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                          {phone.discountTag && (
                            <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#061024]/90 border border-[#D4AF37]/40 text-[11px] font-semibold text-[#F5D061]">
                              {phone.discountTag}
                            </div>
                          )}
                        </div>

                        {/* Card Body */}
                        <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                          <div>
                            <div className="text-xs text-slate-400 flex items-center gap-1.5 flex-wrap">
                              <span className="text-[#D4AF37] font-medium">{phone.brand}</span>
                              <span aria-hidden="true">·</span>
                              <span>{phone.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">{phone.storage}</span>
                            </div>

                            <h3
                              onClick={() => setDetailPhone(phone)}
                              className="font-display text-lg font-semibold text-white mt-1.5 cursor-pointer hover:text-[#F5D061] transition-colors"
                            >
                              {phone.name}
                            </h3>

                            <p className="text-xs text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                              {phone.description}
                            </p>
                          </div>

                          <div className="space-y-3 pt-3 border-t border-white/10">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-emerald-300 font-medium">
                                {phone.inStock ? 'Brand New Sealed · In Stock' : 'Check Store Stock'}
                              </span>
                              <span className="font-mono-num text-[#F5D061] font-semibold">
                                {showCustomPrice ? phone.priceLabel : 'Ask Live Price'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openAskPrice(phone)}
                                className="flex-1 py-2.5 px-3.5 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                Ask Price
                              </button>
                              <button
                                type="button"
                                onClick={() => handleInspectIn3D(phone)}
                                aria-label={`Inspect ${phone.name} in 3D`}
                                title="Inspect in 3D Studio"
                                className="py-2.5 px-3 rounded-xl bg-[#0E2046] border border-white/15 text-xs font-semibold text-slate-200 hover:text-[#F5D061] transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Box className="w-3.5 h-3.5" />
                                3D
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAddToBag(phone)}
                                aria-label={`Add ${phone.name} to bag`}
                                title="Add to Bag"
                                className="py-2.5 px-3 rounded-xl bg-[#0E2046] border border-white/15 text-xs font-semibold text-slate-200 hover:text-[#F5D061] transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <ShoppingBag className="w-3.5 h-3.5" />
                                Bag
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => openMarketBrowser(phone.brand, phone.category)}
                              className="w-full py-2 px-3 rounded-xl bg-[#08132B] border border-[#D4AF37]/25 text-[11px] font-semibold text-[#F5D061] hover:bg-[#102654] transition-colors inline-flex items-center justify-center gap-1.5"
                            >
                              <Sparkles className="w-3 h-3" />
                              Browse All Latest {phone.brand} ({phone.category})
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* VISIT STORE & DIRECT WHATSAPP CONCIERGE SECTION */}
            <section id="visit-store" className="max-w-7xl mx-auto px-4 sm:px-6 pb-16 pt-4">
              <div className="bg-[#0A1734] border border-[#D4AF37]/30 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
                <div className="lg:col-span-5 relative min-h-[280px] bg-[#061024]">
                  <img
                    src={STORE_SIGN_PHOTO}
                    alt="Garkuwa Phones Links Storefront Sign — 08164850194"
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#061024]/85 via-transparent to-transparent" />
                  <div className="absolute bottom-4 left-5 right-5">
                    <p className="text-xs font-semibold text-[#F5D061]">
                      Verified Physical Showroom
                    </p>
                    <p className="text-sm font-medium text-white">
                      Garkuwa Phones Links · Kano
                    </p>
                  </div>
                </div>

                <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-between gap-6">
                  <div className="space-y-3">
                    <p className="text-xs font-medium text-[#D4AF37]">
                      Visit Us or Confirm Live Prices
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                      Shop Number 13, Lukoro B Plaza, Farm Center Kano
                    </h2>
                    <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
                      Because smartphone market rates adjust daily, we verify today’s exact best store price with you directly on WhatsApp before you order or visit. All devices are 100% brand-new sealed in original boxes.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div className="p-4 rounded-xl bg-[#061024] border border-white/10 space-y-1.5">
                      <MapPin className="w-4 h-4 text-[#D4AF37]" />
                      <div className="text-slate-400">Store Address</div>
                      <div className="font-semibold text-white leading-snug">
                        {settings.address}
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-[#061024] border border-white/10 space-y-1.5">
                      <Phone className="w-4 h-4 text-[#D4AF37]" />
                      <div className="text-slate-400">WhatsApp & Call</div>
                      <div className="font-semibold text-[#F5D061] font-mono-num">
                        {settings.whatsappNumber}
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-[#061024] border border-white/10 space-y-1.5">
                      <Mail className="w-4 h-4 text-[#D4AF37]" />
                      <div className="text-slate-400">Email</div>
                      <div className="font-semibold text-white break-all">
                        {settings.email}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openAskPrice(null)}
                      className="px-6 py-3 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors inline-flex items-center gap-2"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Open WhatsApp Price Form
                    </button>
                    <a
                      href={`mailto:${settings.email}`}
                      className="px-5 py-3 rounded-xl bg-[#0E2046] border border-white/15 text-sm font-semibold text-white hover:bg-[#173066] transition-colors"
                    >
                      Email Store
                    </a>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-white/10 bg-[#040B1A] py-8 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div>
            <span className="font-display text-sm font-bold text-[#FF3B3B]">
              Garkuwa Phones Links
            </span>
            <span className="mx-2">·</span>
            <span>{settings.address}</span>
          </div>
          <div className="flex items-center gap-5">
            <a href={`mailto:${settings.email}`} className="hover:text-white transition-colors">
              {settings.email}
            </a>
            <button
              type="button"
              onClick={() => {
                setViewMode('admin');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-[#D4AF37] hover:underline"
            >
              Owner Admin
            </button>
          </div>
        </div>
      </footer>

      {/* Modals & Drawers */}
      <Suspense fallback={null}>
        {detailPhone && (
          <PhoneDetailModal
            phone={detailPhone}
            onClose={() => setDetailPhone(null)}
            onAskPrice={(p, color) => openAskPrice(p, color)}
            onAddToBag={(p, color) => handleAddToBag(p, color)}
            onInspect3D={handleInspectIn3D}
            onBrowseLatest={(p) => openMarketBrowser(p.brand, p.category)}
            settings={settings}
          />
        )}

        {marketOpen && (
          <MarketBrowserModal
            isOpen={marketOpen}
            initialBrand={marketBrand}
            initialCategory={marketCategory}
            initialQuery={marketQuery}
            onClose={() => setMarketOpen(false)}
            onAskWhatsappPrice={(generated) => openAskPrice(generated)}
          />
        )}

        {inquiryOpen && (
          <WhatsappInquiryModal
            isOpen={inquiryOpen}
            onClose={() => setInquiryOpen(false)}
            phones={catalogPhones}
            selectedPhone={inquiryPhone}
            initialPhoneWanted={inquiryInitialWanted}
            settings={settings}
            activePromos={activePromos}
          />
        )}

        {bagOpen && (
          <BagDrawer
            isOpen={bagOpen}
            onClose={() => setBagOpen(false)}
            items={bagItems}
            onUpdateQty={handleUpdateBagQty}
            onRemoveItem={handleRemoveBagItem}
            onCheckoutWhatsapp={openBagWhatsappCheckout}
            settings={settings}
            activePromos={activePromos}
          />
        )}
      </Suspense>

      {/* Shared WhatsApp Inquiry Photo Viewer (?photo=...) */}
      {(sharedPhotoLoading || sharedPhotoUrl) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
          role="dialog"
          aria-modal="true"
          aria-label="Customer Shared Phone Photo"
        >
          <div className="w-full max-w-lg bg-[#091632] border border-[#D4AF37]/40 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-[11px] text-[#D4AF37] font-medium">Garkuwa Phones Links</p>
                <h2 className="font-display text-lg font-semibold text-white">
                  Shared Phone Inquiry Picture
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSharedPhotoUrl(null);
                  setSharedPhotoLoading(false);
                  if (window.location.search) {
                    window.history.replaceState({}, '', window.location.pathname);
                  }
                }}
                aria-label="Close shared photo"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 flex flex-col items-center justify-center bg-[#061024] min-h-[260px]">
              {sharedPhotoLoading ? (
                <p className="text-xs text-slate-300">Loading customer phone picture...</p>
              ) : sharedPhotoUrl ? (
                <img
                  src={sharedPhotoUrl}
                  alt="Customer phone inquiry picture"
                  className="max-h-[65vh] w-auto rounded-xl border border-white/10 object-contain"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StorefrontApp />
    </ErrorBoundary>
  );
}

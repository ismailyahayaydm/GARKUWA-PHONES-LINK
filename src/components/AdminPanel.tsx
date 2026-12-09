import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import { User, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  Database,
  KeyRound,
  LogOut,
  MessageCircle,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Tag,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import {
  BOOTSTRAPPED_ADMIN_EMAILS,
  auth,
  db,
  googleProvider,
} from '../lib/firebase';
import {
  BUILTIN_GALLERY_PHOTOS,
  DEFAULT_STORE_SETTINGS,
  INITIAL_PHONES,
  INITIAL_PROMOTIONS,
} from '../data/initialCatalog';
import { lookupMarketPhoneDetails, safeReadJson } from '../lib/marketClient';
import {
  buildOwnerReplyWhatsappUrl,
  compressImageFile,
  fetchInquiryMediaDataUrl,
} from '../lib/whatsapp';
import {
  CustomerInquiry,
  Model3DPreset,
  PhoneBrand,
  PhoneCategory,
  PhoneItem,
  PromotionItem,
  StoreSettings,
} from '../types';
import { PhoneImage } from './PhoneImage';

interface AdminPanelProps {
  user: User | null;
  authReady: boolean;
  phones: PhoneItem[];
  hasCloudPhones: boolean;
  promotions: PromotionItem[];
  settings: StoreSettings;
  onStoreUpdated: (patch: {
    phones?: PhoneItem[];
    promotions?: PromotionItem[];
    settings?: StoreSettings;
  }) => void;
  onExitAdmin: () => void;
}

type AdminTab = 'inventory' | 'publish' | 'promotions' | 'inquiries' | 'settings';

const BRANDS: PhoneBrand[] = ['Samsung', 'Infinix', 'Redmi', 'Xiaomi', 'Tecno', 'Pixel', 'Other'];
const CATEGORIES: PhoneCategory[] = ['Flagship', 'Foldable', 'Mid-Range', 'Everyday Value'];
const PRESETS_3D: { value: Model3DPreset; label: string }[] = [
  { value: 'triple-cam', label: 'Samsung Vertical Triple Camera' },
  { value: 'pixel-visor', label: 'Google Pixel Horizontal Visor' },
  { value: 'foldable', label: 'Foldable Dual-Screen Hinge' },
  { value: 'flagship-bar', label: 'Pro Island (Infinix / Redmi / Tecno)' },
];

const ADMIN_SESSION_KEY = 'garkuwa_admin_session_v1';

function parseLeadDelivery(rawAddress: string): {
  deliveryLabel: 'Visit Shop to Collect' | 'Waybill Delivery' | 'General Inquiry';
  locationText: string;
} {
  const trimmed = (rawAddress || '').trim();
  if (trimmed.startsWith('[Visit Shop to Collect]')) {
    return {
      deliveryLabel: 'Visit Shop to Collect',
      locationText:
        trimmed.replace('[Visit Shop to Collect]', '').trim() ||
        'Shop 13, Lukoro B Plaza, Farm Center Kano',
    };
  }
  if (trimmed.startsWith('[Waybill]')) {
    return {
      deliveryLabel: 'Waybill Delivery',
      locationText: trimmed.replace('[Waybill]', '').trim() || 'Waybill destination pending',
    };
  }
  return {
    deliveryLabel: 'General Inquiry',
    locationText: trimmed || 'Not provided',
  };
}

function FirestoreInquiryPhoto({
  mediaId,
  customerName,
  onPreview,
}: {
  mediaId: string;
  customerName: string;
  onPreview: (url: string, label: string) => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    fetchInquiryMediaDataUrl(mediaId).then((dataUrl) => {
      if (active && dataUrl) setSrc(dataUrl);
    });
    return () => {
      active = false;
    };
  }, [mediaId]);

  if (!src) return null;
  return (
    <button
      type="button"
      onClick={() => onPreview(src, `Phone picture sent by ${customerName}`)}
      className="inline-flex items-center gap-2.5 p-2 rounded-lg bg-[#0C1A36] border border-white/10 hover:border-[#D4AF37]/45 transition-colors text-left"
    >
      <img
        src={src}
        alt={`Photo attached by ${customerName}`}
        className="w-14 h-14 rounded-md object-cover shrink-0"
      />
      <div>
        <div className="text-xs font-semibold text-[#F5D061]">View Customer Phone Photo</div>
        <div className="text-[11px] text-slate-400">Tap to enlarge</div>
      </div>
    </button>
  );
}

export function AdminPanel({
  user,
  authReady,
  phones,
  hasCloudPhones,
  promotions,
  settings,
  onStoreUpdated,
  onExitAdmin,
}: AdminPanelProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('inventory');

  // Simple Email + PIN session state
  const [pinToken, setPinToken] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ADMIN_SESSION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { token?: string };
        return parsed.token || '';
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [pinEmail, setPinEmail] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ADMIN_SESSION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { email?: string };
        return parsed.email || 'limamingyarakayanka@gmail.com';
      }
    } catch {
      // ignore
    }
    return 'limamingyarakayanka@gmail.com';
  });
  const [pinInput, setPinInput] = useState('0194');
  const [pinSessionValid, setPinSessionValid] = useState(false);
  const [signingInPin, setSigningInPin] = useState(false);

  // Google Auth admin check (optional cloud sync)
  const [isGoogleAdmin, setIsGoogleAdmin] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);

  const [statusNotice, setStatusNotice] = useState<string>('');
  const [errorNotice, setErrorNotice] = useState<string>('');

  // Inventory inline edits
  const [searchInv, setSearchInv] = useState('');
  const [priceEdits, setPriceEdits] = useState<Record<string, string>>({});
  const [discountEdits, setDiscountEdits] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Publish new / edit phone form
  const [editingPhoneId, setEditingPhoneId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState<PhoneBrand>('Samsung');
  const [category, setCategory] = useState<PhoneCategory>('Mid-Range');
  const [storage, setStorage] = useState('128GB');
  const [ram, setRam] = useState('6GB');
  const [battery, setBattery] = useState('5000mAh');
  const [colorsInput, setColorsInput] = useState('Obsidian Black, Royal Blue');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState(BUILTIN_GALLERY_PHOTOS[0].url);
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string>('');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [existingMediaId, setExistingMediaId] = useState<string>('');
  const [priceLabel, setPriceLabel] = useState('Ask Live Price on WhatsApp');
  const [discountTag, setDiscountTag] = useState('');
  const [inStock, setInStock] = useState(true);
  const [featured, setFeatured] = useState(false);
  const [model3dPreset, setModel3dPreset] = useState<Model3DPreset>('triple-cam');
  const [accentHex, setAccentHex] = useState('#1D4ED8');
  const [publishing, setPublishing] = useState(false);
  const [autoFillingMarket, setAutoFillingMarket] = useState(false);

  // Promotions state
  const [promoTitle, setPromoTitle] = useState('');
  const [promoDiscount, setPromoDiscount] = useState('');
  const [promoBrand, setPromoBrand] = useState('All Brands');
  const [promoCode, setPromoCode] = useState('');
  const [promoExpiresAt, setPromoExpiresAt] = useState('');
  const [promoMessage, setPromoMessage] = useState('');

  // Inquiries & Settings state
  const [inquiries, setInquiries] = useState<CustomerInquiry[]>([]);
  const [loadingInquiries, setLoadingInquiries] = useState(false);
  const [leadStatusFilter, setLeadStatusFilter] = useState<'All' | 'New' | 'Replied' | 'Completed'>('All');
  const [leadSearch, setLeadSearch] = useState('');
  const [leadQuoteEdits, setLeadQuoteEdits] = useState<Record<string, string>>({});
  const [confirmDeleteLeadId, setConfirmDeleteLeadId] = useState<string | null>(null);
  const [previewPhotoModal, setPreviewPhotoModal] = useState<{ url: string; label: string } | null>(null);

  const [storeAnnouncement, setStoreAnnouncement] = useState(settings.announcement);
  const [storeWhatsapp, setStoreWhatsapp] = useState(settings.whatsappNumber);
  const [storeShowPrices, setStoreShowPrices] = useState(settings.showPrices);
  const [newPinInput, setNewPinInput] = useState('');

  useEffect(() => {
    setStoreAnnouncement(settings.announcement);
    setStoreWhatsapp(settings.whatsappNumber);
    setStoreShowPrices(settings.showPrices);
  }, [settings]);

  // Verify stored PIN token on mount
  useEffect(() => {
    if (!pinToken) {
      setPinSessionValid(false);
      return;
    }
    fetch('/api/admin/verify', {
      headers: { Authorization: `Bearer ${pinToken}` },
    })
      .then((res) => {
        if (res.ok) {
          setPinSessionValid(true);
        } else {
          setPinSessionValid(false);
          setPinToken('');
          localStorage.removeItem(ADMIN_SESSION_KEY);
        }
      })
      .catch(() => setPinSessionValid(false));
  }, [pinToken]);

  // Optional Google Auth verification
  useEffect(() => {
    const checkRole = async () => {
      if (!authReady || !user) {
        setIsGoogleAdmin(false);
        return;
      }
      setCheckingRole(true);
      const email = user.email?.toLowerCase() ?? '';
      if (user.emailVerified && BOOTSTRAPPED_ADMIN_EMAILS.includes(email)) {
        setIsGoogleAdmin(true);
        setCheckingRole(false);
        return;
      }
      try {
        const snap = await getDocs(query(collection(db, 'admins'), limit(20)));
        const found = snap.docs.some((d) => d.id === user.uid);
        setIsGoogleAdmin(found && user.emailVerified);
      } catch {
        setIsGoogleAdmin(false);
      } finally {
        setCheckingRole(false);
      }
    };
    void checkRole();
  }, [user, authReady]);

  const isAuthenticated = pinSessionValid || isGoogleAdmin;
  const activeAdminEmail = pinSessionValid
    ? pinEmail
    : user?.email || 'limamingyarakayanka@gmail.com';

  const loadInquiries = async () => {
    if (!isAuthenticated) return;
    setLoadingInquiries(true);
    try {
      const merged: CustomerInquiry[] = [];
      if (pinToken) {
        const res = await fetch('/api/admin/inquiries', {
          headers: { Authorization: `Bearer ${pinToken}` },
        }).catch(() => null);
        if (res && res.ok) {
          const data = await safeReadJson<{ inquiries?: CustomerInquiry[] }>(res);
          if (data?.inquiries) {
            merged.push(...data.inquiries);
          }
        }
      }
      if (isGoogleAdmin) {
        const q = query(
          collection(db, 'inquiries'),
          orderBy('createdAt', 'desc'),
          limit(40),
        );
        const snap = await getDocs(q);
        for (const d of snap.docs) {
          const item = d.data() as CustomerInquiry;
          if (!merged.some((m) => m.id === item.id)) {
            merged.push(item);
          }
        }
      }
      setInquiries(merged);
    } catch {
      setErrorNotice('Could not refresh inquiries.');
    } finally {
      setLoadingInquiries(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      void loadInquiries();
    }
  }, [isAuthenticated, activeTab]);

  const flashNotice = (msg: string) => {
    setErrorNotice('');
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(''), 4000);
  };

  const handleSimplePinLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorNotice('');
    setSigningInPin(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: pinEmail.trim(), pin: pinInput.trim() }),
      });
      const data = await safeReadJson<{ token?: string; email?: string; error?: string }>(res);
      if (!data) {
        setErrorNotice(
          'Quick PIN server is unavailable on this static host. Tap "Sign in with Google Account" below instead.',
        );
        return;
      }
      if (!res.ok || !data.token) {
        setErrorNotice(data.error || 'Invalid email or PIN.');
        return;
      }
      setPinToken(data.token);
      setPinEmail(data.email || pinEmail.trim());
      setPinSessionValid(true);
      localStorage.setItem(
        ADMIN_SESSION_KEY,
        JSON.stringify({ token: data.token, email: data.email || pinEmail.trim() }),
      );
      flashNotice(`Signed in smoothly as ${data.email || pinEmail.trim()}.`);
    } catch {
      setErrorNotice('Connection error while signing in. Please try again.');
    } finally {
      setSigningInPin(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorNotice('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorNotice(
        err instanceof Error
          ? err.message
          : 'Google popup blocked. Use the Simple Owner PIN sign-in above instead!',
      );
    }
  };

  const handleSignOut = async () => {
    setPinToken('');
    setPinSessionValid(false);
    localStorage.removeItem(ADMIN_SESSION_KEY);
    if (user) {
      await signOut(auth).catch(() => undefined);
    }
  };

  const handleSeedCloudCatalog = async () => {
    if (!isGoogleAdmin) return;
    setBusyId('seed');
    setErrorNotice('');
    try {
      const batch = writeBatch(db);
      for (const phone of INITIAL_PHONES) {
        batch.set(doc(db, 'phones', phone.id), {
          ...phone,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const promo of INITIAL_PROMOTIONS) {
        batch.set(doc(db, 'promotions', promo.id), {
          ...promo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'settings', 'store'), {
        ...DEFAULT_STORE_SETTINGS,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      flashNotice('Synced all 15 brand-new phones to Firebase Cloud.');
    } catch {
      setErrorNotice('Could not sync to Firebase Cloud. Changes remain live in Store Server.');
    } finally {
      setBusyId(null);
    }
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorNotice('');
    try {
      const compressed = await compressImageFile(file);
      setUploadedDataUrl(compressed);
      setUploadedFileName(file.name.slice(0, 110));
      flashNotice('Photo optimized and ready to publish.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Image upload failed.');
    }
  };

  const resetPhoneForm = () => {
    setEditingPhoneId(null);
    setName('');
    setBrand('Samsung');
    setCategory('Mid-Range');
    setStorage('128GB');
    setRam('6GB');
    setBattery('5000mAh');
    setColorsInput('Obsidian Black, Royal Blue');
    setDescription('');
    setImageUrl(BUILTIN_GALLERY_PHOTOS[0].url);
    setUploadedDataUrl('');
    setUploadedFileName('');
    setExistingMediaId('');
    setPriceLabel('Ask Live Price on WhatsApp');
    setDiscountTag('');
    setInStock(true);
    setFeatured(false);
    setModel3dPreset('triple-cam');
    setAccentHex('#1D4ED8');
  };

  const startEditPhone = (p: PhoneItem) => {
    setEditingPhoneId(p.id);
    setName(p.name);
    setBrand(p.brand);
    setCategory(p.category);
    setStorage(p.storage);
    setRam(p.ram);
    setBattery(p.battery);
    setColorsInput(p.colors.join(', '));
    setDescription(p.description);
    setImageUrl(p.imageUrl);
    setExistingMediaId(p.mediaId || '');
    setUploadedDataUrl('');
    setUploadedFileName('');
    setPriceLabel(p.priceLabel || 'Ask Live Price on WhatsApp');
    setDiscountTag(p.discountTag || '');
    setInStock(p.inStock);
    setFeatured(p.featured);
    setModel3dPreset(p.model3dPreset);
    setAccentHex(p.accentHex || '#1D4ED8');
    setActiveTab('publish');
  };

  const handleAutoFillFromMarket = async () => {
    const modelTrim = name.trim();
    if (!modelTrim) {
      setErrorNotice('Enter a phone model name first (e.g. Samsung Galaxy S25 Ultra or Tecno Camon 40).');
      return;
    }
    setErrorNotice('');
    setStatusNotice('');
    setAutoFillingMarket(true);
    try {
      const p = await lookupMarketPhoneDetails({
        modelName: modelTrim,
        brand,
        category,
      });
      setName(p.name);
      setBrand(p.brand);
      setCategory(p.category);
      setStorage(p.storage);
      setRam(p.ram);
      setBattery(p.battery);
      setColorsInput(p.colors.join(', '));
      setDescription(`${p.description} Display: ${p.display}. Camera: ${p.camera}.`);
      setImageUrl(p.imageUrl);
      setUploadedDataUrl('');
      setUploadedFileName('');
      setExistingMediaId('');
      setModel3dPreset(p.model3dPreset);
      setAccentHex(p.accentHex);
      if (!discountTag) {
        setDiscountTag(`${p.releaseYear} Edition`);
      }
      setStatusNotice(`Loaded real device picture & specs for ${p.name}. Review and click Publish!`);
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'Unable to auto-fill phone specs and photo.',
      );
    } finally {
      setAutoFillingMarket(false);
    }
  };

  const handlePublishPhone = async (e: FormEvent) => {
    e.preventDefault();
    setErrorNotice('');
    setPublishing(true);

    const phoneId =
      editingPhoneId ||
      `phone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const parsedColors = colorsInput
      .split(',')
      .map((c) => c.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 6);

    const safeColors = parsedColors.length > 0 ? parsedColors : ['Standard'];
    const payload = {
      id: phoneId,
      name: name.trim().slice(0, 120),
      brand,
      category,
      condition: 'Brand New Sealed' as const,
      storage: storage.trim().slice(0, 40) || '128GB',
      ram: ram.trim().slice(0, 30) || '6GB',
      battery: battery.trim().slice(0, 40) || '5000mAh',
      colors: safeColors,
      description:
        description.trim().slice(0, 600) ||
        `Brand-new sealed ${name.trim()} available at Garkuwa Phones Links, Farm Center Kano.`,
      imageUrl: imageUrl.trim().slice(0, 500),
      mediaId: existingMediaId,
      priceLabel: priceLabel.trim().slice(0, 80) || 'Ask Live Price on WhatsApp',
      discountTag: discountTag.trim().slice(0, 60),
      inStock,
      featured,
      model3dPreset,
      accentHex: /^#[0-9a-fA-F]{6}$/.test(accentHex) ? accentHex : '#1D4ED8',
    };

    try {
      if (pinToken) {
        const res = await fetch('/api/admin/phones', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pinToken}`,
          },
          body: JSON.stringify({
            ...payload,
            ...(uploadedDataUrl ? { uploadedDataUrl } : {}),
          }),
        }).catch(() => null);

        if (res) {
          const data = await safeReadJson<{ phones?: PhoneItem[]; error?: string }>(res);
          if (!res.ok) {
            if (!isGoogleAdmin) {
              throw new Error(data?.error || 'Failed to publish phone.');
            }
          } else if (data?.phones) {
            onStoreUpdated({ phones: data.phones });
          }
        }
      }

      if (isGoogleAdmin) {
        let mediaIdToSave = existingMediaId;
        if (uploadedDataUrl) {
          const newMediaId = `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          await setDoc(doc(db, 'media', newMediaId), {
            id: newMediaId,
            dataUrl: uploadedDataUrl,
            fileName: uploadedFileName || 'phone-photo.jpg',
            createdAt: serverTimestamp(),
          });
          mediaIdToSave = newMediaId;
        }
        const cloudPayload = {
          ...payload,
          imageUrl: mediaIdToSave ? '' : payload.imageUrl,
          mediaId: mediaIdToSave,
        };
        if (editingPhoneId && hasCloudPhones) {
          await updateDoc(doc(db, 'phones', phoneId), {
            ...cloudPayload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'phones', phoneId), {
            ...cloudPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      flashNotice(
        editingPhoneId
          ? `Updated "${payload.name}" in real time.`
          : `Published "${payload.name}" live to the storefront.`,
      );
      resetPhoneForm();
      setActiveTab('inventory');
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'Unable to publish phone changes.',
      );
    } finally {
      setPublishing(false);
    }
  };

  const handleQuickUpdatePhone = async (phone: PhoneItem) => {
    setBusyId(phone.id);
    const nextPrice =
      (priceEdits[phone.id] ?? phone.priceLabel).trim().slice(0, 80) ||
      'Ask Live Price on WhatsApp';
    const nextDiscount = (discountEdits[phone.id] ?? phone.discountTag).trim().slice(0, 60);

    try {
      if (pinToken) {
        const res = await fetch(`/api/admin/phones/${encodeURIComponent(phone.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pinToken}`,
          },
          body: JSON.stringify({
            priceLabel: nextPrice,
            discountTag: nextDiscount,
          }),
        }).catch(() => null);
        if (res?.ok) {
          const data = await safeReadJson<{ phones?: PhoneItem[] }>(res);
          if (data?.phones) onStoreUpdated({ phones: data.phones });
        }
      }

      if (isGoogleAdmin) {
        if (!hasCloudPhones) {
          const batch = writeBatch(db);
          for (const item of INITIAL_PHONES) {
            batch.set(doc(db, 'phones', item.id), {
              ...item,
              priceLabel: item.id === phone.id ? nextPrice : item.priceLabel,
              discountTag: item.id === phone.id ? nextDiscount : item.discountTag,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } else {
          await updateDoc(doc(db, 'phones', phone.id), {
            priceLabel: nextPrice,
            discountTag: nextDiscount,
            updatedAt: serverTimestamp(),
          });
        }
      }

      flashNotice(`Live price updated for ${phone.name}.`);
    } catch {
      setErrorNotice('Could not update price.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStock = async (phone: PhoneItem) => {
    setBusyId(phone.id);
    const nextInStock = !phone.inStock;
    try {
      if (pinToken) {
        const res = await fetch(`/api/admin/phones/${encodeURIComponent(phone.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pinToken}`,
          },
          body: JSON.stringify({ inStock: nextInStock }),
        }).catch(() => null);
        if (res?.ok) {
          const data = await safeReadJson<{ phones?: PhoneItem[] }>(res);
          if (data?.phones) onStoreUpdated({ phones: data.phones });
        }
      }

      if (isGoogleAdmin) {
        if (!hasCloudPhones) {
          const batch = writeBatch(db);
          for (const item of INITIAL_PHONES) {
            batch.set(doc(db, 'phones', item.id), {
              ...item,
              inStock: item.id === phone.id ? nextInStock : item.inStock,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } else {
          await updateDoc(doc(db, 'phones', phone.id), {
            inStock: nextInStock,
            updatedAt: serverTimestamp(),
          });
        }
      }

      flashNotice(`${phone.name} marked as ${nextInStock ? 'In Stock' : 'Unavailable'}.`);
    } catch {
      setErrorNotice('Could not update stock status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePhone = async (phone: PhoneItem) => {
    setBusyId(phone.id);
    try {
      if (pinToken) {
        const res = await fetch(`/api/admin/phones/${encodeURIComponent(phone.id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${pinToken}` },
        }).catch(() => null);
        if (res?.ok) {
          const data = await safeReadJson<{ phones?: PhoneItem[] }>(res);
          if (data?.phones) onStoreUpdated({ phones: data.phones });
        }
      }

      if (isGoogleAdmin) {
        if (!hasCloudPhones) {
          const batch = writeBatch(db);
          for (const item of INITIAL_PHONES) {
            if (item.id !== phone.id) {
              batch.set(doc(db, 'phones', item.id), {
                ...item,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
          await batch.commit();
        } else {
          await deleteDoc(doc(db, 'phones', phone.id));
          if (phone.mediaId) {
            await deleteDoc(doc(db, 'media', phone.mediaId)).catch(() => undefined);
          }
        }
      }

      setConfirmDeleteId(null);
      flashNotice(`Removed "${phone.name}" from store inventory.`);
    } catch {
      setErrorNotice('Could not delete phone.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreatePromo = async (e: FormEvent) => {
    e.preventDefault();
    const promoId = `promo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const payload = {
      title: promoTitle.trim().slice(0, 100),
      discountText: promoDiscount.trim().slice(0, 40),
      brand: promoBrand,
      code: promoCode.trim().toUpperCase().slice(0, 30),
      expiresAt: promoExpiresAt.trim().slice(0, 20),
      message: promoMessage.trim().slice(0, 300),
    };

    try {
      if (pinToken) {
        const res = await fetch('/api/admin/promotions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pinToken}`,
          },
          body: JSON.stringify(payload),
        }).catch(() => null);
        if (res?.ok) {
          const data = await safeReadJson<{ promotions?: PromotionItem[] }>(res);
          if (data?.promotions) onStoreUpdated({ promotions: data.promotions });
        }
      }

      if (isGoogleAdmin) {
        await setDoc(doc(db, 'promotions', promoId), {
          id: promoId,
          ...payload,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      setPromoTitle('');
      setPromoDiscount('');
      setPromoCode('');
      setPromoExpiresAt('');
      setPromoMessage('');
      flashNotice('Promotion published live to storefront visitors.');
    } catch {
      setErrorNotice('Could not publish promotion.');
    }
  };

  const handleTogglePromo = async (promo: PromotionItem) => {
    try {
      if (pinToken) {
        const res = await fetch(`/api/admin/promotions/${encodeURIComponent(promo.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pinToken}`,
          },
          body: JSON.stringify({ active: !promo.active }),
        }).catch(() => null);
        if (res?.ok) {
          const data = await safeReadJson<{ promotions?: PromotionItem[] }>(res);
          if (data?.promotions) onStoreUpdated({ promotions: data.promotions });
        }
      }

      if (isGoogleAdmin) {
        await setDoc(doc(db, 'promotions', promo.id), {
          id: promo.id,
          title: promo.title,
          message: promo.message,
          discountText: promo.discountText,
          brand: promo.brand,
          code: promo.code,
          active: !promo.active,
          expiresAt: promo.expiresAt || '',
          createdAt: promo.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      flashNotice(`Promotion "${promo.title}" ${!promo.active ? 'activated' : 'paused'}.`);
    } catch {
      setErrorNotice('Could not update promotion status.');
    }
  };

  const handleDeletePromo = async (promoId: string) => {
    try {
      if (pinToken) {
        const res = await fetch(`/api/admin/promotions/${encodeURIComponent(promoId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${pinToken}` },
        }).catch(() => null);
        if (res?.ok) {
          const data = await safeReadJson<{ promotions?: PromotionItem[] }>(res);
          if (data?.promotions) onStoreUpdated({ promotions: data.promotions });
        }
      }

      if (isGoogleAdmin) {
        await deleteDoc(doc(db, 'promotions', promoId));
      }
      flashNotice('Promotion deleted.');
    } catch {
      setErrorNotice('Could not delete promotion.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    const updatedSettings: StoreSettings = {
      storeName: settings.storeName,
      whatsappNumber: storeWhatsapp.trim().slice(0, 30) || '+234 816 485 0194',
      address: settings.address,
      email: settings.email,
      announcement: storeAnnouncement.trim().slice(0, 200),
      showPrices: storeShowPrices,
    };

    try {
      if (pinToken) {
        const res = await fetch('/api/admin/settings', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pinToken}`,
          },
          body: JSON.stringify({
            ...updatedSettings,
            ...(newPinInput.trim().length >= 4 ? { newPin: newPinInput.trim() } : {}),
          }),
        }).catch(() => null);
        if (res?.ok) {
          const data = await safeReadJson<{ settings?: StoreSettings }>(res);
          if (data?.settings) onStoreUpdated({ settings: data.settings });
        }
      }

      if (isGoogleAdmin) {
        await setDoc(doc(db, 'settings', 'store'), {
          ...updatedSettings,
          updatedAt: serverTimestamp(),
        });
      }

      setNewPinInput('');
      flashNotice('Storefront settings saved in real time.');
    } catch {
      setErrorNotice('Could not save store settings.');
    }
  };

  const handleUpdateInquiryStatus = async (
    inqId: string,
    status: 'New' | 'Replied' | 'Completed',
  ) => {
    try {
      if (pinToken) {
        await fetch(`/api/admin/inquiries/${encodeURIComponent(inqId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pinToken}`,
          },
          body: JSON.stringify({ status }),
        });
      }
      if (isGoogleAdmin) {
        await updateDoc(doc(db, 'inquiries', inqId), {
          status,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
      setInquiries((prev) =>
        prev.map((item) => (item.id === inqId ? { ...item, status } : item)),
      );
    } catch {
      setErrorNotice('Could not update inquiry status.');
    }
  };

  const handleDeleteInquiry = async (inqId: string) => {
    try {
      if (pinToken) {
        await fetch(`/api/admin/inquiries/${encodeURIComponent(inqId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${pinToken}` },
        });
      }
      if (isGoogleAdmin) {
        await deleteDoc(doc(db, 'inquiries', inqId)).catch(() => undefined);
      }
      setInquiries((prev) => prev.filter((item) => item.id !== inqId));
      setConfirmDeleteLeadId(null);
      flashNotice('Customer lead removed.');
    } catch {
      setErrorNotice('Could not remove customer lead.');
    }
  };

  const filteredInquiries = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return inquiries.filter((inq) => {
      if (leadStatusFilter !== 'All' && inq.status !== leadStatusFilter) return false;
      if (q) {
        const hay = `${inq.customerName} ${inq.customerAddress} ${inq.phoneWanted} ${inq.question}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inquiries, leadStatusFilter, leadSearch]);

  const leadCounts = useMemo(() => {
    return {
      All: inquiries.length,
      New: inquiries.filter((i) => i.status === 'New').length,
      Replied: inquiries.filter((i) => i.status === 'Replied').length,
      Completed: inquiries.filter((i) => i.status === 'Completed').length,
    };
  }, [inquiries]);

  const filteredPhones = useMemo(() => {
    const q = searchInv.trim().toLowerCase();
    if (!q) return phones;
    return phones.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.storage.toLowerCase().includes(q),
    );
  }, [phones, searchInv]);

  if (!authReady && !pinToken) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-20 text-center">
        <p className="text-sm text-slate-300">Loading owner console...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <section className="max-w-lg mx-auto px-6 py-12">
        <div className="bg-[#0C1A36] border border-[#D4AF37]/30 rounded-2xl p-7 sm:p-8 space-y-6 shadow-2xl">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center">
              <KeyRound className="w-6 h-6 text-[#D4AF37]" />
            </div>
            <h1 className="font-display text-2xl font-semibold text-white">
              Simple Owner Sign-In
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              Enter your owner email and 4-digit PIN below — no popup headaches.
            </p>
          </div>

          {errorNotice && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/30 text-xs text-red-200">
              {errorNotice}
            </div>
          )}

          <form onSubmit={handleSimplePinLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Owner / Developer Email
              </label>
              <input
                type="email"
                required
                value={pinEmail}
                onChange={(e) => setPinEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {BOOTSTRAPPED_ADMIN_EMAILS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setPinEmail(em)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      pinEmail.toLowerCase() === em
                        ? 'bg-[#D4AF37]/20 text-[#F5D061] border border-[#D4AF37]/40'
                        : 'bg-[#061024] text-slate-400 hover:text-white border border-white/10'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Owner PIN
                </label>
                <span className="text-[11px] text-[#D4AF37] font-mono-num">
                  Default PIN: 0194
                </span>
              </div>
              <input
                type="password"
                required
                inputMode="numeric"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Enter PIN (default 0194)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white font-mono-num tracking-widest focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <button
              type="submit"
              disabled={signingInPin}
              className="w-full py-3 px-5 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors disabled:opacity-60"
            >
              {signingInPin ? 'Signing In...' : 'Sign In to Admin Panel'}
            </button>
          </form>

          <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
            <button
              type="button"
              disabled={checkingRole}
              onClick={handleGoogleSignIn}
              className="text-xs font-medium text-slate-300 hover:text-[#F5D061] transition-colors inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
              Or sign in with Google Account
            </button>

            <button
              type="button"
              onClick={onExitAdmin}
              className="text-xs font-medium text-slate-400 hover:text-white transition-colors"
            >
              Return to Storefront
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-white/10">
        <div>
          <p className="text-xs text-[#D4AF37] font-medium">
            Owner Console · {activeAdminEmail}
          </p>
          <h1 className="font-display text-3xl font-semibold text-white mt-1">
            Garkuwa Inventory & Promotions Studio
          </h1>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={onExitAdmin}
            className="px-4 py-2 rounded-xl bg-[#0E2046] border border-white/15 text-xs font-semibold text-white hover:bg-[#173066] transition-colors"
          >
            View Live Storefront
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-medium text-slate-300 hover:text-white flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Optional Google Cloud Sync Banner if signed in with Google */}
      {isGoogleAdmin && !hasCloudPhones && (
        <div className="p-5 rounded-2xl bg-[#0F234B] border border-[#D4AF37]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <Database className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Sync Starter Catalog to Firebase Cloud
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Optional: mirror your catalog into Firestore for multi-region cloud backup.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busyId === 'seed'}
            onClick={handleSeedCloudCatalog}
            className="px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] transition-colors whitespace-nowrap shrink-0"
          >
            {busyId === 'seed' ? 'Syncing...' : 'Sync to Firebase Cloud'}
          </button>
        </div>
      )}

      {statusNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-medium text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          {statusNotice}
        </div>
      )}

      {errorNotice && (
        <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-400/35 text-xs font-medium text-red-200">
          {errorNotice}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'inventory' as AdminTab, label: `Manage Inventory (${phones.length})`, icon: Package },
          { id: 'publish' as AdminTab, label: editingPhoneId ? 'Edit Phone' : 'Upload & Publish Phone', icon: Plus },
          { id: 'promotions' as AdminTab, label: `Discounts & Promos (${promotions.length})`, icon: Tag },
          {
            id: 'inquiries' as AdminTab,
            label:
              leadCounts.New > 0
                ? `Customer WhatsApp Leads (${leadCounts.New} New)`
                : `Customer WhatsApp Leads (${inquiries.length})`,
            icon: MessageCircle,
          },
          { id: 'settings' as AdminTab, label: 'Store Settings', icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#D4AF37] text-[#061024]'
                  : 'bg-[#0C1A36] text-slate-300 border border-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: INVENTORY */}
      {activeTab === 'inventory' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInv}
                onChange={(e) => setSearchInv(e.target.value)}
                placeholder="Browse phones by model, brand, or storage..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0C1A36] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                resetPhoneForm();
                setActiveTab('publish');
              }}
              className="px-4 py-2.5 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add New Phone
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {filteredPhones.map((phone) => (
              <div
                key={phone.id}
                className="p-4 rounded-2xl bg-[#0C1A36] border border-white/10 flex flex-col lg:flex-row lg:items-center gap-4"
              >
                <div className="flex items-center gap-4 flex-1 min-w-0">
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#061024] shrink-0">
                    <PhoneImage
                      imageUrl={phone.imageUrl}
                      mediaId={phone.mediaId}
                      alt={phone.name}
                      brand={phone.brand}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs text-[#D4AF37] font-medium">
                      {phone.brand} · {phone.category} · {phone.storage}
                    </div>
                    <h3 className="text-base font-semibold text-white truncate">
                      {phone.name}
                    </h3>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {phone.inStock ? 'Available in Store' : 'Unavailable in Market'}
                    </div>
                  </div>
                </div>

                {/* Real-time Price & Discount Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 lg:w-[380px]">
                  <input
                    type="text"
                    maxLength={80}
                    aria-label={`Live price label for ${phone.name}`}
                    value={priceEdits[phone.id] ?? phone.priceLabel}
                    onChange={(e) =>
                      setPriceEdits((prev) => ({ ...prev, [phone.id]: e.target.value }))
                    }
                    placeholder="Price or Ask on WhatsApp"
                    className="px-3 py-2 rounded-lg bg-[#061024] border border-white/15 text-xs text-white font-mono-num focus:outline-none focus:border-[#D4AF37]"
                  />
                  <input
                    type="text"
                    maxLength={60}
                    aria-label={`Discount tag for ${phone.name}`}
                    value={discountEdits[phone.id] ?? phone.discountTag}
                    onChange={(e) =>
                      setDiscountEdits((prev) => ({ ...prev, [phone.id]: e.target.value }))
                    }
                    placeholder="Promo label (e.g. 10% Off)"
                    className="px-3 py-2 rounded-lg bg-[#061024] border border-white/15 text-xs text-[#F5D061] focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={busyId === phone.id}
                    onClick={() => handleQuickUpdatePhone(phone)}
                    className="px-3 py-2 rounded-lg bg-[#D4AF37] text-[#061024] text-xs font-bold hover:bg-[#E5C158] transition-colors whitespace-nowrap"
                  >
                    Update Price
                  </button>
                  <button
                    type="button"
                    disabled={busyId === phone.id}
                    onClick={() => handleToggleStock(phone)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                      phone.inStock
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : 'bg-slate-700/40 border-white/15 text-slate-300'
                    }`}
                  >
                    {phone.inStock ? 'In Stock' : 'Out of Stock'}
                  </button>
                  <button
                    type="button"
                    onClick={() => startEditPhone(phone)}
                    className="px-3 py-2 rounded-lg bg-[#0E2046] text-xs font-medium text-white hover:bg-[#173066] transition-colors"
                  >
                    Edit
                  </button>

                  {confirmDeleteId === phone.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === phone.id}
                        onClick={() => handleDeletePhone(phone)}
                        className="px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-500"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-2 rounded-lg bg-white/10 text-xs text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(phone.id)}
                      aria-label={`Delete ${phone.name}`}
                      className="p-2 rounded-lg bg-red-500/10 text-red-300 hover:bg-red-500/20 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: UPLOAD & PUBLISH PHONE */}
      {activeTab === 'publish' && (
        <form
          onSubmit={handlePublishPhone}
          className="bg-[#0C1A36] border border-white/10 rounded-2xl p-6 md:p-8 space-y-6"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold text-white">
              {editingPhoneId ? `Editing: ${name}` : 'Upload Image & Publish Brand-New Phone'}
            </h2>
            {editingPhoneId && (
              <button
                type="button"
                onClick={resetPhoneForm}
                className="text-xs text-[#D4AF37] hover:underline"
              >
                Switch to New Phone
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Phone Model Name
                  </label>
                  <button
                    type="button"
                    disabled={autoFillingMarket}
                    onClick={() => void handleAutoFillFromMarket()}
                    className="px-2.5 py-1 rounded-lg bg-[#102654] border border-[#D4AF37]/40 text-[11px] font-semibold text-[#F5D061] hover:bg-[#173470] disabled:opacity-60 inline-flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" />
                    {autoFillingMarket ? 'Loading Photo & Specs...' : 'Auto-Fill Picture & Specs'}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Samsung Galaxy S25 Ultra or Tecno Camon 40"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Brand</label>
                  <select
                    value={brand}
                    onChange={(e) => setBrand(e.target.value as PhoneBrand)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  >
                    {BRANDS.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PhoneCategory)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Storage</label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={storage}
                    onChange={(e) => setStorage(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">RAM</label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    value={ram}
                    onChange={(e) => setRam(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Battery</label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={battery}
                    onChange={(e) => setBattery(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Available Colors (comma-separated)
                </label>
                <input
                  type="text"
                  required
                  value={colorsInput}
                  onChange={(e) => setColorsInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Price Label (or WhatsApp prompt)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={priceLabel}
                    onChange={(e) => setPriceLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Promo / Highlight Tag
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={discountTag}
                    onChange={(e) => setDiscountTag(e.target.value)}
                    placeholder="e.g. New Arrival"
                    className="w-full px-3 py-2 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Description
                </label>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe specs, sealed box contents, and warranty..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>

            {/* Image Upload & 3D Configuration */}
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#061024] border border-dashed border-[#D4AF37]/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F5D061]">
                    Upload Phone Photo from Device
                  </span>
                  <Upload className="w-4 h-4 text-[#D4AF37]" />
                </div>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="block w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#D4AF37] file:text-[#061024] hover:file:bg-[#E5C158] cursor-pointer"
                />
                {uploadedDataUrl && (
                  <div className="relative h-44 rounded-lg overflow-hidden border border-white/10">
                    <img
                      src={uploadedDataUrl}
                      alt="Upload preview"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setUploadedDataUrl('');
                        setUploadedFileName('');
                      }}
                      className="absolute top-2 right-2 px-2.5 py-1 rounded-md bg-black/75 text-xs text-white"
                    >
                      Clear Upload
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Or Pick from Store Photo Gallery
                </label>
                <select
                  value={imageUrl}
                  onChange={(e) => {
                    setImageUrl(e.target.value);
                    setUploadedDataUrl('');
                    setExistingMediaId('');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                >
                  {BUILTIN_GALLERY_PHOTOS.map((photo) => (
                    <option key={photo.url} value={photo.url}>
                      {photo.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    3D Model Silhouette
                  </label>
                  <select
                    value={model3dPreset}
                    onChange={(e) => setModel3dPreset(e.target.value as Model3DPreset)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  >
                    {PRESETS_3D.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    3D Finish Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={accentHex}
                      onChange={(e) => setAccentHex(e.target.value)}
                      className="h-10 w-14 rounded-lg bg-transparent border border-white/15 cursor-pointer"
                    />
                    <span className="text-xs font-mono-num text-slate-300">{accentHex}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-6 pt-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inStock}
                    onChange={(e) => setInStock(e.target.checked)}
                    className="accent-[#D4AF37] w-4 h-4"
                  />
                  In Stock (Available)
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                    className="accent-[#D4AF37] w-4 h-4"
                  />
                  Feature at Top
                </label>
              </div>

              <button
                type="submit"
                disabled={publishing}
                className="w-full py-3.5 px-5 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors disabled:opacity-60"
              >
                {publishing
                  ? 'Publishing to Storefront...'
                  : editingPhoneId
                  ? 'Save Changes Live'
                  : 'Publish Phone to Storefront'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 3: PROMOTIONS & DISCOUNTS */}
      {activeTab === 'promotions' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleCreatePromo}
            className="bg-[#0C1A36] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-[#F5D061]">
              <Sparkles className="w-4 h-4" />
              <h2 className="font-display text-lg font-semibold text-white">
                Send New Discount or Promotion
              </h2>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Promotion Title
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={promoTitle}
                onChange={(e) => setPromoTitle(e.target.value)}
                placeholder="e.g. Friday Kano Flagship Deal"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Discount Label
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={promoDiscount}
                  onChange={(e) => setPromoDiscount(e.target.value)}
                  placeholder="e.g. 10% Off"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Brand Scope
                </label>
                <select
                  value={promoBrand}
                  onChange={(e) => setPromoBrand(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                >
                  <option value="All Brands">All Brands</option>
                  {BRANDS.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Promo Code
                </label>
                <input
                  type="text"
                  maxLength={30}
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder="KANO10"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white font-mono-num focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Expired Date (Optional)
                </label>
                <input
                  type="date"
                  value={promoExpiresAt}
                  onChange={(e) => setPromoExpiresAt(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white font-mono-num focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Offer Details
              </label>
              <textarea
                required
                rows={3}
                maxLength={300}
                value={promoMessage}
                onChange={(e) => setPromoMessage(e.target.value)}
                placeholder="Mention this promo when checking price on WhatsApp..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3 px-5 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors"
            >
              Publish Promotion Live
            </button>
          </form>

          <div className="space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">
              Active & Saved Campaigns
            </h2>
            {promotions.map((promo) => {
              const todayStr = new Date().toISOString().slice(0, 10);
              const isExpired = Boolean(promo.expiresAt && promo.expiresAt < todayStr);

              return (
                <div
                  key={promo.id}
                  className="p-4 rounded-2xl bg-[#0C1A36] border border-white/10 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-[#D4AF37] font-medium">
                        {promo.discountText} · {promo.brand} {promo.code ? `· Code ${promo.code}` : ''}
                      </div>
                      <h3 className="text-base font-semibold text-white mt-0.5">{promo.title}</h3>
                      <div className="text-[11px] mt-1 font-mono-num">
                        {promo.expiresAt ? (
                          <span className={isExpired ? 'text-red-300' : 'text-slate-300'}>
                            {isExpired
                              ? `Expired on ${promo.expiresAt}`
                              : `Expires: ${promo.expiresAt}`}
                          </span>
                        ) : (
                          <span className="text-slate-400">No expiry date</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleTogglePromo(promo)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                          promo.active && !isExpired
                            ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                            : 'bg-white/5 text-slate-400 border border-white/10'
                        }`}
                      >
                        {isExpired ? 'Expired' : promo.active ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePromo(promo.id)}
                        aria-label="Delete promotion"
                        className="p-1.5 rounded-lg text-red-300 hover:bg-red-500/15"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{promo.message}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: CUSTOMER WHATSAPP LEADS */}
      {activeTab === 'inquiries' && (
        <div className="space-y-5">
          {/* Lead Controls & Filter Bar */}
          <div className="bg-[#0C1A36] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Customer WhatsApp Leads
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Review customer price requests, view attached phone photos, quote live prices, and reply directly on WhatsApp.
                </p>
              </div>
              <button
                type="button"
                onClick={loadInquiries}
                disabled={loadingInquiries}
                className="px-4 py-2 rounded-xl bg-[#061024] border border-[#D4AF37]/35 text-xs font-semibold text-[#F5D061] hover:bg-[#102247] transition-colors inline-flex items-center gap-1.5 w-fit shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingInquiries ? 'animate-spin' : ''}`} />
                {loadingInquiries ? 'Refreshing...' : 'Refresh Leads'}
              </button>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {(['All', 'New', 'Replied', 'Completed'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setLeadStatusFilter(status)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      leadStatusFilter === status
                        ? 'bg-[#D4AF37] text-[#061024]'
                        : 'bg-[#061024] border border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {status} ({leadCounts[status]})
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={leadSearch}
                  onChange={(e) => setLeadSearch(e.target.value)}
                  placeholder="Search customer, model, or area..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#061024] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>
          </div>

          {/* Lead Cards List */}
          {loadingInquiries ? (
            <div className="p-10 rounded-2xl bg-[#0C1A36] border border-white/10 text-center">
              <p className="text-xs text-slate-300">Loading customer WhatsApp leads...</p>
            </div>
          ) : filteredInquiries.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[#0C1A36] border border-white/10 text-center space-y-2">
              <p className="font-display text-lg text-white">No matching customer leads</p>
              <p className="text-xs text-slate-400">
                {inquiries.length === 0
                  ? 'When customers submit the Ask Price WhatsApp form on your store, their details and photos appear here.'
                  : 'Try selecting All leads or clearing your search filter.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredInquiries.map((inq) => {
                const photoMatch = inq.question.match(/\[PhotoRef:(inq_m_[a-zA-Z0-9_]+)\]/);
                const cleanQuestion = inq.question
                  .replace(/\s*\[PhotoRef:inq_m_[a-zA-Z0-9_]+\]/g, '')
                  .trim();
                const { deliveryLabel, locationText } = parseLeadDelivery(inq.customerAddress);
                const quoteText = leadQuoteEdits[inq.id] ?? '';

                return (
                  <div
                    key={inq.id}
                    className="p-5 rounded-2xl bg-[#0C1A36] border border-white/10 space-y-4"
                  >
                    {/* Header: Name & Quick Status Buttons */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
                      <div>
                        <h3 className="text-base font-semibold text-white">{inq.customerName}</h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Lead Status: <span className="text-[#F5D061] font-medium">{inq.status}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(['New', 'Replied', 'Completed'] as const).map((statusOption) => (
                          <button
                            key={statusOption}
                            type="button"
                            onClick={() => handleUpdateInquiryStatus(inq.id, statusOption)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              inq.status === statusOption
                                ? statusOption === 'Completed'
                                  ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                                  : statusOption === 'Replied'
                                    ? 'bg-[#D4AF37] text-[#061024]'
                                    : 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                                : 'bg-[#061024] text-slate-400 border border-white/10 hover:text-white'
                            }`}
                          >
                            {statusOption}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Structured Info Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="p-3 rounded-xl bg-[#061024] border border-white/10">
                        <div className="text-[11px] text-slate-400">Phone Model Wanted</div>
                        <div className="text-xs font-semibold text-[#F5D061] mt-1 break-words">
                          {inq.phoneWanted}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-[#061024] border border-white/10">
                        <div className="text-[11px] text-slate-400">Delivery Option</div>
                        <div className="text-xs font-semibold text-white mt-1 inline-flex items-center gap-1.5">
                          {deliveryLabel === 'Waybill Delivery' ? (
                            <Truck className="w-3.5 h-3.5 text-[#D4AF37]" />
                          ) : (
                            <Store className="w-3.5 h-3.5 text-[#D4AF37]" />
                          )}
                          {deliveryLabel}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-[#061024] border border-white/10">
                        <div className="text-[11px] text-slate-400">Customer Location / Note</div>
                        <div className="text-xs font-medium text-slate-200 mt-1 break-words">
                          {locationText}
                        </div>
                      </div>
                    </div>

                    {/* Customer Question & Attached Photo */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex-1 p-3.5 rounded-xl bg-[#061024] border border-white/10">
                        <div className="text-[11px] text-slate-400 mb-1">Customer Question</div>
                        <p className="text-xs text-slate-200 leading-relaxed">{cleanQuestion}</p>
                      </div>

                      {inq.attachmentUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhotoModal({
                              url: inq.attachmentUrl!,
                              label: `Phone picture sent by ${inq.customerName}`,
                            })
                          }
                          className="inline-flex items-center gap-2.5 p-2 rounded-xl bg-[#061024] border border-white/10 hover:border-[#D4AF37]/45 transition-colors text-left shrink-0"
                        >
                          <img
                            src={inq.attachmentUrl}
                            alt={`Photo attached by ${inq.customerName}`}
                            className="w-14 h-14 rounded-lg object-cover"
                          />
                          <div>
                            <div className="text-xs font-semibold text-[#F5D061]">
                              View Customer Photo
                            </div>
                            <div className="text-[11px] text-slate-400">Tap to enlarge</div>
                          </div>
                        </button>
                      ) : photoMatch ? (
                        <FirestoreInquiryPhoto
                          mediaId={photoMatch[1]}
                          customerName={inq.customerName}
                          onPreview={(url, label) => setPreviewPhotoModal({ url, label })}
                        />
                      ) : null}
                    </div>

                    {/* Owner Quick Reply & Delete Bar */}
                    <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <input
                        type="text"
                        value={quoteText}
                        onChange={(e) =>
                          setLeadQuoteEdits((prev) => ({ ...prev, [inq.id]: e.target.value }))
                        }
                        placeholder="Optional: type live price reply (e.g. ₦245,000)"
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                      />

                      <a
                        href={buildOwnerReplyWhatsappUrl({
                          whatsappNumber: settings.whatsappNumber,
                          customerName: inq.customerName,
                          phoneWanted: inq.phoneWanted,
                          quotedPrice: quoteText,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (inq.status === 'New') {
                            void handleUpdateInquiryStatus(inq.id, 'Replied');
                          }
                        }}
                        className="px-4 py-2.5 rounded-xl bg-[#25D366] text-[#04120A] text-xs font-bold hover:bg-[#2BE070] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4" />
                        Reply on WhatsApp
                      </a>

                      {confirmDeleteLeadId === inq.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteInquiry(inq.id)}
                            className="px-3 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-500 whitespace-nowrap"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteLeadId(null)}
                            className="px-3 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-xs text-slate-300 whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteLeadId(inq.id)}
                          className="px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-400/25 text-xs font-semibold text-red-300 hover:bg-red-500/20 transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: STORE SETTINGS */}
      {activeTab === 'settings' && (
        <div className="max-w-2xl">
          <form
            onSubmit={handleSaveSettings}
            className="bg-[#0C1A36] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold text-white">
              Storefront Broadcast, Pricing & PIN
            </h2>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Store WhatsApp Number
              </label>
              <input
                type="text"
                required
                maxLength={30}
                value={storeWhatsapp}
                onChange={(e) => setStoreWhatsapp(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white font-mono-num focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Top Storefront Announcement Banner
              </label>
              <textarea
                rows={3}
                maxLength={200}
                value={storeAnnouncement}
                onChange={(e) => setStoreAnnouncement(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            {pinToken && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Change Owner PIN (Optional, min 4 characters)
                </label>
                <input
                  type="password"
                  value={newPinInput}
                  onChange={(e) => setNewPinInput(e.target.value)}
                  placeholder="Leave blank to keep current PIN"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white font-mono-num focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            )}

            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#061024] border border-white/10 cursor-pointer">
              <input
                type="checkbox"
                checked={storeShowPrices}
                onChange={(e) => setStoreShowPrices(e.target.checked)}
                className="accent-[#D4AF37] w-4 h-4 mt-0.5"
              />
              <div>
                <div className="text-xs font-semibold text-white">
                  Display Custom Real-Time Prices on Cards
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  When unchecked, cards direct customers straight to WhatsApp for live daily market prices.
                </div>
              </div>
            </label>

            <button
              type="submit"
              className="w-full py-3 px-5 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors"
            >
              Save Store Settings
            </button>
          </form>
        </div>
      )}

      {/* Inline Customer Photo Lightbox Modal */}
      {previewPhotoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
          role="dialog"
          aria-modal="true"
          aria-label={previewPhotoModal.label}
        >
          <div className="w-full max-w-lg bg-[#091632] border border-[#D4AF37]/40 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-white truncate pr-4">
                {previewPhotoModal.label}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewPhotoModal(null)}
                aria-label="Close photo preview"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 bg-[#061024] flex items-center justify-center">
              <img
                src={previewPhotoModal.url}
                alt={previewPhotoModal.label}
                className="max-h-[70vh] w-auto rounded-xl border border-white/10 object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

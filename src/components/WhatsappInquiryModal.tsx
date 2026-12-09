import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  Camera,
  Check,
  Copy,
  ExternalLink,
  MessageCircle,
  PencilLine,
  Share2,
  Smartphone,
  Store,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { safeReadJson } from '../lib/marketClient';
import {
  DeliveryMethod,
  buildWhatsappInquiryUrl,
  buildWhatsappSummaryText,
  compressImageFile,
  fetchMediaDataUrl,
  imageSourceToFile,
} from '../lib/whatsapp';
import { PhoneItem, PromotionItem, StoreSettings } from '../types';
import { PhoneImage } from './PhoneImage';

interface WhatsappInquiryModalProps {
  isOpen: boolean;
  onClose: () => void;
  phones: PhoneItem[];
  selectedPhone: PhoneItem | null;
  initialPhoneWanted?: string;
  settings: StoreSettings;
  activePromos: PromotionItem[];
}

type ModelSelectionMode = 'catalog' | 'custom';

const QUICK_QUESTIONS = [
  "Hello, what is today's live store price for this brand-new phone?",
  'Is this model sealed and available for pickup at Shop 13 today?',
  'Do you offer delivery within Kano, and what colors are in stock?',
];

export function WhatsappInquiryModal({
  isOpen,
  onClose,
  phones,
  selectedPhone,
  initialPhoneWanted,
  settings,
  activePromos,
}: WhatsappInquiryModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('Visit Shop to Collect');
  const [customerAddress, setCustomerAddress] = useState('');
  const [selectionMode, setSelectionMode] = useState<ModelSelectionMode>('catalog');
  const [chosenPhoneId, setChosenPhoneId] = useState<string>('');
  const [chosenColor, setChosenColor] = useState<string>('');
  const [customPhoneName, setCustomPhoneName] = useState('');
  const [question, setQuestion] = useState(QUICK_QUESTIONS[0]);
  const [promoCode, setPromoCode] = useState('');

  // Optional customer-attached image
  const [attachmentDataUrl, setAttachmentDataUrl] = useState('');
  const [attachmentFileName, setAttachmentFileName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submittedUrl, setSubmittedUrl] = useState<string | null>(null);
  const [readySummaryText, setReadySummaryText] = useState('');
  const [shareImageFile, setShareImageFile] = useState<File | null>(null);
  const [canNativeShareFile, setCanNativeShareFile] = useState(false);
  const [copied, setCopied] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    setSubmittedUrl(null);
    setReadySummaryText('');
    setShareImageFile(null);
    setCanNativeShareFile(false);
    setFormError('');
    setCopied(false);
    setAttachmentDataUrl('');
    setAttachmentFileName('');

    if (selectedPhone) {
      setSelectionMode('catalog');
      setChosenPhoneId(selectedPhone.id);
      const matchedColor = selectedPhone.colors.find((c) =>
        initialPhoneWanted?.toLowerCase().includes(c.toLowerCase()),
      );
      setChosenColor(matchedColor || selectedPhone.colors[0] || '');
      setCustomPhoneName('');
    } else if (initialPhoneWanted) {
      setSelectionMode('custom');
      setCustomPhoneName(initialPhoneWanted);
      setChosenPhoneId(phones[0]?.id || '');
      setChosenColor(phones[0]?.colors[0] || '');
    } else {
      setSelectionMode(phones.length > 0 ? 'catalog' : 'custom');
      const firstPhone = phones[0];
      setChosenPhoneId(firstPhone?.id || '');
      setChosenColor(firstPhone?.colors[0] || '');
      setCustomPhoneName('');
    }

    if (activePromos.length > 0 && activePromos[0].code) {
      setPromoCode(activePromos[0].code);
    }
  }, [isOpen, selectedPhone, initialPhoneWanted, phones, activePromos]);

  const selectablePhones = useMemo(() => {
    if (!selectedPhone) return phones;
    if (phones.some((p) => p.id === selectedPhone.id)) return phones;
    return [selectedPhone, ...phones];
  }, [phones, selectedPhone]);

  const activeCatalogPhone = useMemo(() => {
    if (selectedPhone && selectedPhone.id === chosenPhoneId) return selectedPhone;
    return selectablePhones.find((p) => p.id === chosenPhoneId) || selectablePhones[0] || null;
  }, [selectablePhones, chosenPhoneId, selectedPhone]);

  const resolvedPhoneWanted = useMemo(() => {
    if (selectionMode === 'custom') {
      return customPhoneName.trim();
    }
    if (!activeCatalogPhone) return '';
    const colorSuffix = chosenColor ? ` · ${chosenColor}` : '';
    return `${activeCatalogPhone.brand} ${activeCatalogPhone.name} (${activeCatalogPhone.storage}${colorSuffix}, Brand New Sealed)`;
  }, [selectionMode, customPhoneName, activeCatalogPhone, chosenColor]);

  const resolvedPhoneDescription = useMemo(() => {
    if (selectionMode === 'catalog' && activeCatalogPhone) {
      const baseSpecs = `${activeCatalogPhone.storage} Storage, ${activeCatalogPhone.ram} RAM, ${activeCatalogPhone.battery} Battery`;
      const desc = activeCatalogPhone.description?.trim();
      return desc ? `${baseSpecs} — ${desc}` : baseSpecs;
    }
    return '';
  }, [selectionMode, activeCatalogPhone]);

  if (!isOpen) return null;

  const handleSelectCatalogPhone = (phone: PhoneItem) => {
    setSelectionMode('catalog');
    setChosenPhoneId(phone.id);
    setChosenColor(phone.colors[0] || '');
    setFormError('');
  };

  const handleAttachPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    if (!file.type.startsWith('image/')) {
      setFormError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    try {
      const compressed = await compressImageFile(file);
      setAttachmentDataUrl(compressed);
      setAttachmentFileName(file.name.slice(0, 80));
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to process image. Try a smaller photo.',
      );
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const nameTrim = customerName.trim().slice(0, 100);
    const rawAddr = customerAddress.trim().slice(0, 220);
    const effectiveAddress =
      rawAddr ||
      (deliveryMethod === 'Visit Shop to Collect'
        ? 'Collecting in person at Shop 13, Lukoro B Plaza, Farm Center Kano'
        : '');
    const wantedTrim = resolvedPhoneWanted.trim().slice(0, 200);
    const qTrim = question.trim().slice(0, 500);

    if (!nameTrim) {
      setFormError('Please enter your full name.');
      return;
    }
    if (deliveryMethod === 'Waybill' && !effectiveAddress) {
      setFormError('Please enter your waybill delivery destination and contact details.');
      return;
    }
    if (!wantedTrim) {
      setFormError('Please select a phone model or write the phone name you want.');
      return;
    }
    if (!qTrim) {
      setFormError('Please enter your price question.');
      return;
    }

    setSubmitting(true);
    const inquiryId = `inq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const clientMediaId = `inq_m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // 1. Resolve Image URL (customer-uploaded photo OR selected catalog phone photo)
    let resolvedPhotoUrl = '';
    let firestoreMediaSaved = false;
    let expressPhotoPath = '';

    if (attachmentDataUrl) {
      const [, serverResult] = await Promise.all([
        setDoc(doc(db, 'inquiry_media', clientMediaId), {
          id: clientMediaId,
          dataUrl: attachmentDataUrl,
          createdAt: serverTimestamp(),
        })
          .then(() => {
            firestoreMediaSaved = true;
          })
          .catch(() => undefined),
        fetch('/api/inquiries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: nameTrim,
            customerAddress: `[${deliveryMethod}] ${effectiveAddress}`.slice(0, 250),
            phoneWanted: wantedTrim,
            question: qTrim,
            attachmentDataUrl,
          }),
        })
          .then(async (res) => {
            if (!res.ok) return null;
            return await safeReadJson<{ inquiry?: { attachmentUrl?: string } }>(res);
          })
          .catch(() => null),
      ]);

      if (serverResult?.inquiry?.attachmentUrl) {
        expressPhotoPath = serverResult.inquiry.attachmentUrl;
      }

      if (firestoreMediaSaved) {
        resolvedPhotoUrl = `${window.location.origin}/?photo=${encodeURIComponent(clientMediaId)}`;
      } else if (expressPhotoPath) {
        resolvedPhotoUrl = `${window.location.origin}${expressPhotoPath}`;
      }
    } else {
      await fetch('/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: nameTrim,
          customerAddress: `[${deliveryMethod}] ${effectiveAddress}`.slice(0, 250),
          phoneWanted: wantedTrim,
          question: qTrim,
        }),
      }).catch(() => undefined);

      if (selectionMode === 'catalog' && activeCatalogPhone) {
        if (activeCatalogPhone.imageUrl) {
          resolvedPhotoUrl = activeCatalogPhone.imageUrl.startsWith('http')
            ? activeCatalogPhone.imageUrl
            : `${window.location.origin}${activeCatalogPhone.imageUrl}`;
        } else {
          resolvedPhotoUrl = `${window.location.origin}/?phone=${encodeURIComponent(activeCatalogPhone.id)}`;
        }
      }
    }

    // 2. Sync inquiry record to Firestore with PhotoRef when customer attached a photo
    const addressWithDelivery = `[${deliveryMethod}] ${effectiveAddress}`.slice(0, 250);
    const firestoreQuestion = firestoreMediaSaved
      ? `${qTrim.slice(0, 440)} [PhotoRef:${clientMediaId}]`
      : qTrim;

    await setDoc(doc(db, 'inquiries', inquiryId), {
      id: inquiryId,
      customerName: nameTrim,
      customerAddress: addressWithDelivery,
      phoneWanted: wantedTrim,
      question: firestoreQuestion,
      status: 'New',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);

    // 3. Prepare native Share File (so mobile WhatsApp can attach the actual image + description)
    let fileSource = attachmentDataUrl;
    if (!fileSource && selectionMode === 'catalog' && activeCatalogPhone) {
      if (activeCatalogPhone.mediaId) {
        const fetched = await fetchMediaDataUrl(activeCatalogPhone.mediaId);
        if (fetched) fileSource = fetched;
      } else if (activeCatalogPhone.imageUrl) {
        fileSource = activeCatalogPhone.imageUrl;
      }
    }

    if (fileSource) {
      const safeName = (activeCatalogPhone?.name || customPhoneName || 'garkuwa-phone')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 40);
      const file = await imageSourceToFile(fileSource, `${safeName || 'phone'}.jpg`);
      if (file) {
        setShareImageFile(file);
        try {
          if (
            typeof navigator !== 'undefined' &&
            typeof navigator.canShare === 'function' &&
            navigator.canShare({ files: [file] })
          ) {
            setCanNativeShareFile(true);
          }
        } catch {
          setCanNativeShareFile(false);
        }
      }
    }

    const summary = buildWhatsappSummaryText({
      customerName: nameTrim,
      deliveryMethod,
      customerAddress: effectiveAddress,
      phoneWanted: wantedTrim,
      phoneDescription: resolvedPhoneDescription || undefined,
      question: qTrim,
      promoCode,
      phoneImageUrl: resolvedPhotoUrl || undefined,
    });

    const url = buildWhatsappInquiryUrl({
      whatsappNumber: settings.whatsappNumber,
      customerName: nameTrim,
      deliveryMethod,
      customerAddress: effectiveAddress,
      phoneWanted: wantedTrim,
      phoneDescription: resolvedPhoneDescription || undefined,
      question: qTrim,
      promoCode,
      phoneImageUrl: resolvedPhotoUrl || undefined,
    });

    setReadySummaryText(summary);
    setSubmittedUrl(url);
    setSubmitting(false);
  };

  const handleNativeShareWithPhoto = async () => {
    if (!shareImageFile || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: `Garkuwa Phones Links — ${resolvedPhoneWanted}`,
        text: readySummaryText,
        files: [shareImageFile],
      });
    } catch {
      // User dismissed share sheet; fallback button remains ready
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(readySummaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-inquiry-title"
    >
      <div className="w-full max-w-xl bg-[#091632] border border-[#D4AF37]/35 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <p className="text-xs text-[#D4AF37] font-medium">
              Direct Store Price Check · {settings.whatsappNumber}
            </p>
            <h2 id="wa-inquiry-title" className="font-display text-xl font-semibold text-white">
              Ask Live Store Price on WhatsApp
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inquiry modal"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {submittedUrl ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#0F234B] border border-[#D4AF37]/35 flex items-start gap-3.5">
                {(attachmentDataUrl || (selectionMode === 'catalog' && activeCatalogPhone)) && (
                  <div className="w-16 h-16 rounded-lg overflow-hidden bg-[#061024] border border-white/15 shrink-0">
                    {attachmentDataUrl ? (
                      <img
                        src={attachmentDataUrl}
                        alt="Attached phone picture"
                        className="w-full h-full object-cover"
                      />
                    ) : activeCatalogPhone ? (
                      <PhoneImage
                        imageUrl={activeCatalogPhone.imageUrl}
                        mediaId={activeCatalogPhone.mediaId}
                        alt={activeCatalogPhone.name}
                        brand={activeCatalogPhone.brand}
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>
                )}
                <div>
                  <p className="text-sm font-semibold text-[#F5D061] mb-1">
                    Your price check & phone photo are ready
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Your full description, {deliveryMethod.toLowerCase()} choice, and phone photo link are included below. Send directly to Garkuwa Phones Links ({settings.whatsappNumber}).
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#061024] border border-white/10 text-xs text-slate-200 whitespace-pre-line font-mono-num leading-relaxed break-words">
                {readySummaryText}
              </div>

              <div className="flex flex-col gap-2.5">
                {canNativeShareFile && shareImageFile && (
                  <button
                    type="button"
                    onClick={handleNativeShareWithPhoto}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors"
                  >
                    <Share2 className="w-4 h-4" />
                    Send Phone Photo + Description to WhatsApp
                  </button>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <a
                    href={submittedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#25D366] text-[#04120A] text-sm font-bold hover:bg-[#2BE070] transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Continue on WhatsApp
                    <ExternalLink className="w-4 h-4" />
                  </a>

                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#0E2046] border border-white/15 text-sm font-medium text-white hover:bg-[#173066] transition-colors"
                  >
                    {copied ? <Check className="w-4 h-4 text-[#F5D061]" /> : <Copy className="w-4 h-4" />}
                    {copied ? 'Copied' : 'Copy Text'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-500/15 border border-red-400/30 text-xs text-red-200">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Your Full Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Ibrahim Musa"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              {/* Delivery / Collection Option */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-300">
                  Collection / Delivery Option
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('Visit Shop to Collect')}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                      deliveryMethod === 'Visit Shop to Collect'
                        ? 'bg-[#0F234B] border-[#D4AF37] text-white'
                        : 'bg-[#061024] border-white/15 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    <Store
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        deliveryMethod === 'Visit Shop to Collect' ? 'text-[#D4AF37]' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-semibold">Visit Shop to Collect</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Shop 13, Lukoro B Plaza, Farm Center Kano
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('Waybill')}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                      deliveryMethod === 'Waybill'
                        ? 'bg-[#0F234B] border-[#D4AF37] text-white'
                        : 'bg-[#061024] border-white/15 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    <Truck
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        deliveryMethod === 'Waybill' ? 'text-[#D4AF37]' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-semibold">Waybill Delivery</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Send via waybill to your city or Kano park
                      </div>
                    </div>
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5 mt-2">
                    {deliveryMethod === 'Visit Shop to Collect'
                      ? 'Your Area / Pickup Note (Optional)'
                      : 'Waybill Destination / Delivery Address & Phone'}
                  </label>
                  <input
                    type="text"
                    required={deliveryMethod === 'Waybill'}
                    maxLength={220}
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder={
                      deliveryMethod === 'Visit Shop to Collect'
                        ? 'e.g. Coming from Fagge today at 2 PM (optional)'
                        : 'e.g. Abuja Utako Park or Tarauni Kano · 080...'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              {/* Phone Model Selection with Live Photo Preview & Custom Option */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-300">
                    Which Phone Model Do You Want? (Brand New Only)
                  </label>
                  {phones.length > 0 && (
                    <div className="inline-flex rounded-lg bg-[#061024] p-0.5 border border-white/10">
                      <button
                        type="button"
                        onClick={() => setSelectionMode('catalog')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors inline-flex items-center gap-1 ${
                          selectionMode === 'catalog'
                            ? 'bg-[#D4AF37] text-[#061024]'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Smartphone className="w-3 h-3" />
                        Store Models
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectionMode('custom')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors inline-flex items-center gap-1 ${
                          selectionMode === 'custom'
                            ? 'bg-[#D4AF37] text-[#061024]'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <PencilLine className="w-3 h-3" />
                        Not Listed? Write Name
                      </button>
                    </div>
                  )}
                </div>

                {selectionMode === 'catalog' && activeCatalogPhone ? (
                  <div className="space-y-3">
                    <select
                      aria-label="Choose available phone model"
                      value={activeCatalogPhone.id}
                      onChange={(e) => {
                        if (e.target.value === '__other__') {
                          setSelectionMode('custom');
                          setCustomPhoneName('');
                          return;
                        }
                        const found = selectablePhones.find((p) => p.id === e.target.value);
                        if (found) handleSelectCatalogPhone(found);
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                    >
                      {selectablePhones.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.brand} — {p.name} ({p.storage})
                        </option>
                      ))}
                      <option value="__other__">
                        Other model not listed (write phone name)...
                      </option>
                    </select>

                    <div className="p-3.5 rounded-xl bg-[#061024] border border-[#D4AF37]/30 flex items-center gap-3.5">
                      <div className="w-20 h-20 rounded-xl overflow-hidden bg-[#0A1734] border border-white/10 shrink-0">
                        <PhoneImage
                          imageUrl={activeCatalogPhone.imageUrl}
                          mediaId={activeCatalogPhone.mediaId}
                          alt={activeCatalogPhone.name}
                          brand={activeCatalogPhone.brand}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="text-[11px] text-[#D4AF37] font-medium">
                          {activeCatalogPhone.brand} · {activeCatalogPhone.storage} · {activeCatalogPhone.ram} RAM
                        </div>
                        <div className="text-sm font-semibold text-white truncate">
                          {activeCatalogPhone.name}
                        </div>
                        <p className="text-[11px] text-slate-400 line-clamp-2">
                          {activeCatalogPhone.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {activeCatalogPhone.colors.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setChosenColor(c)}
                              className={`px-2 py-0.5 rounded-md text-[11px] transition-colors ${
                                chosenColor === c
                                  ? 'bg-[#D4AF37] text-[#061024] font-semibold'
                                  : 'bg-[#0E2046] text-slate-300 hover:text-white'
                              }`}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {phones.map((p) => {
                        const isSelected = p.id === activeCatalogPhone.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleSelectCatalogPhone(p)}
                            className={`flex items-center gap-2 p-1.5 pr-2.5 rounded-xl border text-left transition-colors shrink-0 ${
                              isSelected
                                ? 'bg-[#0F234B] border-[#D4AF37] text-white'
                                : 'bg-[#061024] border-white/10 text-slate-300 hover:border-white/25'
                            }`}
                          >
                            <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#0A1734] shrink-0">
                              <PhoneImage
                                imageUrl={p.imageUrl}
                                mediaId={p.mediaId}
                                alt={p.name}
                                brand={p.brand}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="max-w-[115px]">
                              <div className="text-[11px] font-semibold truncate">{p.name}</div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {p.brand} · {p.storage}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectionMode('custom');
                          setCustomPhoneName('');
                        }}
                        className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-dashed border-[#D4AF37]/45 text-[11px] font-semibold text-[#F5D061] hover:bg-[#0F234B] transition-colors shrink-0"
                      >
                        <PencilLine className="w-3.5 h-3.5" />
                        Other Model
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={customPhoneName}
                      onChange={(e) => setCustomPhoneName(e.target.value)}
                      placeholder="Write exact phone name, e.g. Samsung Galaxy S24 Ultra 512GB"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-[#D4AF37]/45 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                    />
                    <p className="text-[11px] text-slate-400">
                      Model not listed above? Type the brand, model name, and storage you want—you can also attach a photo below.
                    </p>
                  </div>
                )}
              </div>

              {/* Optional Customer Phone Picture Attachment */}
              <div className="p-3.5 rounded-xl bg-[#061024] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-200">
                    Attach Picture of the Phone (Optional)
                  </span>
                  {attachmentDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setAttachmentDataUrl('');
                        setAttachmentFileName('');
                      }}
                      className="text-[11px] text-red-300 hover:text-red-200 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove
                    </button>
                  )}
                </div>

                {attachmentDataUrl ? (
                  <div className="flex items-center gap-3">
                    <img
                      src={attachmentDataUrl}
                      alt="Attached phone preview"
                      className="w-16 h-16 rounded-lg object-cover border border-[#D4AF37]/40 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[#F5D061] truncate">
                        {attachmentFileName || 'Phone picture attached'}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Carried with your inquiry to WhatsApp & saved to our store inbox.
                      </p>
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-[#D4AF37]/40 text-xs font-medium text-[#F5D061] hover:bg-[#0D1E40] transition-colors cursor-pointer">
                    <Camera className="w-4 h-4" />
                    Choose Photo from Phone / Gallery
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleAttachPhoto}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Ask Price / Question Box
                </label>
                <textarea
                  required
                  rows={2}
                  maxLength={500}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask for today's live store price, available colors, or delivery..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#061024] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {QUICK_QUESTIONS.map((qText) => (
                    <button
                      key={qText}
                      type="button"
                      onClick={() => setQuestion(qText)}
                      className="text-[11px] px-2.5 py-1 rounded-md bg-[#0E2046] text-slate-300 hover:text-[#F5D061] transition-colors text-left"
                    >
                      {qText}
                    </button>
                  ))}
                </div>
              </div>

              {activePromos.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Promo Code (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={30}
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    placeholder="e.g. GARKUWA13"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#061024] border border-white/15 text-sm text-[#F5D061] font-mono-num focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-5 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                {submitting ? 'Preparing Photo & WhatsApp Chat...' : 'Check Price & Continue on WhatsApp'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

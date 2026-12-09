import { useState } from 'react';
import { Box, CheckCircle2, MessageCircle, ShoppingBag, Sparkles, X } from 'lucide-react';
import { PhoneItem, StoreSettings } from '../types';
import { PhoneImage } from './PhoneImage';

interface PhoneDetailModalProps {
  phone: PhoneItem | null;
  onClose: () => void;
  onAskPrice: (phone: PhoneItem, color: string) => void;
  onAddToBag: (phone: PhoneItem, color: string) => void;
  onInspect3D: (phone: PhoneItem) => void;
  onBrowseLatest?: (phone: PhoneItem) => void;
  settings: StoreSettings;
}

export function PhoneDetailModal({
  phone,
  onClose,
  onAskPrice,
  onAddToBag,
  onInspect3D,
  onBrowseLatest,
  settings,
}: PhoneDetailModalProps) {
  const [selectedColor, setSelectedColor] = useState<string>('');

  if (!phone) return null;

  const activeColor = selectedColor && phone.colors.includes(selectedColor)
    ? selectedColor
    : phone.colors[0] || 'Standard';

  const hasCustomPrice =
    settings.showPrices &&
    phone.priceLabel &&
    !phone.priceLabel.toLowerCase().includes('whatsapp');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
    >
      <div className="w-full max-w-3xl bg-[#091632] border border-[#D4AF37]/30 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] grid grid-cols-1 md:grid-cols-2">
        <div className="relative bg-[#061024] min-h-[280px] md:min-h-[420px]">
          <PhoneImage
            imageUrl={phone.imageUrl}
            mediaId={phone.mediaId}
            alt={phone.name}
            brand={phone.brand}
            className="w-full h-full object-cover"
          />
          <button
            type="button"
            onClick={() => {
              onInspect3D(phone);
              onClose();
            }}
            className="absolute bottom-4 left-4 px-3.5 py-2 rounded-xl bg-[#061024]/90 border border-[#D4AF37]/40 text-xs font-semibold text-[#F5D061] hover:bg-[#0C1D42] transition-colors flex items-center gap-1.5"
          >
            <Box className="w-3.5 h-3.5" />
            Inspect in 3D Studio
          </button>
        </div>

        <div className="p-6 md:p-7 flex flex-col justify-between overflow-y-auto">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs text-[#D4AF37] font-medium">
                  {phone.brand} · {phone.category} · {phone.condition}
                </div>
                <h2 id="pdp-title" className="font-display text-2xl font-semibold text-white mt-1">
                  {phone.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close product details"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 py-3 px-4 rounded-xl bg-[#061024] border border-white/10 flex items-center justify-between">
              <div>
                <div className="text-[11px] text-slate-400">Current Store Price</div>
                <div className="text-sm font-semibold text-[#F5D061] font-mono-num">
                  {hasCustomPrice ? phone.priceLabel : 'Live Market Rate · Ask on WhatsApp'}
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                {phone.inStock ? 'In Stock' : 'Check Availability'}
              </div>
            </div>

            <p className="mt-4 text-sm text-slate-300 leading-relaxed">
              {phone.description}
            </p>

            <div className="mt-5 grid grid-cols-3 gap-2.5 text-center">
              <div className="p-2.5 rounded-lg bg-[#061024] border border-white/10">
                <div className="text-[11px] text-slate-400">Storage</div>
                <div className="text-xs font-semibold text-white font-mono-num mt-0.5">{phone.storage}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#061024] border border-white/10">
                <div className="text-[11px] text-slate-400">Memory</div>
                <div className="text-xs font-semibold text-white font-mono-num mt-0.5">{phone.ram}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#061024] border border-white/10">
                <div className="text-[11px] text-slate-400">Battery</div>
                <div className="text-xs font-semibold text-white font-mono-num mt-0.5">{phone.battery}</div>
              </div>
            </div>

            <div className="mt-5">
              <div className="text-xs font-medium text-slate-300 mb-2">
                Finish Color: <span className="text-white">{activeColor}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {phone.colors.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSelectedColor(c)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      activeColor === c
                        ? 'bg-[#D4AF37] text-[#061024]'
                        : 'bg-[#0E2046] text-slate-200 hover:bg-[#173066]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-white/10 space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAskPrice(phone, activeColor);
                }}
                className="flex-1 py-3 px-4 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                Ask Price on WhatsApp
              </button>
              <button
                type="button"
                onClick={() => {
                  onAddToBag(phone, activeColor);
                  onClose();
                }}
                className="py-3 px-4 rounded-xl bg-[#0E2046] border border-[#D4AF37]/30 text-sm font-semibold text-white hover:bg-[#173066] transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <ShoppingBag className="w-4 h-4 text-[#D4AF37]" />
                Add to Bag
              </button>
            </div>
            {onBrowseLatest && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBrowseLatest(phone);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-[#061024] border border-[#D4AF37]/35 text-xs font-semibold text-[#F5D061] hover:bg-[#0E2046] transition-colors flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Browse Latest {phone.brand} {phone.category} Models in Market
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import { Minus, Plus, ShoppingBag, Trash2, X, MessageCircle } from 'lucide-react';
import { BagItem, PromotionItem, StoreSettings } from '../types';
import { PhoneImage } from './PhoneImage';

interface BagDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: BagItem[];
  onUpdateQty: (phoneId: string, color: string, delta: number) => void;
  onRemoveItem: (phoneId: string, color: string) => void;
  onCheckoutWhatsapp: (summaryPhoneWanted: string) => void;
  settings: StoreSettings;
  activePromos: PromotionItem[];
}

export function BagDrawer({
  isOpen,
  onClose,
  items,
  onUpdateQty,
  onRemoveItem,
  onCheckoutWhatsapp,
  settings,
  activePromos,
}: BagDrawerProps) {
  if (!isOpen) return null;

  const totalUnits = items.reduce((acc, item) => acc + item.quantity, 0);

  const handleCheckout = () => {
    const summary = items
      .map(
        (item) =>
          `${item.quantity}x ${item.phone.name} (${item.phone.storage}, ${item.selectedColor})`,
      )
      .join(' + ');
    onCheckoutWhatsapp(summary);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70" role="dialog" aria-modal="true" aria-label="Shopping Bag">
      <div className="w-full max-w-md bg-[#091632] border-l border-[#D4AF37]/30 h-full flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#D4AF37]" />
            <h2 className="font-display text-lg font-semibold text-white">
              Your Selection ({totalUnits})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bag drawer"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {items.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#0E2046] border border-[#D4AF37]/25 flex items-center justify-center">
                <ShoppingBag className="w-6 h-6 text-[#D4AF37]" />
              </div>
              <p className="font-display text-lg text-white">Your bag is empty</p>
              <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                Add any brand-new Samsung, Pixel, Infinix, Redmi, Xiaomi, or Tecno phone to request a combined store quote on WhatsApp.
              </p>
            </div>
          ) : (
            items.map((item) => (
              <div
                key={`${item.phone.id}-${item.selectedColor}`}
                className="p-3.5 rounded-xl bg-[#061024] border border-white/10 flex gap-3.5"
              >
                <div className="w-20 h-20 rounded-lg overflow-hidden shrink-0 bg-[#0E2046]">
                  <PhoneImage
                    imageUrl={item.phone.imageUrl}
                    mediaId={item.phone.mediaId}
                    alt={item.phone.name}
                    brand={item.phone.brand}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] text-[#D4AF37] font-medium">
                    {item.phone.brand} · {item.selectedColor}
                  </div>
                  <h3 className="text-sm font-semibold text-white truncate">
                    {item.phone.name}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {item.phone.storage} · Brand New Sealed
                  </p>
                  <div className="mt-2.5 flex items-center justify-between">
                    <div className="inline-flex items-center border border-white/15 rounded-lg bg-[#0B1B3B]">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.phone.id, item.selectedColor, -1)}
                        aria-label="Decrease quantity"
                        className="p-1.5 text-slate-300 hover:text-white"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2.5 text-xs font-mono-num text-white">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.phone.id, item.selectedColor, 1)}
                        aria-label="Increase quantity"
                        className="p-1.5 text-slate-300 hover:text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.phone.id, item.selectedColor)}
                      aria-label="Remove item"
                      className="p-1.5 text-slate-400 hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}

          {activePromos.length > 0 && items.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-xs text-[#F5D061]">
              Active Store Offer: <span className="font-semibold">{activePromos[0].discountText}</span>
              {activePromos[0].code ? ` · Code ${activePromos[0].code}` : ''}
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="p-6 border-t border-white/10 bg-[#061024] space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Live Store Pricing</span>
              <span className="text-[#F5D061] font-medium">Confirmed directly on WhatsApp</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Visit {settings.address} to collect, or request Waybill delivery.
            </p>
            <button
              type="button"
              onClick={handleCheckout}
              className="w-full py-3.5 px-5 rounded-xl bg-[#D4AF37] text-[#061024] text-sm font-bold hover:bg-[#E5C158] transition-colors flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4" />
              Proceed to WhatsApp Checkout
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

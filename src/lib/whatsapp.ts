import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';

export type DeliveryMethod = 'Visit Shop to Collect' | 'Waybill';

export function normalizeWhatsappDigits(phoneNumber: string): string {
  const digits = phoneNumber.replace(/[^\d]/g, '');
  if (digits.startsWith('0') && digits.length === 11) {
    return `234${digits.slice(1)}`;
  }
  return digits || '2348164850194';
}

export function buildWhatsappSummaryText(params: {
  customerName: string;
  deliveryMethod: DeliveryMethod;
  customerAddress: string;
  phoneWanted: string;
  phoneDescription?: string;
  question: string;
  promoCode?: string;
  phoneImageUrl?: string;
}): string {
  const deliveryLine =
    params.deliveryMethod === 'Visit Shop to Collect'
      ? 'Visit Shop to Collect (Shop 13, Lukoro B Plaza, Farm Center Kano)'
      : 'Waybill Delivery';

  const lines = [
    `Name: ${params.customerName.trim()}`,
    `Delivery Option: ${deliveryLine}`,
    `Address / Location: ${params.customerAddress.trim()}`,
    `Phone Model: ${params.phoneWanted.trim()}`,
    ...(params.phoneDescription?.trim()
      ? [`Specs & Description: ${params.phoneDescription.trim()}`]
      : []),
    ...(params.promoCode?.trim() ? [`Promo Code: ${params.promoCode.trim()}`] : []),
    ...(params.phoneImageUrl?.trim()
      ? [`Phone Photo Link: ${params.phoneImageUrl.trim()}`]
      : []),
    `Question: ${params.question.trim()}`,
  ];
  return lines.join('\n');
}

export function buildWhatsappInquiryUrl(params: {
  whatsappNumber: string;
  customerName: string;
  deliveryMethod: DeliveryMethod;
  customerAddress: string;
  phoneWanted: string;
  phoneDescription?: string;
  question: string;
  promoCode?: string;
  phoneImageUrl?: string;
}): string {
  const target = normalizeWhatsappDigits(params.whatsappNumber);
  const deliveryLine =
    params.deliveryMethod === 'Visit Shop to Collect'
      ? 'Visit Shop to Collect (Shop 13, Lukoro B Plaza, Farm Center Kano)'
      : 'Waybill Delivery';

  const lines = [
    '*GARKUWA PHONES LINKS — STORE PRICE CHECK*',
    '----------------------------------',
    `*Customer Name:* ${params.customerName.trim()}`,
    `*Delivery Option:* ${deliveryLine}`,
    `*Address / Location:* ${params.customerAddress.trim()}`,
    `*Phone Model Wanted:* ${params.phoneWanted.trim()}`,
    ...(params.phoneDescription?.trim()
      ? [`*Specs & Description:* ${params.phoneDescription.trim()}`]
      : []),
    ...(params.promoCode?.trim()
      ? [`*Promo Code:* ${params.promoCode.trim()}`]
      : []),
    ...(params.phoneImageUrl?.trim()
      ? [`*Phone Photo:* ${params.phoneImageUrl.trim()}`]
      : []),
    `*Ask Price / Question:* ${params.question.trim()}`,
    '----------------------------------',
    '_Sent via Garkuwa Phones Links Online Showroom (Brand-New Sealed Units Only)_',
  ];
  return `https://wa.me/${target}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildOwnerReplyWhatsappUrl(params: {
  whatsappNumber: string;
  customerName: string;
  phoneWanted: string;
  quotedPrice?: string;
}): string {
  const target = normalizeWhatsappDigits(params.whatsappNumber);
  const priceSuffix = params.quotedPrice?.trim() ? ` ${params.quotedPrice.trim()}` : '';
  const msg = `Assalamu Alaikum ${params.customerName}, thank you for contacting Garkuwa Phones Links (Shop 13, Lukoro B Plaza, Farm Center Kano) regarding the brand-new ${params.phoneWanted}. Here is today's live store price:${priceSuffix}`;
  return `https://wa.me/${target}?text=${encodeURIComponent(msg)}`;
}

const mediaCache = new Map<string, string>();

export async function fetchMediaDataUrl(mediaId: string): Promise<string | null> {
  if (!mediaId) return null;
  const cached = mediaCache.get(mediaId);
  if (cached) return cached;

  try {
    const snap = await getDoc(doc(db, 'media', mediaId));
    if (snap.exists()) {
      const dataUrl = snap.data()?.dataUrl;
      if (typeof dataUrl === 'string' && dataUrl.length > 10) {
        mediaCache.set(mediaId, dataUrl);
        return dataUrl;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchInquiryMediaDataUrl(mediaId: string): Promise<string | null> {
  if (!mediaId) return null;
  const cached = mediaCache.get(mediaId);
  if (cached) return cached;

  try {
    const snap = await getDoc(doc(db, 'inquiry_media', mediaId));
    if (snap.exists()) {
      const dataUrl = snap.data()?.dataUrl;
      if (typeof dataUrl === 'string' && dataUrl.length > 10) {
        mediaCache.set(mediaId, dataUrl);
        return dataUrl;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function imageSourceToFile(
  source: string,
  fileName = 'garkuwa-phone.jpg',
): Promise<File | null> {
  if (!source) return null;
  try {
    const res = await fetch(source);
    if (!res.ok) return null;
    const blob = await res.blob();
    const mime = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
    return new File([blob], fileName, { type: mime });
  } catch {
    return null;
  }
}

export function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const maxDim = 900;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let quality = 0.82;
        let result = canvas.toDataURL('image/jpeg', quality);
        while (result.length > 310000 && quality > 0.35) {
          quality -= 0.12;
          result = canvas.toDataURL('image/jpeg', quality);
        }
        if (result.length > 340000) {
          reject(new Error('Image is still too large after compression. Choose a smaller photo.'));
          return;
        }
        resolve(result);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

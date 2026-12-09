import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';

export function normalizeWhatsappDigits(phoneNumber: string): string {
  const digits = phoneNumber.replace(/[^\d]/g, '');
  if (digits.startsWith('0') && digits.length === 11) {
    return `234${digits.slice(1)}`;
  }
  return digits || '2348164850194';
}

export function buildWhatsappInquiryUrl(params: {
  whatsappNumber: string;
  customerName: string;
  customerAddress: string;
  phoneWanted: string;
  question: string;
  promoCode?: string;
  attachmentUrl?: string;
}): string {
  const target = normalizeWhatsappDigits(params.whatsappNumber);
  const lines = [
    '*GARKUWA PHONES LINKS — STORE PRICE CHECK*',
    '----------------------------------',
    `*Customer Name:* ${params.customerName.trim()}`,
    `*Address:* ${params.customerAddress.trim()}`,
    `*Phone Model Wanted:* ${params.phoneWanted.trim()}`,
    ...(params.promoCode?.trim()
      ? [`*Promo Code:* ${params.promoCode.trim()}`]
      : []),
    ...(params.attachmentUrl?.trim()
      ? [`*Customer Phone Photo:* ${params.attachmentUrl.trim()}`]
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
}): string {
  const target = normalizeWhatsappDigits(params.whatsappNumber);
  const msg = `Assalamu Alaikum ${params.customerName}, thank you for contacting Garkuwa Phones Links (Shop 13, Lukoro B Plaza, Farm Center Kano) regarding the brand-new ${params.phoneWanted}. Here is today's live store price:`;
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

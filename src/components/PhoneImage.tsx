import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { fetchMediaDataUrl } from '../lib/whatsapp';

interface PhoneImageProps {
  imageUrl: string;
  mediaId?: string;
  alt: string;
  brand: string;
  className?: string;
}

export function PhoneImage({
  imageUrl,
  mediaId,
  alt,
  brand,
  className = 'w-full h-full object-cover',
}: PhoneImageProps) {
  const [resolvedUrl, setResolvedUrl] = useState<string>(imageUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);

    if (mediaId) {
      fetchMediaDataUrl(mediaId).then((dataUrl) => {
        if (active && dataUrl) {
          setResolvedUrl(dataUrl);
        } else if (active) {
          setResolvedUrl(imageUrl);
        }
      });
    } else {
      setResolvedUrl(imageUrl);
    }

    return () => {
      active = false;
    };
  }, [imageUrl, mediaId]);

  if (!resolvedUrl || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#0E2046] via-[#091530] to-[#1A1A2E] text-center p-4">
        <div className="w-12 h-12 rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/10 flex items-center justify-center mb-3">
          <Smartphone className="w-6 h-6 text-[#D4AF37]" />
        </div>
        <span className="text-xs font-medium text-[#F5D061]">{brand}</span>
        <span className="text-xs text-slate-300 mt-1 line-clamp-2 max-w-[180px]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

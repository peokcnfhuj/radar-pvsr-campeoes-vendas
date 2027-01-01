import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface ProductThumbnailProps {
  src: string | null;
  alt: string;
  highlightGold?: boolean;
}

function resolveDisplayImageSrc(rawSrc: string | null): string | null {
  if (!rawSrc) return null;
  try {
    const parsed = new URL(rawSrc);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'image.zst.com.br' ||
      host === 'm.media-amazon.com' ||
      host === 'images-na.ssl-images-amazon.com' ||
      /^[a-z0-9-]+\.mlstatic\.com$/.test(host)
    ) {
      return `/api/image?url=${encodeURIComponent(rawSrc)}`;
    }
    return rawSrc;
  } catch {
    return null;
  }
}

export function ProductThumbnail({
  src,
  alt,
  highlightGold = false,
}: ProductThumbnailProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const resolvedSrc = resolveDisplayImageSrc(src);
  const showImage = Boolean(resolvedSrc) && !failed;

  return (
    <div
      className={`relative aspect-[4/3] w-full overflow-hidden rounded-lg border ${
        highlightGold
          ? 'border-[#D4AF37]/30 bg-[#101218]'
          : 'border-[#E6E8EC]/8 bg-[#101218]'
      }`}
    >
      {showImage && resolvedSrc ? (
        <div className="flex h-full w-full items-center justify-center bg-[#F6F7F9] p-3">
          <img
            src={resolvedSrc}
            alt={alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
          />
        </div>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center">
          <ImageOff className="h-5 w-5 text-[#6C7382]" aria-hidden="true" />
          <span className="text-xs text-[#6C7382]">
            Foto não divulgada no resumo
          </span>
        </div>
      )}
    </div>
  );
}

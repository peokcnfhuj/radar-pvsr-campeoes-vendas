import { useState } from 'react';
import { ImageOff } from 'lucide-react';

interface ProductThumbnailProps {
  src: string | null;
  alt: string;
  highlightGold?: boolean;
}

export function ProductThumbnail({
  src,
  alt,
  highlightGold = false,
}: ProductThumbnailProps) {
  const [failed, setFailed] = useState(false);

  const showImage = Boolean(src) && !failed;

  return (
    <div
      className={`relative aspect-[4/3] w-full overflow-hidden rounded-lg border ${
        highlightGold
          ? 'border-[#D4AF37]/30 bg-[#101218]'
          : 'border-[#E6E8EC]/8 bg-[#101218]'
      }`}
    >
      {showImage && src ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain bg-[#12151C] p-3 transition-transform duration-200 group-hover:scale-[1.02]"
        />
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

import { useState } from 'react';
import { Printer } from 'lucide-react';

interface ImageWithFallbackProps {
  src?: string;
  alt: string;
  category?: string;
  className?: string;
  imgClassName?: string;
}

export function ImageWithFallback({
  src,
  alt,
  category,
  className = '',
  imgClassName = '',
}: ImageWithFallbackProps) {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#EEF2F7] via-[#E2E8F0] to-[#DCE4F0] text-[#0B2D5B] p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Printer className="w-8 h-8 text-[#1351B4] mb-2 opacity-80" strokeWidth={1.6} />
        <p className="text-sm font-semibold text-[#0B2D5B] line-clamp-2 max-w-[200px]">{alt}</p>
        {category && <p className="text-xs text-slate-500 mt-1">{category}</p>}
      </div>
    );
  }

  return (
    <div className={`overflow-hidden bg-[#EEF2F7] ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setErrored(true)}
        className={`w-full h-full object-cover ${imgClassName}`}
      />
    </div>
  );
}

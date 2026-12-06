"use client";

import { useEffect, useState } from "react";
import { ImageSquare, ImageBroken } from "@phosphor-icons/react";

type Status = "loading" | "loaded" | "error" | "empty";

/// ProductImage (build plan §4.7): a product photo with loading / error / empty states that
/// match the final layout (same box, no circular spinners). Fills its parent — the caller
/// sets the box dimensions (e.g. `aspect-[4/3] sm:aspect-auto`).
export function ProductImage({
  src,
  alt,
  className = "",
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  const [status, setStatus] = useState<Status>(src ? "loading" : "empty");

  useEffect(() => {
    setStatus(src ? "loading" : "empty");
  }, [src]);

  return (
    <div
      className={`relative w-full overflow-hidden bg-surface-2 ${className}`}
      role="img"
      aria-label={alt}
    >
      {src ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            loading="lazy"
            onLoad={() => setStatus("loaded")}
            onError={() => setStatus("error")}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-150 ${
              status === "loaded" ? "opacity-100" : "opacity-0"
            }`}
          />
          {status === "loading" && (
            <div className="absolute inset-0 animate-pulse bg-surface-2" />
          )}
          {status === "error" && (
            <div className="absolute inset-0 grid place-items-center text-ink-2">
              <div className="flex flex-col items-center gap-1">
                <ImageBroken size={22} />
                <span className="text-xs">Image unavailable</span>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="absolute inset-0 grid place-items-center text-ink-2">
          <div className="flex flex-col items-center gap-1">
            <ImageSquare size={22} />
            <span className="text-xs">No image</span>
          </div>
        </div>
      )}
    </div>
  );
}

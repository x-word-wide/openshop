"use client";

import { useEffect, useState } from "react";
import { ImageSquare, ImageBroken } from "@phosphor-icons/react";

type Status = "loading" | "loaded" | "error" | "empty";

/// ProductImage (build plan §4.7): a product photo with loading / error / empty states
/// that match the final layout (same box, no circular spinners). Fills its parent — the
/// caller sets the box dimensions (e.g. `aspect-[16/10]`).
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
      className={`relative w-full overflow-hidden bg-gradient-to-br from-surface-2 via-surface-3/70 to-accent/10 ${className}`}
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
            className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-500 ${
              status === "loaded" ? "opacity-100" : "opacity-0"
            }`}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/35 via-transparent to-transparent" />
          {status === "loading" && (
            <div className="skeleton absolute inset-0 rounded-none" />
          )}
          {status === "error" && (
            <div className="absolute inset-0 grid place-items-center text-ink-2">
              <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-surface/70 px-4 py-3 text-xs">
                <ImageBroken size={22} />
                <span>Image unavailable</span>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="absolute inset-0 grid place-items-center text-ink-2">
          <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-surface/70 px-4 py-3 text-xs">
            <ImageSquare size={22} />
            <span>No image</span>
          </div>
        </div>
      )}
    </div>
  );
}

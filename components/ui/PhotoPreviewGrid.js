"use client";

import { useEffect, useState } from "react";

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function PhotoPreviewGrid({ files = [], onRemove, compact = false }) {
  const [previews, setPreviews] = useState([]);
  const [lightboxIdx, setLightboxIdx] = useState(null);

  useEffect(() => {
    const next = files.map((file) => ({
      file,
      url: URL.createObjectURL(file),
    }));
    setPreviews(next);
    setLightboxIdx((prev) => (prev !== null && prev >= next.length ? null : prev));

    return () => {
      for (const item of next) {
        URL.revokeObjectURL(item.url);
      }
    };
  }, [files]);

  if (previews.length === 0) return null;

  const activeLightbox = lightboxIdx !== null ? previews[lightboxIdx] : null;

  if (compact) {
    return (
      <div className="flex flex-wrap gap-2 pt-1.5">
        {previews.map((item, idx) => (
          <div
            key={`${item.file.name}-${idx}`}
            className="relative w-16 h-16 rounded-sm overflow-hidden border border-line bg-slate-100 shrink-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.url}
              alt={`Uploaded preview ${idx + 1}: ${item.file.name}`}
              className="w-full h-full object-cover"
            />
            {idx === 0 && (
              <span className="absolute bottom-0 inset-x-0 bg-navy-950/75 text-white text-[9px] font-bold text-center py-0.5">
                Primary
              </span>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="mt-3">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-bold text-navy-900">
            Uploaded Photo Preview ({previews.length}/3)
          </span>
          <span className="text-[11px] text-ink-400">
            Click any photo to enlarge and verify
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {previews.map((item, idx) => (
            <div
              key={`${item.file.name}-${idx}`}
              className="group relative rounded-md border border-line bg-white overflow-hidden shadow-sm"
            >
              <button
                type="button"
                onClick={() => setLightboxIdx(idx)}
                className="block w-full h-36 bg-slate-100 overflow-hidden cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-teal-500"
                title="Click to inspect full photo"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.url}
                  alt={`Uploaded preview ${idx + 1}: ${item.file.name}`}
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                />
              </button>

              <span className="absolute top-2 left-2 rounded-full bg-navy-950/80 text-white text-[10px] font-bold px-2 py-0.5 pointer-events-none">
                {idx === 0 ? "Primary" : `Photo ${idx + 1}`}
              </span>

              {onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(idx)}
                  aria-label={`Remove ${item.file.name}`}
                  className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/95 hover:bg-red-600 text-ink-700 hover:text-white border border-line hover:border-red-600 flex items-center justify-center text-xs font-bold shadow-sm transition-colors cursor-pointer"
                >
                  ✕
                </button>
              )}

              <div className="px-2.5 py-1.5 border-t border-line bg-paper flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-navy-900 truncate" title={item.file.name}>
                  {item.file.name}
                </span>
                <span className="text-[10px] text-ink-400 shrink-0">
                  {formatFileSize(item.file.size)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {activeLightbox && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxIdx(null)}
        >
          <div
            className="relative bg-white rounded-xl max-w-2xl w-full overflow-hidden shadow-2xl border border-line"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-line bg-paper">
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-navy-900 truncate">
                  {activeLightbox.file.name}
                </div>
                <div className="text-[11px] text-ink-400">
                  Photo {lightboxIdx + 1} of {previews.length}
                  {formatFileSize(activeLightbox.file.size)
                    ? ` · ${formatFileSize(activeLightbox.file.size)}`
                    : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                className="px-3 py-1.5 rounded-md border border-line bg-white text-xs font-bold text-ink-700 hover:bg-slate-50 cursor-pointer"
              >
                Close ✕
              </button>
            </div>
            <div className="bg-slate-900 flex items-center justify-center max-h-[75vh] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeLightbox.url}
                alt={activeLightbox.file.name}
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

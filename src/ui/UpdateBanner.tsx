import { useEffect, useState } from 'react';

const BUILD_ID: string = import.meta.env.VITE_BUILD_ID ?? 'dev';

/**
 * 手機瀏覽器常把分頁留著不重新載入（放一夜再打開還是舊版）。
 * 回到畫面時、以及每 5 分鐘，看一下網站上有沒有新版本，有就請玩家點一下更新。
 */
export function UpdateBanner({ onUpdate }: { onUpdate?: () => void }) {
  const [newer, setNewer] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV) return;
    let stopped = false;
    const check = async () => {
      if (stopped || document.hidden) return;
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { build?: string };
        if (data.build && data.build !== BUILD_ID) setNewer(true);
      } catch {
        /* 沒網路就下次再看 */
      }
    };
    const onVisible = () => {
      if (!document.hidden) void check();
    };
    const onShow = () => void check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onShow);
    const timer = window.setInterval(() => void check(), 5 * 60 * 1000);
    const first = window.setTimeout(() => void check(), 4000);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onShow);
      window.clearInterval(timer);
      window.clearTimeout(first);
    };
  }, []);

  if (!newer) return null;
  return (
    <button
      type="button"
      data-testid="update-banner"
      onClick={() => {
        onUpdate?.();
        window.location.reload();
      }}
      className="absolute top-16 left-1/2 z-50 -translate-x-1/2 rounded-full border-2 border-[#5a3e2b] bg-[#ffe08a] px-4 py-2 text-[13px] font-extrabold text-[#5a3e2b] shadow-lg max-sm:top-14"
    >
      🔄 有新版本，點一下更新（存檔會保留）
    </button>
  );
}

export const buildId = BUILD_ID;

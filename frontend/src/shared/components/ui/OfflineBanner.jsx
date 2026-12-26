import { useEffect, useState } from 'react';
import { WifiSlash, CheckCircle } from '@phosphor-icons/react';

export default function OfflineBanner() {
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [justReconnected, setJustReconnected] = useState(false);

  useEffect(() => {
    function goOnline() {
      setOnline(true);
      setJustReconnected(true);
      setTimeout(() => setJustReconnected(false), 3500);
    }
    function goOffline() {
      setOnline(false);
      setJustReconnected(false);
    }
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (online && !justReconnected) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-3 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-2 px-3 py-2 rounded-full text-xs font-medium shadow-lg border ${
        online
          ? 'bg-success-soft border-success/30 text-success-soft-foreground'
          : 'bg-destructive-soft border-destructive/30 text-destructive-soft-foreground'
      }`}
    >
      {online ? <CheckCircle size={13} weight="fill" /> : <WifiSlash size={13} weight="bold" />}
      {online ? 'Conexión restaurada' : 'Sin conexión a Internet'}
    </div>
  );
}

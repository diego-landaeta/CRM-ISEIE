import { useState, useEffect, useRef, useCallback } from 'react';
import { getConversations, type Conversation } from '../api/messages.api';

const POLL_INTERVAL = 15_000;

export default function useConversations() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  // Se vuelve a pedir cada 15 s: el fallo se borra solo en cuanto una carga sale bien.
  const [fallo, setFallo] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval>>();

  const fetch = useCallback(() => {
    getConversations(1, 50)
      .then(r => {
        if (!r.success) throw new Error(r.error || 'El servidor no ha respondido.');
        setConversations(r.data);
        setFallo(null);
      })
      .catch((e: Error) => setFallo(e?.message || 'El servidor no ha respondido.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetch();
    timer.current = setInterval(fetch, POLL_INTERVAL);

    const onVisibility = () => {
      if (document.hidden) {
        clearInterval(timer.current);
      } else {
        fetch();
        timer.current = setInterval(fetch, POLL_INTERVAL);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(timer.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetch]);

  return { conversations, loading, fallo, refetch: fetch };
}

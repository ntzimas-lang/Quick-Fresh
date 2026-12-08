import { useEffect, useRef } from 'react';
import { supabase } from '../api.js';

// Στέλνει τη θέση του οδηγού (GPS) όσο η εφαρμογή είναι ανοιχτή. Δεν εμφανίζει τίποτα.
export default function DriverTracker({ userId, name }) {
  const last = useRef(0);
  useEffect(() => {
    if (!userId || !('geolocation' in navigator)) return undefined;
    const send = (p) => {
      const now = Date.now();
      if (now - last.current < 15000) return;
      last.current = now;
      supabase.from('driver_locations').upsert({
        user_id: userId, name: name || null, lat: p.coords.latitude, lng: p.coords.longitude,
        accuracy: p.coords.accuracy, speed: p.coords.speed, updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' }).then(() => {}, () => {});
    };
    const id = navigator.geolocation.watchPosition(send, () => {}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [userId, name]);
  return null;
}

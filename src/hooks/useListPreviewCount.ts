import { useEffect, useState } from 'react';

export function useListPreviewCount() {
  const [screen] = useState(() => window.matchMedia('(min-width: 768px)'));
  const [count, setCount] = useState(() => screen.matches ? 6 : 3);
  useEffect(() => {
    const update = () => setCount(screen.matches ? 6 : 3);
    screen.addEventListener('change', update);
    return () => screen.removeEventListener('change', update);
  }, [screen]);
  return count;
}

import { useEffect, useState, type RefObject } from 'react';

/** True once the element has any part of it in view. */
export function useInView(node: RefObject<HTMLElement | null>) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!node.current) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(node.current);
    return () => observer.disconnect();
  }, [node]);
  return inView;
}

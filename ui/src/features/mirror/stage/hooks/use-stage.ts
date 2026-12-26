import { useCallback, useRef, useState } from 'react';
import type { Phone, Tile } from '../../phones/types/phone.types';

/** The phones on screen, in order, and the picture each one gives. */
export function useStage() {
  const [on, setOn] = useState<Phone[]>([]);
  const tiles = useRef(new Map<string, Tile>());
  const [liveCount, setLiveCount] = useState(0);
  // The order as of now: two requests in a row see each other before the screen repaints.
  const order = useRef(on);
  const place = useCallback((next: Phone[]) => { order.current = next; setOn(next); }, []);
  const ordered = () => order.current.flatMap(phone => tiles.current.get(phone.id) ?? []);
  const onTile = useCallback((id: string, tile: Tile | null) => {
    if (tile) tiles.current.set(id, tile); else tiles.current.delete(id);
    setLiveCount([...tiles.current.values()].filter(item => item.live).length);
  }, []);
  const isLive = (id: string) => Boolean(tiles.current.get(id)?.live);
  const has = (id: string) => order.current.some(phone => phone.id === id);
  return {
    on, liveCount, onTile, ordered, isLive, has,
    count: () => order.current.length,
    add: (phone: Phone) => place([...order.current, phone]),
    remove: (id: string) => place(order.current.filter(phone => phone.id !== id)),
    swap: () => place([...order.current].reverse()),
    allLive: () => order.current.length > 0 && order.current.every(phone => isLive(phone.id)),
    /** What is on screen, and which phones still have no picture: the agent never takes a phone that is opening for one that shows. */
    showing: () => {
      const opening = order.current.filter(phone => !isLive(phone.id)).map(phone => phone.name);
      return { showing: order.current.map(phone => phone.name), ...(opening.length ? { opening } : {}) };
    },
  };
}
export type Stage = ReturnType<typeof useStage>;

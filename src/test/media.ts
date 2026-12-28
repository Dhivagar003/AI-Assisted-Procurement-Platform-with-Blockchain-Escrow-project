/** Test helper: make window.matchMedia answer like a device of the given width and pointer. */
export function setDevice({ width, pointer = 'fine' }: { width: number; pointer?: 'fine' | 'coarse' }) {
  const matches = (q: string) => {
    let ok = true;
    for (const [, kind, px] of q.matchAll(/\((max|min)-width:\s*([\d.]+)px\)/g)) ok &&= kind === 'max' ? width <= Number(px) : width >= Number(px);
    if (/pointer:\s*fine/.test(q)) ok &&= pointer === 'fine';
    if (/pointer:\s*coarse/.test(q)) ok &&= pointer === 'coarse';
    if (/hover:\s*hover/.test(q)) ok &&= pointer === 'fine';
    if (/prefers-reduced-motion/.test(q)) ok = false;
    return ok;
  };
  Object.defineProperty(window, 'matchMedia', {
    writable: true, configurable: true,
    value: (query: string) => ({ matches: matches(query), media: query, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false }),
  });
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
}

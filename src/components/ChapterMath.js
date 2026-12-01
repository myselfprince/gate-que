'use client';

import { useEffect, useRef } from 'react';
import { loadMath, observeMath } from './mock/MockQuestion';

function MathContent({ as: Component, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    let disposed = false;
    let math;
    const render = () => {
      loadMath().then(renderer => {
        if (disposed) return;
        math = renderer;
        return math.typesetPromise([node]);
      }).catch(error => { if (!disposed) console.error('Math rendering failed:', error); });
    };
    const stop = typeof IntersectionObserver === 'undefined' ? render() : observeMath(node, render);
    return () => { disposed = true; stop?.(); math?.typesetClear([node]); };
  }, []);
  return <Component ref={ref}>{children}</Component>;
}

export default function ChapterMath({ text = '', as = 'span', children }) {
  return /\$|\\[([]/.test(text) ? <MathContent as={as} key={text}>{children}</MathContent> : children;
}

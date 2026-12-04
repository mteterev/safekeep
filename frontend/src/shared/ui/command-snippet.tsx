'use client';

import { useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';

export function CommandSnippet({ label, content, preview = content }: { label: string; content: string; preview?: string }) {
  const [result, setResult] = useState('');
  const snippet = useRef<HTMLPreElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setResult('Скопировано');
    } catch {
      setResult('Скопируйте выделенное');
      requestAnimationFrame(() => {
        if (!snippet.current) return;
        const range = document.createRange();
        range.selectNodeContents(snippet.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      });
    }
  }

  return <div className="command">
    <div className="command-header"><strong>{label}</strong><Button type="button" onClick={copy}>{result || 'Копировать'}</Button></div>
    <pre ref={snippet} tabIndex={0}>{result === 'Скопируйте выделенное' ? content : preview}</pre>
  </div>;
}

import { useState } from 'react';
import { linkify } from '../lib/linkify';

/** クリックで編集できるコメント。空にして保存すると上書きを削除して元のコメントに戻る */
export function EditableComment({ value, original, onSave }: {
  value?: string;
  original?: string;
  /** 指定しないと読み取り専用 */
  onSave?: (comment: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');

  const save = async () => {
    if (draft === null || !onSave) return;
    try {
      await onSave(draft.trim());
      setError('');
      setDraft(null);
    } catch {
      setError('保存に失敗しました');
    }
  };

  if (draft === null) {
    return (
      <span className="comment-view">
        <span className="comment-text">
          {linkify(value ?? '').map((s, i) => s.url
            ? <a key={i} href={s.text} target="_blank" rel="noopener noreferrer">{s.text}</a>
            : s.text)}
        </span>
        {value !== original && <span className="muted" title={`元のコメント: ${original ?? ''}`}> (編集済)</span>}{' '}
        {onSave && <button className="link" onClick={() => setDraft(value ?? '')}>編集</button>}
      </span>
    );
  }
  return (
    <span className="comment-edit">
      <textarea
        autoFocus
        rows={Math.max(3, draft.split('\n').length)}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // IME変換中のEnter/Escは変換操作なので無視する
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          // Enterは改行。保存はCtrl+Enter (macOSはCmd+Enter)
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
      <button onClick={save}>保存</button>
      <button onClick={() => setDraft(null)}>取消</button>
      {error && <span className="badge error">{error}</span>}
    </span>
  );
}

import { useState } from 'react';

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
        {value}
        {value !== original && <span className="muted" title={`元のコメント: ${original ?? ''}`}> (編集済)</span>}{' '}
        {onSave && <button className="link" onClick={() => setDraft(value ?? '')}>編集</button>}
      </span>
    );
  }
  return (
    <span className="comment-edit">
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // IME変換中のEnter/Escは変換操作なので無視する
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
      <button onClick={save}>保存</button>
      <button onClick={() => setDraft(null)}>取消</button>
      {error && <span className="badge error">{error}</span>}
    </span>
  );
}

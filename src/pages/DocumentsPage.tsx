import React, { useState } from 'react';
import { Camera, CheckCircle2, FileImage, Receipt, ShoppingCart, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { saveEntity, softDeleteEntity } from '../db/database';
import type { DocumentItem } from '../types/domain';
import { formatDateRu, nowLocalIso, uid } from '../utils/finance';

export function DocumentsPage() {
  const { documents, currentStaff, setPage, setQuickModal, notify } = useApp();
  const [tab, setTab] = useState<'all' | 'orphan' | 'linked'>('all');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<DocumentItem['kind']>('invoice');

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const now = nowLocalIso();
      const doc: DocumentItem = {
        id: uid('doc'),
        title: title.trim() || file.name.replace(/\.[^.]+$/, ''),
        kind,
        imageDataUrl: String(reader.result || ''),
        date: now,
        staffName: currentStaff.name,
        createdAt: now,
        updatedAt: now,
      };
      await saveEntity('documents', doc);
      notify(`Документ «${doc.title}» сохранён офлайн!`);
      setTitle('');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const filtered = documents
    .filter((d) => {
      if (tab === 'orphan') return !d.linkedTxId;
      if (tab === 'linked') return Boolean(d.linkedTxId);
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Документы и Фото накладных</h1>
        <p className="text-xs text-[var(--ink-muted)]">
          Храните фото бумажных накладных, чеков и страниц старой тетради локально в IndexedDB — доступны даже без интернета
        </p>
      </div>

      {/* Upload Box */}
      <div className="dp-card p-5 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-semibold mb-1">Название / подпись к фото</label>
          <input
            className="dp-input"
            placeholder="Например: Накладная Кант-Цемент от 10.12 или стр. 4 тетради"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Тип</label>
          <select className="dp-input" value={kind} onChange={(e) => setKind(e.target.value as DocumentItem['kind'])}>
            <option value="invoice">Накладная</option>
            <option value="receipt">Чек расхода</option>
            <option value="notebook">Старая тетрадь</option>
            <option value="other">Другое</option>
          </select>
        </div>
        <label className="px-4 py-2.5 dp-btn-primary text-xs sm:text-sm flex items-center gap-2 cursor-pointer">
          <Camera className="w-4 h-4" />
          <span>Загрузить / Снять фото</span>
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handleUpload} />
        </label>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        {(
          [
            { id: 'all', label: `Все (${documents.length})` },
            { id: 'orphan', label: `Без записи (${documents.filter((d) => !d.linkedTxId).length})` },
            { id: 'linked', label: `С записью (${documents.filter((d) => d.linkedTxId).length})` },
          ] as const
        ).map((tItem) => (
          <button
            key={tItem.id}
            onClick={() => setTab(tItem.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
              tab === tItem.id ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)] border border-[var(--line)]'
            }`}
          >
            {tItem.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="dp-card p-10 text-center space-y-2">
          <FileImage className="w-10 h-10 text-[var(--green)] mx-auto opacity-60" />
          <div className="font-bold text-sm">Фото документов пока нет</div>
          <p className="text-xs text-[var(--ink-muted)]">
            Загрузите фото чека или бумажной накладной — само фото не меняет долги, пока вы не проведёте запись.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((doc) => (
            <div key={doc.id} className="dp-card overflow-hidden flex flex-col">
              <div className="h-48 bg-[var(--surface-soft)] border-b border-[var(--line)] flex items-center justify-center overflow-hidden">
                <img src={doc.imageDataUrl} alt={doc.title} className="w-full h-full object-cover" />
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm truncate">{doc.title}</span>
                    {doc.linkedTxId ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--success-bg)] text-[var(--success-ink)] flex items-center gap-1 shrink-0">
                        <CheckCircle2 className="w-3 h-3" /> Привязан
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--warn-bg)] text-[var(--warn-ink)] shrink-0">
                        Без записи
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--ink-muted)] mt-1">
                    {formatDateRu(doc.date, true)} · {doc.staffName}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--line)]">
                  {!doc.linkedTxId ? (
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => setPage('pos')}
                        className="px-2.5 py-1.5 dp-btn-primary text-[11px] flex items-center gap-1"
                      >
                        <ShoppingCart className="w-3 h-3" /> Продажа
                      </button>
                      <button
                        onClick={() => setQuickModal({ kind: 'expense', documentId: doc.id })}
                        className="px-2.5 py-1.5 dp-btn-secondary text-[11px] flex items-center gap-1"
                      >
                        <Receipt className="w-3 h-3" /> Расход
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--ink-muted)]">Проведено в учёте</span>
                  )}
                  <button
                    onClick={() =>
                      void softDeleteEntity('documents', doc.id, {
                        actorName: currentStaff.name,
                        actorRole: currentStaff.role,
                        summary: `Удалён документ: ${doc.title}`,
                      })
                    }
                    className="p-1.5 rounded-lg hover:bg-[var(--danger-bg)] text-[var(--danger-ink)] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

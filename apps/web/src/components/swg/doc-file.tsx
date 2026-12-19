'use client';

/**
 * The drawing file of a unit document revision: open it, or attach it (PDF,
 * picture or CAD) so that the steps of the unit open it. A revision approved
 * for construction keeps its file; a changed drawing is a new revision.
 */
import { useRef, useState } from 'react';
import { FileText, Loader2, Paperclip } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { useTx } from '@/lib/swg';
import { Viewer } from '@/components/swg/step-guide';

export function DocFile({ revisionId, file, locked, onDone }: {
  revisionId?: string | null;
  file?: { id: string; originalName: string; mimeType: string; size?: number } | null;
  locked?: boolean;
  onDone?: () => void;
}) {
  const { tx } = useTx();
  const may = useAuthStore((s) => s.hasPermission)('engineering:write');
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const send = useAction(async (f: File) => {
    const fd = new FormData();
    fd.append('file', f);
    return api.upload(`/production/documents/revisions/${revisionId}/file`, fd);
  }, { success: tx('Drawing attached'), onDone: () => onDone?.() });

  if (!revisionId) return <span className="text-[11px] text-muted-foreground">{tx('Save first')}</span>;
  return (
    <span className="flex items-center gap-1.5 min-w-0">
      {file ? (
        <button type="button" onClick={() => setOpen(0)} className="inline-flex items-center gap-1 min-w-0 text-xs font-medium text-brand-700 dark:text-brand-300 hover:underline" title={file.originalName}>
          <FileText className="w-3.5 h-3.5 shrink-0" /><span className="truncate max-w-[140px]">{file.originalName}</span>
        </button>
      ) : <span className="text-[11px] text-muted-foreground">{tx('No file')}</span>}
      {may && !locked && (
        <>
          <input ref={input} type="file" className="hidden" accept="application/pdf,image/*,.dwg,.dxf,.step,.stp,.igs,.iges,.glb,.gltf" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) send.mutate(f); }} />
          <button type="button" onClick={() => input.current?.click()} disabled={send.isPending} aria-label={file ? tx('Replace the file') : tx('Attach the file')} title={file ? tx('Replace the file') : tx('Attach the file')}
            className="shrink-0 h-7 w-7 rounded-md border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-50">
            {send.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Paperclip className="w-3.5 h-3.5" />}
          </button>
        </>
      )}
      {file && <Viewer items={[{ media: { ...file, kind: 'DRAWING' }, title: file.originalName }]} index={open} onIndex={setOpen} />}
    </span>
  );
}

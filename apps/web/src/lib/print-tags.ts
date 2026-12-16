import { api } from '@/services/api.client';

export interface TagLabel { unitId: string; serialNo: string | null; lotNo: string | null; itemNo: string; description: string; code: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Open the print window at once, inside the click, so pop-up blockers allow it. */
export function openTagWindow(): Window | null {
  const win = window.open('', '_blank', 'width=900,height=700');
  win?.document.write('<!doctype html><title>Tags</title><p style="font:14px Arial">…</p>');
  return win;
}

/**
 * Fill the print window with unique device tags (client answer 9): one label per unit with
 * its QR (SWG360:IU:<serial>), serial and item. The QR images are drawn by the API.
 */
export async function printTags(win: Window | null, labels: TagLabel[], title: string) {
  if (!win || win.closed) throw new Error('Allow pop-ups to print the tags');
  const svgs = await Promise.all(labels.map((l) => api.get<{ svg: string }>('/trace/qr', { params: { text: l.code } }).then((r) => r.svg).catch(() => '')));
  const cells = labels.map((l, i) => `
    <div class="tag"><div class="qr">${svgs[i]}</div>
      <div class="txt"><b>${esc(l.serialNo ?? l.lotNo ?? '')}</b><span>${esc(l.itemNo)}</span><small>${esc(l.description)}</small></div></div>`).join('');
  win.document.open();
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:Arial,sans-serif;margin:8mm} h1{font-size:13px;margin:0 0 4mm}
    .grid{display:grid;grid-template-columns:repeat(3,62mm);gap:3mm}
    .tag{border:1px solid #333;border-radius:2mm;padding:2mm;display:flex;gap:2mm;align-items:center;height:26mm;break-inside:avoid}
    .qr{width:22mm;height:22mm;flex:none}.qr svg{width:100%;height:100%}
    .txt{display:flex;flex-direction:column;font-size:9pt;line-height:1.25;overflow:hidden}.txt b{font-size:10pt}.txt small{font-size:7pt;color:#444}
    @media print{h1{display:none}body{margin:5mm}}
  </style></head><body><h1>${esc(title)}</h1><div class="grid">${cells}</div>
  <script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
  win.document.close();
}

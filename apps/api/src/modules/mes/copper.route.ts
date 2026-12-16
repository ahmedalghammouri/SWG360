import type { CopperOpType } from '@prisma/client';

/** A measured value from the drawing, with its tolerance. */
export type CopperTol = { nominal: number; tol: number; unit: string; label: string };

export interface CopperStep {
  type: CopperOpType;
  /** The client's copper task code (CS-xx) or busbar step (BB-xx). */
  step: string;
  name: string;
  nameAr: string;
  /** Machine code from the machine register; null for bench work. */
  machine: string | null;
  /** Standard minutes for a batch of ten pieces. */
  std: number;
  params?: Record<string, CopperTol>;
  /** Done outside the plant (Steel Center or a vendor), tracked as a service request (CS-17, CS-23). */
  outsourced?: boolean;
}

const STEPS: Record<string, CopperStep> = {
  CNC_PROGRAM: { type: 'CNC_PROGRAM', step: 'CS-07', name: 'Load CNC program from drawing', nameAr: 'تحميل برنامج CNC من المخطط', machine: null, std: 10 },
  CUT: { type: 'CUT', step: 'CS-08', name: 'Cut bars to length', nameAr: 'قص القضبان بالطول', machine: 'CU-CNC-01', std: 30, params: { lengthMm: { nominal: 980, tol: 1, unit: 'mm', label: 'Cut length' } } },
  PUNCH: { type: 'PUNCH', step: 'CS-09', name: 'Punch / drill hole pattern', nameAr: 'تخريم / ثقب نمط الثقوب', machine: 'CU-CNC-01', std: 40, params: { holePitch: { nominal: 50, tol: 0.5, unit: 'mm', label: 'Hole pitch' } } },
  BEND: { type: 'BEND', step: 'CS-10', name: 'Bend to approved dimensions', nameAr: 'الثني حسب الأبعاد المعتمدة', machine: 'CU-BND-01', std: 45, params: { angle: { nominal: 90, tol: 1, unit: '°', label: 'Bend angle' } } },
  GRIND_DEBURR: { type: 'GRIND_DEBURR', step: 'CS-11', name: 'Grind and deburr edges', nameAr: 'الجلخ وإزالة زوائد الحواف', machine: 'CU-GRD-01', std: 20 },
  TAP: { type: 'TAP', step: 'CS-12', name: 'Tap threaded holes', nameAr: 'قلوظة الثقوب', machine: null, std: 15 },
  MILL_CHAMFER: { type: 'MILL_CHAMFER', step: 'CS-16', name: 'Round milling and chamfer', nameAr: 'التفريز الدائري وشطف الحواف', machine: 'CU-MIL-01', std: 20 },
  SHOT_BLAST: { type: 'SHOT_BLAST', step: 'CS-13', name: 'Shot blasting at the Steel Center', nameAr: 'السفع بالحبيبات في مركز الحديد', machine: null, std: 0, outsourced: true },
  EPOXY_COAT: { type: 'EPOXY_COAT', step: 'CS-14', name: 'Epoxy coating', nameAr: 'الطلاء بالإيبوكسي', machine: null, std: 60, params: { coating: { nominal: 300, tol: 100, unit: 'µm', label: 'Coating thickness' } } },
  TIN_PLATE: { type: 'TIN_PLATE', step: 'CS-15', name: 'Tin plating', nameAr: 'الطلاء بالقصدير', machine: 'PLT-01', std: 90, params: { thickness: { nominal: 12, tol: 4, unit: 'µm', label: 'Plating thickness' } } },
  SILVER_PLATE: { type: 'SILVER_PLATE', step: 'CS-15', name: 'Silver plating', nameAr: 'الطلاء بالفضة', machine: 'PLT-01', std: 90, params: { thickness: { nominal: 8, tol: 3, unit: 'µm', label: 'Plating thickness' } } },
  CLEAN_BUFF: { type: 'CLEAN_BUFF', step: 'CS-18', name: 'Clean and buff', nameAr: 'التنظيف والتلميع', machine: null, std: 15 },
  INSPECT: { type: 'INSPECT', step: 'BB-08', name: 'Dimensional and visual inspection', nameAr: 'الفحص البُعدي والبصري', machine: null, std: 20 },
  PACK: { type: 'PACK', step: 'CS-19', name: 'Pack and label busbar set', nameAr: 'تغليف وترقيم طقم القضبان', machine: null, std: 10 },
  TRANSFER: { type: 'TRANSFER', step: 'BB-09', name: 'Transfer to panel completion area', nameAr: 'النقل لمنطقة استكمال اللوحات', machine: null, std: 5 },
};

/** Finishes the copper shop applies: TIN, SILVER, EPOXY, BARE, or a combination such as TIN+EPOXY. */
export const COPPER_FINISHES = ['TIN', 'SILVER', 'EPOXY', 'BARE', 'TIN+EPOXY', 'SILVER+EPOXY'] as const;

/**
 * The busbar route for a finish, on the client's copper task list (SOR §11.2):
 * CNC program, cut, punch, bend, grind, tap, chamfer; then the surface
 * treatment the drawing asks for (shot blasting at the Steel Center before
 * epoxy, epoxy coating, tin or silver plating of the joints); clean and buff,
 * inspection, packing and transfer.
 */
export function copperRoute(finish = 'TIN'): CopperStep[] {
  const f = finish.toUpperCase();
  const surface: CopperStep[] = [];
  if (f.includes('EPOXY')) surface.push(STEPS.SHOT_BLAST, STEPS.EPOXY_COAT);
  if (f.includes('SILVER')) surface.push(STEPS.SILVER_PLATE);
  else if (f.includes('TIN')) surface.push(STEPS.TIN_PLATE);
  return [
    STEPS.CNC_PROGRAM, STEPS.CUT, STEPS.PUNCH, STEPS.BEND, STEPS.GRIND_DEBURR, STEPS.TAP, STEPS.MILL_CHAMFER,
    ...surface,
    STEPS.CLEAN_BUFF, STEPS.INSPECT, STEPS.PACK, STEPS.TRANSFER,
  ];
}

/** Arabic names of the copper steps, by English name (for records written before this table existed). */
export const COPPER_STEP_AR: Record<string, string> = Object.fromEntries(Object.values(STEPS).map((s) => [s.name, s.nameAr]));

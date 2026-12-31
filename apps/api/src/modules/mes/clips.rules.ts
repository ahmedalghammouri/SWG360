/**
 * Camera clips: the rules that need no database.
 *
 * A clip is the short video a camera kept of one event: a safety alert, or a
 * vision inspection of a unit. It is stored as an attachment of that record
 * (entity type SafetyAlert or VisionInspection, kind VIDEO), one clip a record.
 *
 * Footage shows people, so it is kept apart from ordinary attachments: it is
 * served only by the clip routes (who may see it, who may take it out, every
 * opening and every export in the audit trail) and it leaves the store when
 * the retention period of its camera is over.
 */

/** The entity types that hold camera footage. The general attachment routes never serve them. */
export const FOOTAGE_ENTITY_TYPES = ['SafetyAlert', 'VisionInspection'] as const;
export type FootageEntity = (typeof FOOTAGE_ENTITY_TYPES)[number];

export type ClipTarget = 'alert' | 'inspection';
export const CLIP_ENTITY: Record<ClipTarget, FootageEntity> = { alert: 'SafetyAlert', inspection: 'VisionInspection' };
export const CLIP_TARGET: Record<FootageEntity, ClipTarget> = { SafetyAlert: 'alert', VisionInspection: 'inspection' };

/** A clip is the seconds around one event, not a recording of the shift. */
export const CLIP_MAX_BYTES = 60 * 1024 * 1024;

/** What marks a clip of the sample plant: a generated scene from the library, footage of no real place and of nobody. */
export const SAMPLE_NOTE = 'SAMPLE';

export interface ClipType { ext: 'mp4' | 'webm'; mime: 'video/mp4' | 'video/webm' }

/** Files that open with an `ftyp` box and are not a video a browser plays: pictures, sound, QuickTime. */
const NOT_VIDEO = new Set(['heic', 'heix', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis', 'M4A ', 'M4B ', 'M4P ', 'qt  ', 'crx ']);

/** What a file is, by its first bytes and never by its name: an MP4 (its `ftyp` box) or a WebM (its EBML header). */
export function sniffClip(b: Uint8Array): ClipType | null {
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
    return NOT_VIDEO.has(brand) ? null : { ext: 'mp4', mime: 'video/mp4' };
  }
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    // the same header opens every Matroska file: the document type says which it is
    const head = Buffer.from(b.subarray(0, Math.min(b.length, 64))).toString('latin1');
    return head.includes('webm') ? { ext: 'webm', mime: 'video/webm' } : null;
  }
  return null;
}

export interface Retention { code: string; retentionDays: number; action: string }

/**
 * The day footage leaves the store: `retentionDays` after the event, under a
 * policy whose action is to delete. A camera with no such policy keeps its
 * clips with the record they belong to.
 */
export function keptUntil(eventAt: Date, policy: Retention | null | undefined): Date | null {
  if (!policy || policy.action !== 'DELETE' || !(policy.retentionDays > 0)) return null;
  return new Date(eventAt.getTime() + policy.retentionDays * 86_400_000);
}

export interface ClipFacts {
  id: string;
  /** a library sample: footage of nobody, so no retention period applies */
  sample: boolean;
  eventAt: Date;
  /** the event is still being handled: its clip is needed until it is closed */
  open: boolean;
  policy: Retention | null;
}

/** The clips whose time is over. Never a sample, and never the clip of an event that is still open. */
export function overdue(clips: ClipFacts[], now: Date): string[] {
  return clips
    .filter((c) => {
      if (c.sample || c.open) return false;
      const until = keptUntil(c.eventAt, c.policy);
      return until != null && until.getTime() <= now.getTime();
    })
    .map((c) => c.id);
}

/** A safety alert is open until it is closed or found to be a false alarm. */
export const alertOpen = (status: string) => status !== 'CLOSED' && status !== 'FALSE_POSITIVE';

/**
 * The library clip that shows a kind of event; null where the library has none.
 * The zone clip shows an entry with no permit in force, so an entry under a
 * permit (an alert kept for information) has no sample.
 */
export function sampleFile(target: ClipTarget, alertType?: string | null, severity?: string | null): string | null {
  if (target === 'inspection') return 'clip-vision-device.mp4';
  if (alertType === 'ZONE_INTRUSION') return severity === 'INFO' ? null : 'clip-zone-intrusion.mp4';
  if (alertType === 'PPE_MISSING') return 'clip-ppe-missing.mp4';
  return null;
}

/** Every clip the library holds: the names a stored sample can carry. */
export const SAMPLE_FILES = ['clip-zone-intrusion.mp4', 'clip-ppe-missing.mp4', 'clip-vision-device.mp4'] as const;

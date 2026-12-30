import { ForbiddenException } from '@nestjs/common';

import { refuseFootage } from './data.rules';

describe('refuseFootage: camera footage is not a record to edit by hand', () => {
  const clip = { entityType: 'SafetyAlert', kind: 'VIDEO' };
  const inspectionClip = { entityType: 'VisionInspection', kind: 'VIDEO' };
  const drawing = { entityType: 'Document', kind: 'PDF' };

  it('leaves ordinary attachments and every other table alone', () => {
    expect(() => refuseFootage('Attachment', drawing, { title: 'GA drawing rev B' })).not.toThrow();
    expect(() => refuseFootage('Attachment', null, drawing)).not.toThrow();
    expect(() => refuseFootage('SafetyAlert', clip)).not.toThrow();
  });

  it('refuses to change or delete the record of a clip', () => {
    expect(() => refuseFootage('Attachment', clip, { title: 'renamed' })).toThrow(ForbiddenException);
    expect(() => refuseFootage('Attachment', inspectionClip)).toThrow(ForbiddenException);
  });

  it('refuses to move a clip to another record, which would let the general file route serve it', () => {
    expect(() => refuseFootage('Attachment', clip, { entityType: 'Document' })).toThrow(ForbiddenException);
  });

  it('refuses to make a clip record, or to turn another attachment into one', () => {
    expect(() => refuseFootage('Attachment', null, { entityType: 'SafetyAlert', storageKey: 'x' })).toThrow(ForbiddenException);
    expect(() => refuseFootage('Attachment', drawing, { entityType: 'VisionInspection' })).toThrow(ForbiddenException);
  });
});

import { clipBitrate, clipFrame, clipName, clock, fileSize } from './clip-file';

describe('the frame of an exported clip', () => {
  it('enlarges a small clip to 1280 across and adds the band and the strip around the picture', () => {
    expect(clipFrame(960, 540)).toEqual({ width: 1280, height: 798, band: 48, foot: 30, picture: { width: 1280, height: 720 } });
  });

  it('keeps an HD clip as it is', () => {
    expect(clipFrame(1280, 720)).toEqual({ width: 1280, height: 798, band: 48, foot: 30, picture: { width: 1280, height: 720 } });
  });

  it('brings a Full HD clip down until the whole frame holds no more than Full HD', () => {
    const f = clipFrame(1920, 1080);
    expect(f.width).toBe(1824);
    expect(f.picture).toEqual({ width: 1824, height: 1026 });
    expect(f.height).toBe(f.band + f.picture.height + f.foot);
    expect(f.width * f.height).toBeLessThanOrEqual(1920 * 1080);
    // the next size up would not fit
    expect(1856 * (70 + 1044 + 44)).toBeGreaterThan(1920 * 1080);
  });

  it('keeps the shape of the clip, upright ones included, with even sizes for the encoder', () => {
    for (const [w, h] of [[1080, 1920], [640, 480], [3840, 2160], [704, 576], [1281, 719]]) {
      const f = clipFrame(w, h);
      expect(Math.abs(f.picture.height / f.picture.width - h / w)).toBeLessThan(0.004);
      for (const n of [f.width, f.height, f.band, f.foot, f.picture.height]) expect(n % 2).toBe(0);
      expect(f.width * f.height).toBeLessThanOrEqual(1920 * 1080);
      expect(f.band).toBeGreaterThanOrEqual(18);
    }
  });

  it('gives a usable frame when the clip has not said its size yet', () => {
    expect(clipFrame(0, 0)).toEqual(clipFrame(1280, 720));
  });

  it('gives more bits to a larger frame, inside sensible ends', () => {
    expect(clipBitrate(clipFrame(960, 540))).toBe(1280 * 798 * 5);
    expect(clipBitrate(clipFrame(1920, 1080))).toBe(10_000_000);
    expect(clipBitrate({ width: 480, height: 320, band: 18, foot: 12, picture: { width: 480, height: 290 } })).toBe(3_000_000);
  });
});

describe('the name of the file', () => {
  const at = new Date('2026-12-23T04:00:00Z');

  it('carries the alert, the camera and the day and hour of the event at the plant', () => {
    expect(clipName('SA-0002', 'CAM-HVT-01', at, 'mp4', 'Asia/Riyadh')).toBe('Industry360-clip-SA-0002-CAM-HVT-01-20261223-0700.mp4');
  });

  it('writes midnight as 00 and stays plain for a unit serial, a camera with spaces, or none', () => {
    expect(clipName('12579M001', 'CAM QC/01', new Date('2026-12-22T21:05:00Z'), 'webm', 'Asia/Riyadh')).toBe('Industry360-clip-12579M001-CAM-QC-01-20261223-0005.webm');
    expect(clipName('SA-0007', null, at, 'mp4', 'UTC')).toBe('Industry360-clip-SA-0007-20261223-0400.mp4');
    expect(clipName('تنبيه 9', 'كاميرا', at, 'mp4', 'UTC')).toBe('Industry360-clip-9-20261223-0400.mp4');
  });
});

describe('small words', () => {
  it('writes a length as minutes and seconds', () => {
    expect([0, 7.9, 65, 600, NaN, -3].map(clock)).toEqual(['0:00', '0:07', '1:05', '10:00', '0:00', '0:00']);
  });

  it('writes a size in KB or MB', () => {
    expect([0, 300, 287106, 1024 * 1024, 2.4 * 1024 * 1024].map(fileSize)).toEqual(['0 KB', '1 KB', '280 KB', '1.0 MB', '2.4 MB']);
  });
});

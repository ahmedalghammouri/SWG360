/**
 * The file of a twin recording: the frame of the video, the name of the file,
 * and the two repairs to what a browser's recorder writes.
 *
 * The two samples below are real recordings of a 64 by 36 picture made by
 * Chromium's recorder: an MP4 written in two fragments, and a WebM with no
 * length. They are what the repairs are for, so they are what is tested.
 */
import { flattenMp4, flattened, recordName, videoFrame, videoSize, viewfinder, webmDurationPatch, withWebmDuration } from './record-file';

const MP4 = [
  'AAAAJGZ0eXBpc29tAAACAGlzb21pc282aXNvMmF2YzFtcDQxAAACy21vb3YAAAB4bXZoZAEAAAAAAAAA51lfugAAAADnWV+6AAAD6AAAAAAAAA5zAAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAA',
  'AAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAIjdHJhawAAAGh0a2hkAQAAAwAAAADnWV+6AAAAAOdZX7oAAAABAAAAAAAAAAAAAA5zAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAA',
  'AAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAABAAAAAJAAAAAABs21kaWEAAAAsbWRoZAEAAAAAAAAA51lfugAAAADnWV+6AAB1MAAAAAAAAA5zVcQAAAAAAC1oZGxyAAAAAAAAAAB2aWRlAAAAAAAAAAAAAAAA',
  'VmlkZW9IYW5kbGVyAAAAAVJtaW5mAAAAFHZtaGQAAAABAAAAAAAAAAAAAAAlZGluZgAAAB1kcmVmAAAAAAAAAAEAAAANdXJsIAAAAAEAAAABEXN0YmwAAAAQc3RzYwAAAAAAAAAAAAAAEHN0dHMAAAAAAAAAAAAA',
  'ABRzdHN6AAAAAAAAAAAAAAAAAAAAEHN0Y28AAAAAAAAAAAAAAMVzdHNkAAAAAAAAAAEAAAC1YXZjMQAAAAAAAAABAAAAAQAAAAAAAAAAAAAAAABAACQASAAAAEgAAAAAAAAAAQtBVkMxIENvZGluZwAAAAAAAAAA',
  'AAAAAAAAAAAAAAAAABj//wAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAAAAAAAAAAAAAChhdmNDAULACv/hABFnQsAKjGhHeebgIaAg8IhGoAEABGjOPIAAAAATY29scm5jbHgAAQANAAGAAAAAKG12ZXgA',
  'AAAgdHJleAAAAAAAAAABAAAAAQAAAAAAAAAAAAAAAAAAA4htb29mAAAAEG1maGQAAAAAAAAAAQAAA3B0cmFmAAAAFHRmaGQAAgAgAAAAAQEBAAAAAAAUdGZkdAEAAAAAAAAAAAAAAAAAA0B0cnVuAQADBQAAAGUA',
  'AAOQAgAAAAAAA+oAAAA9AAAD7QAAAE0AAAPkAAAAHwAAA+cAAAApAAAD6gAAACEAAAPqAAAAHAAAA+QAAAAgAAAD7QAAABYAAAPkAAAAEAAAA+cAAABoAAAD6gAAACkAAAPnAAAAGAAAA+oAAAAtAAAD6gAAABsA',
  'AAPkAAAAEwAAA+cAAAAxAAAD7QAAAA8AAAPkAAAAEQAAA+cAAAAcAAAD5wAAAMEAAAPqAAAAOQAAA+cAAAAbAAAD6gAAAA8AAAPnAAAADwAAA+cAAAATAAAD6gAAAA8AAAPnAAAADwAAA+oAAAARAAAD6gAAAMEA',
  'AAPkAAAANAAAA+cAAAASAAAD6gAAABQAAAPnAAAAEwAAA+oAAAASAAAD5wAAAA8AAAPkAAAADwAAA+oAAAARAAAD5wAAALgAAAPnAAAARgAAA+oAAAARAAAD7QAAABIAAAPnAAAAEAAAA+QAAAAPAAAD6gAAABQA',
  'AAPkAAAAEAAAA+oAAAARAAAD7QAAAA8AAAPkAAAAwAAAA+cAAAA9AAAD7QAAABUAAAPnAAAADwAAA+QAAAAPAAAD5wAAABMAAAPqAAAAEAAAA+cAAAAPAAAD5wAAABEAAAPnAAAAwQAAA+cAAAA0AAAD6gAAABIA',
  'AAPqAAAAGQAAA+cAAAAPAAAD7QAAABIAAAPkAAAADwAAA+cAAAAPAAAD6gAAABEAAAPqAAAAuQAAA+oAAABEAAAD4AAAABMAAAPqAAAAFgAAA+cAAAAQAAAD7QAAABAAAAPnAAAAEwAAA+QAAAAQAAAD6gAAABEA',
  'AAPnAAAADwAAA+cAAADAAAAD6gAAADsAAAPnAAAAFAAAA+cAAAAPAAAD6gAAAA8AAAPkAAAAEwAAA+oAAAAPAAAD6gAAAA8AAAPkAAAAEQAAA+cAAADBAAAD7QAAADQAAAPkAAAAEgAAA+oAAAAXAAAD5wAAAA8A',
  'AAPtAAAAEgAAA+QAAAAPAAAD6gAAAA8AAAPkAAAAEQAAA+cAAAC4AAAD5wAAAEYAAAPvAAAAEQAAA+AAAAASAAAD7QAAABAAAAPkAAAADwAAA+cAAAAUAAAD5wAAABAAAA/jbWRhdAAAADlluAAEBD//jhhuKAAY',
  '/A4gCDsu/8al5MXJyf//8FfgcgDDMtCXXrZf111/4B/wRcUAAQGfp+18/7AAAABJYeAAfkBD8Igk4AYhcjAkF1eIEAQdklXl4CKrZI3q9//y/AoE+CIg+QgKmHgACADANapA8frxEBjskAn3HoyumYqdtt098/n5',
  'YAAAABth4AC+QM/CJvAB3skY0ZdXpf8GIQ7gx0eTPywAAAAlYeAA/kCPgv9w54ZSfr+ezaxsitrA+QS5GZgQdEgYZQtr53z8sAAAAB1h4AE+QTov/DYMYQrWtfHWWDHcGP7IBtyZoXW5oAAAABhh4AF+R/AQWI1w',
  'Yzcbxs8mvPOs+CzUfNAAAAAcYeABvkF6G9+DHZ2TXgizLuuEkwYhEDGWiFxC4AAAABJh4AH+QfuDGbw0goL6OyfVyaAAAAAMYeACPkPsT8GOzyTQAAAAZGHgAn5D/hjgApDQVqGEgpA6erxAABEAAgDWWAO4l4iW',
  'kMJaer3oAj+DEpexP8KkMACDDAumHgACCDBXJhEQwgTwmerxAAQAUHsh4AIONXTMFI0g1OKlqz1e86CTZ+FrsV/Z+WAAAAAlYeACvkF8v/BiDGXwAUw04yHluKeerxIMYZIvGTMgkHwjNir+IgAAABRh4AL+QJ+D',
  'Gbw0gUHl9Bn76IxEQAAAAClh4AM+QN+D/x09KvxqW7WLk/14ixuPHbSCZelk/3wSkVdV2xnb6t9WwAAAABdh4AN+QN6gx/o8nwRQARfdO1Pv0K8p4AAAAA9h4AO+QEeoMfy+HEHzfngAAAAtYeAD/kBfob0qwYzy',
  'pwj3DX8x0XQm3D/8Jnk14ZwTNgL50Aqq6+0vXDJkjvNAAAAAC2HgBD5AR7gx/vzQAAAADWHgBH5AX7E/Bjs8k0AAAAAYYeAEvkBvkgxgk44EWbevTEi8ERPcbZPLAAAAvWHgBP5Ad/hjwAWCDB7A69UERiDxSE09',
  'XsgAAQMwABDAAAEJlkAPBhw5lMcUkZg8MyM9XhLQHAMPgSDqnkEsueYASshancjJ8EyE9hhSPT5if4VJHgACBEAAIFgAAgHAACCWmQB4xxyogwQMiAOUIunq8eAAIwseAAIEYAAgWgACAeBlMIAAECIAAQkQABBZ',
  'ZAgQw9TwihZkLEjZnq8BgGOEQAGgHncuRFM7P+VY6pEcEB6WjaIUwpoPB+z8sAAAADVh4AU+QG/L/wyDH8N8AFhhgpcZcpXhMC5NPZ6vehU3gQ+55+AEsh6kcjp97gxnIvl1fgxzwAAAABdh4AV+QHfXBDwYzypx',
  '737FyR1a93e54AAAAAth4AW+QHeoMci+eAAAAAth4AX+QHeoMf788AAAAA9h4AY+QHehvSrBjs8mvmgAAAALYeAGfkB3uDH+/NAAAAALYeAGvkB3uDH+/NAAAAANYeAG/kB3sT8GOzyTQAAAAL1h4Ac+QHf4Y4AL',
  'BBw9hMcUEZi8MiM9XiAABAzAAEMAAAQmWWAPBhg5kdeqSIwB4piaer3iWgMAaXAkFlTyU3YwAoIiWHFIQDwOZEHqRyOnzE/wqQwAAQIgABAtAAEA4DKYeAAIwsEDGHK+EUDMgYkTM9XiAABAiAAEJEAAQWWQ8AAQ',
  'IwABAsAAEA8AAQS0zBAhx6ggwQsiEOUMunq94HBrhCAA1A8amVkvnz+XG8QhhTAelLFVKjgoPB+z8sAAAAAwYeAHfkB3y/8EIMasfDfABYMOHMpjikjMHhmRnq96/gAhNNetM9wYxBFVpp3vgxzwAAAADmHgB75A',
  'd+DGrH1Sp+IgAAAAEGHgB/5Ad+DGrH1Klnk188AAAAAPYeAIPkB3qDH89cM1f9+eAAAADmHgCH5Ad6E/Bjs8mvmgAAAAC2HgCL5Ad7gxyL5oAAAAC2HgCP5Ad7gx/vzQAAAADWHgCT5Ad7E/Bjs8k0AAAAC0YeAJ',
  'fkB3+GOACwQYPYHXqgiMQeKQmnq8QAAIGYAAhgAACEyywB4MOHMpjikjMHhmRnq94AoQRPXgeNpdWACLwt5OHESAk9etNUYn+FSGAACBEAAIFgAAgHAACCWmHgACMLBAxxyogwQMiAOUIunq8QAAIEQAAhIgACCy',
  'yHgACBGAAIFoAAgHgZTMECGHqeEULMhYkbM9XvCEauEAATA5YsLTsT4fvQA2ZMMXwV3s3Yxwfs/LAAAAQmHgCb5Ad8v/BCDGG/ABYIOHsJjigjMXhkRnq8VFWbSGcAERfK21P+0Mkgxhoju8LKCAJDEF9y2X/eA+',
  'jQ2YNzIcRAAAAA1h4An+QHfgx/vogAURAAAADmHgCj5Ad+DH+xckfa+eAAAADGHgCn5Ad6gxqx+/PAAAAAth4Aq+QHeoMf788AAAABBh4Ar+QHehvSrBjVizya+aAAAADGHgCz5Ad7gxqx+/NAAAAA1h4At+QHex',
  'PwY7PJNAAAAAC2HgC75Ad5IMci+WAAAAvGHgC/5Ad/hjwAWCDB7A69UERiDxSE09XsgAAQMwABDAAAEJlkAPBhw5lMcUkZg8MyM9XioDgGFwFnqwIS1zzACVkLU7mZPgmQn8MKR6fMT/CpI8AAQIgABAsAAEA4AA',
  'QS0yAPGOOVEGCBkQByhF09XjwABGFjwABAjAAEC0AAQDwMphAAAgRAACEiAAILLIECGHqeEULMhYkbM9XgMDHCIADQDzuXIimdn/KsdUiOCA9LRtEKYU0Hg/Z+WAAAAAOWHgDD5Ad8v/DIMasfDfABYMMHMjr1SR',
  'GAPFMTT1e9CpvAhOuefgBKiHqZyOn3uDGGiXuvl1fgxzwAAAABFh4Ax+QHfXBDwY1KiFnk188AAAAAth4Ay+QHeoMci+eAAAAAth4Az+QHeoMf788AAAAA9h4A0+QHehvKnBjs8mvmgAAAAMYeANfkB3uDGrD780',
  'AAAAC2HgDb5Ad7gx/vzQAAAADWHgDf5Ad7E/Bjs8k0AAAAC9YeAOPkB3+GOACwQcPYTHFBGYvDIjPV4gAAQMwABDAAAEJllgDwYYOZHXqkiMAeKYmnq94loDAGnwJBZU8g9c8wAmYiWHHIQnwOZIPUzmdPmJ/hUh',
  'gAAgRAACBaAAIBwGUw8AARhYIGMOV8IoGZAxImZ6vEAACBEAAISIAAgssh4AAgRgACBYAAIB4AAglpmCBDj1BBghZEIcoZdPV7wODXCEABqB41MrJfPn8uN4hDCmA9KWKqVHBQeD9n5YAAAAMGHgDn5Ad8v/BCDG',
  'rHw3wAWDDhzKY4pIzB4ZkZ6vev4AITTXrTPcGMQRVaad74Mc8AAAAA5h4A6+QHfgxqx9UqfiIAAAABVh4A7+QHfgxqx88qeG5w/YuSjuvngAAAALYeAPPkB3qDH+/PAAAAAOYeAPfkB3oT8GOzya+aAAAAALYeAP',
  'vkB3uDHIvmgAAAALYeAP/kB3uDH+/NAAAAANYeAQPkB3sT8GOzyTQAAAALVh4BB+QHf4Y4ALBBg9gdeqCIxB4pCaerxAAAgZgACGAAAITLLAHgw4cymOKSMweGZGer3gChBE9eB42l1YAIvAt5OCiJAFJpr00xif',
  '4VIYAAIEQAAgWAACAcAAIJaYeAAIwsEDHHKiDBAyIA5Qi6erxAAAgRAACEiAAILLIeAAIEYAAgWgACAeBlMwQIYep4RQsyFiRsz1e8IRq4QABMDliwtOxPh+9ADZkwxfBXezdjHB+z8sAAAAQGHgEL5Ad8v/BCDG',
  'G/ABYIOHsJjigjMXhkRnq8VRzaQzgAZF8q30CZIMYaI7vCyggCQxBfctl/3gPo0NmDcyHEQAAAAPYeAQ/kB34MasfvogAURAAAAAEmHgET5Ad+DGrH1YMXJHx3XzwAAAAAxh4BF+QHeoMasfvzwAAAAMYeARvkB3',
  'qDGrH788AAAAD2HgEf5Ad6E/BjVizya+aAAAAAxh4BI+QHe4MasfvzQAAAANYeASfkB3sT8GOzyTQAAAAAth4BK+QHeSDHIvlgAAALxh4BL+QHf4Y8AFggwewOvVBEYg8UhNPV7IAAEDMAAQwAABCZZADwYcOZTH',
  'FJGYPDMjPV4qA4AYfAWerAhLXPMAJWhanczJ8EyE/hhykp8xP8KkjwABAiAAECwAAQDgABBLTIA8Y45UQYIGRAHKEXT1ePAAEYWPAAECMAAQLQABAPAymEAACBEAAISIAAgssgQIYep4RQsyFiRsz1eAwMcIgANA',
  'PO5ciKZ2f8qx1SI4ID0tG0QphTQeD9n5YAAAADdh4BM+QHfL/wyDH8N8AFgwwcyOvVJEYA8UxNPV70Km8CE655+AEqIepnI6fe4MYaJe6+XV+DHPAAAAEGHgE35Ad9cEPBjUqWeTXzwAAAALYeATvkB3qDHIvngA',
  'AAALYeAT/kB3qDH+/PAAAAAPYeAUPkB3obypwY7PJr5oAAAAC2HgFH5Ad7gx/vzQAAAAC2HgFL5Ad7gx/vzQAAAADWHgFP5Ad7E/Bjs8k0AAAAC9YeAVPkB3+GOACwQcPYTHFBGYvDIjPV4gAAQMwABDAAAEJllg',
  'DwYYOZHXqkiMAeKYmnq94loDAGlwJBZU8g9c8wAoIiWHFIQDwOZEHKYpHT5if4VIYAAIEQAAgWgACAcBlMPAAEYWCBjDlfCKBmQMSJmerxAAAgRAACEiAAILLIeAAIEYAAgWAACAeAAIJaZggQ49QQYIWRCHKGXT',
  '1e8Dg1whAAageNTKyXz5/LjeIQwpgPSliqlRwUHg/Z+WAAAAMGHgFX5Ad8v/BCDGrHw3wAWDDhzKY4pIzB4ZkZ6vev4AITTXrTPcGMQRVaad74Mc8AAAAA5h4BW+QHfgxqx9UqfiIAAAABNh4BX+QHfgxqx88qeG',
  '5w/Z5NfPAAAAC2HgFj5Ad6gx/vzwAAAADmHgFn5Ad6E/Bjs8mvmgAAAAC2HgFr5Ad7gxyL5oAAAAC2HgFv5Ad7gx/vzQAAAADWHgFz5Ad7E/Bjs8k0AAAAC0YeAXfkB3+GOACwQYPYHXqgiMQeKQmnq8QAAIGYAA',
  'hgAACEyywB4MOHMpjikjMHhmRnq94AoQRPXgeNpdWACLwt5OHESAk9etNUYn+FSGAACBEAAIFgAAgHAACCWmHgACMLBAxxyogwQMiAOUIunq8QAAIEQAAhIgACCyyHgACBGAAIFoAAgHgZTMECGHqeEULMhYkbM9',
  'XvCEauEAATA5YsLTsT4fvQA2ZMMXwV3s3Yxwfs/LAAAAQmHgF75Ad8v/BCDGG/ABYIOHsJjigjMXhkRnq8VFWbSGcAERfK21P+0Mkgxhoju8LKCAJDEF9y2X/eA+jQ2YNzIcRAAAAA1h4Bf+QHfgx/vogAURAAAA',
  'DmHgGD5Ad+DH+xckfa+eAAAADGHgGH5Ad6gxqx+/PAAAAAth4Bi+QHeoMf788AAAABBh4Bj+QHehvSrBjVizya+aAAAADGHgGT5Ad7gxqx+/NAAAALBtb29mAAAAEG1maGQAAAAAAAAAAgAAAJh0cmFmAAAAFHRm',
  'aGQAAgAgAAAAAQEBAAAAAAAUdGZkdAEAAAAAAAAAAAGKiQAAAGh0cnVuAQADBQAAAAoAAAC4AgAAAAAAA+oAAABmAAAD5wAAADIAAAPqAAAAeAAAA+QAAAAhAAAD5wAAAB0AAAPqAAAAIAAAA+8AAAAfAAAD2wAA',
  'ABIAAAPqAAAANAAAA+cAAAAiAAAB/W1kYXQAAABiZbgABhP//+CKKAAICn3k5P/+OeHeACkaDKhDgIweer2xHAA7o2iZpRvXoAunwYqXrrrwoG3/hrovgAdxVTSIYgUmt/22dFACE5KNmOK64PJ03wtdifD+P/8P',
  'cUAAQVd99rgAAAAuYeAAfkPkN//jQd8AFMacRDyWFPPV72IgArCXCpcQ0tx6vICDzbwYlLZ5ODGrywAAAHRh4AC+Qf+GPABcQaBSVEGgYsLnq9kAAFwABAKAFsgB+YSqEWSYQeSeryMV+CVqwIbXPGN7/CpI8AAg',
  'AgYDqZAHcSiMQwgFoHT1ePAAEFuPAAIgKGuphAABAAAoDWQKQ0wqWktJaer2QMDC/O5ciMzs/2d5YAAAAB1h4AD+QL+DH9b3wREKvuQX3HUx3i/euie+vvr6oAAAABlh4AE+QN+D2tcZPY/i3YuSjg688XtGl/54',
  'AAAAHGHgAX5AR6gxnx/CuX5F4aJoGHErtfw8zvm6J7AAAAAbYeABvkBPqDGev4sIh712XyEpw5BWC9Ec+rmAAAAADmHgAf5AV6E/Bjs8mvmgAAAAMGHgAj5AZ7gxm4ADeGl7LiHR2wfrV8NEMACCCEkywAhJJESI',
  'LI2DbX/DqLX99EjlwAAAAB5h4AJ+QG+4Mfw33DaTxT8fq8IRtPv/BCTwi4PGD0sAAABobWZyYQAAAFB0ZnJhAQAAAAAAAAEAAAA/AAAAAgAAAAAAAAAAAAAAAAAAAu8AAAABAAAAAQAAAAEAAAAAAAGKiQAAAAAA',
  'ABZaAAAAAQAAAAEAAAABAAAAEG1mcm8AAAAAAAAAaA==',
].join('');
const WEBM = [
  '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',
  'sQ==',
].join('');

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const join = (parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))));

interface Box { type: string; start: number; body: number; end: number }
/** The boxes of an MP4 between two places, read the plain way. */
function boxes(b: Uint8Array, from = 0, to = b.length): Box[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Box[] = [];
  for (let at = from; at + 8 <= to;) {
    const size = v.getUint32(at);
    if (size < 8) throw new Error(`a box of ${size} bytes at ${at}`);
    out.push({ type: String.fromCharCode(...b.subarray(at + 4, at + 8)), start: at, body: at + 8, end: at + size });
    at += size;
  }
  return out;
}
const child = (b: Uint8Array, parent: Box, ...path: string[]): Box => {
  let box = parent;
  for (const type of path) {
    const hit = boxes(b, box.body, box.end).find((x) => x.type === type);
    if (!hit) throw new Error(`no ${type} in ${box.type}`);
    box = hit;
  }
  return box;
};
const u32s = (b: Uint8Array, at: number, n: number) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return Array.from({ length: n }, (_, i) => v.getUint32(at + i * 4)); };

/** Every picture of a fragmented file, in order: where its bytes are, when it starts and how long the fragment says it shows. */
function fragmentSamples(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Array<{ at: number; size: number; time: number; duration: number }> = [];
  for (const moof of boxes(b).filter((x) => x.type === 'moof')) {
    const trun = child(b, moof, 'traf', 'trun'), tfdt = child(b, moof, 'traf', 'tfdt');
    // as Chromium writes it: the fragment's start as a 64-bit time; a data offset, the flags of the first picture, then a length and a size for each
    expect(b[tfdt.body]).toBe(1);
    expect(v.getUint32(trun.body) & 0xffffff).toBe(0x305);
    const count = v.getUint32(trun.body + 4);
    let at = moof.start + v.getInt32(trun.body + 8);
    let time = v.getUint32(tfdt.body + 4) * 4294967296 + v.getUint32(tfdt.body + 8);
    for (let i = 0; i < count; i++) {
      const duration = v.getUint32(trun.body + 16 + i * 8), size = v.getUint32(trun.body + 20 + i * 8);
      out.push({ at, size, time, duration });
      at += size; time += duration;
    }
  }
  return out;
}

describe('The frame of a video', () => {
  it('is Full HD or HD, with the band at the top', () => {
    expect(videoFrame(1080)).toEqual({ width: 1920, height: 1080, band: 72 });
    expect(videoFrame(720)).toEqual({ width: 1280, height: 720, band: 48 });
    // the picture under the band has one shape at both sizes
    expect(1920 / (1080 - 72)).toBeCloseTo(1280 / (720 - 48), 10);
  });

  it('gives the 3D picture the shape of what is under the band, as large as the space allows, in its middle', () => {
    // a space taller than the video: the picture takes the whole width
    const tall = viewfinder(780, 750, 1080);
    expect(tall.width).toBe(780);
    expect(tall.height).toBe(410);
    expect(tall.left).toBe(0);
    expect(tall.top).toBe(170);
    // a space wider than the video: the picture takes the whole height
    const wide = viewfinder(1920, 950, 1080);
    expect(wide.height).toBe(950);
    expect(wide.width).toBe(1809);
    expect(wide.left).toBe(56);
    expect(wide.top).toBe(0);
    for (const f of [tall, wide]) expect(f.width / f.height).toBeCloseTo(1920 / 1008, 2);
  });

  it('asks for as many pixels as the video needs, within what a screen can give', () => {
    expect(viewfinder(780, 750, 1080).dpr).toBeCloseTo(1920 / 780, 5);
    expect(viewfinder(1920, 1008, 1080).dpr).toBe(1);
    // a picture already larger than the video is not drawn smaller than the screen shows it
    expect(viewfinder(2560, 1360, 720).dpr).toBe(1);
    // a very small window: no more than three pixels a point
    expect(viewfinder(400, 300, 1080).dpr).toBe(3);
  });

  it('keeps the shape of a still picture and puts the band above it', () => {
    const p = videoSize(1000, 600, 1080);
    expect(p.scale).toBeCloseTo(1.8, 5);
    expect(p.width).toBe(1800);
    expect(p.height).toBe(1080 + p.band);
    // never more than twice what the screen shows
    expect(videoSize(300, 200, 1080).scale).toBe(2);
    // even numbers always: video and picture encoders want them
    const odd = videoSize(777, 333, 720);
    expect(odd.width % 2).toBe(0);
    expect(odd.height % 2).toBe(0);
  });
});

describe('The name of the file', () => {
  it('holds the brand, the plant, what is shown, and the day and hour at the plant', () => {
    const at = new Date('2026-12-29T13:06:41Z');
    expect(recordName('Dammam Switchgear Assembly Plant', 'live', at, 'mp4', 'Asia/Riyadh')).toBe('Industry360-twin-Dammam-Switchgear-Assembly-Plant-live-20261229-1606.mp4');
    expect(recordName('Dammam Switchgear Assembly Plant', 'replay', at, 'webm', 'UTC')).toBe('Industry360-twin-Dammam-Switchgear-Assembly-Plant-replay-20261229-1306.webm');
  });

  it('is plain letters whatever the plant is called', () => {
    const at = new Date('2026-01-05T21:30:00Z');
    // midnight is 00, not 24
    expect(recordName('مصنع الدمام', 'forecast', at, 'png', 'Asia/Riyadh')).toBe('Industry360-twin-forecast-20260106-0030.png');
    expect(recordName('Plant #2 / Élan (north)', 'live', at, 'mp4', 'UTC')).toBe('Industry360-twin-Plant-2-Elan-north-live-20260105-2130.mp4');
  });
});

describe('An MP4 written in fragments', () => {
  const source = bytes(MP4);
  const samples = fragmentSamples(source);

  it('is what the sample is: a header, then two fragments', () => {
    expect(boxes(source).map((x) => x.type)).toEqual(['ftyp', 'moov', 'moof', 'mdat', 'moof', 'mdat', 'mfra']);
    expect(samples.length).toBeGreaterThan(100);
  });

  it('becomes an ordinary MP4: the whole index first, the pictures after it, no fragments', () => {
    const parts = flattenMp4(source);
    expect(parts).not.toBeNull();
    const out = join(parts!);
    const top = boxes(out);
    expect(top.map((x) => x.type)).toEqual(['ftyp', 'moov', 'mdat']);
    expect(top[2].end).toBe(out.length);
    const moov = top[1];
    expect(boxes(out, moov.body, moov.end).map((x) => x.type)).toEqual(['mvhd', 'trak']);
    const stbl = child(out, moov, 'trak', 'mdia', 'minf', 'stbl');
    expect(boxes(out, stbl.body, stbl.end).map((x) => x.type)).toEqual(['stsd', 'stts', 'stss', 'stsc', 'stsz', 'stco']);
    // the description of the pictures (codec, size) is carried over byte for byte
    const was = child(source, boxes(source)[1], 'trak', 'mdia', 'minf', 'stbl', 'stsd');
    const now = child(out, moov, 'trak', 'mdia', 'minf', 'stbl', 'stsd');
    expect(Buffer.from(out.subarray(now.start, now.end)).equals(Buffer.from(source.subarray(was.start, was.end)))).toBe(true);
  });

  it('lists every picture with its size, and each one is where the index says, unchanged', () => {
    const out = join(flattenMp4(source)!);
    const moov = boxes(out)[1], mdat = boxes(out)[2];
    const stbl = child(out, moov, 'trak', 'mdia', 'minf', 'stbl');
    const stsz = child(out, stbl, 'stsz'), stco = child(out, stbl, 'stco'), stsc = child(out, stbl, 'stsc');
    const [, fixed, count] = u32s(out, stsz.body, 3);
    expect(fixed).toBe(0);
    expect(count).toBe(samples.length);
    const sizes = u32s(out, stsz.body + 12, count);
    expect(sizes).toEqual(samples.map((x) => x.size));
    // one run of pictures for each fragment
    const [, chunks] = u32s(out, stco.body, 2);
    expect(chunks).toBe(2);
    const offsets = u32s(out, stco.body + 8, chunks);
    const [, runs] = u32s(out, stsc.body, 2);
    const perChunk = Array.from({ length: runs }, (_, i) => u32s(out, stsc.body + 8 + i * 12, 3));
    expect(perChunk[0][0]).toBe(1);
    let n = 0;
    for (let c = 0; c < chunks; c++) {
      const many = [...perChunk].reverse().find(([first]) => first <= c + 1)![1];
      let at = offsets[c];
      expect(at).toBeGreaterThanOrEqual(mdat.body);
      for (let i = 0; i < many; i++, n++) {
        const s = samples[n];
        expect(Buffer.from(out.subarray(at, at + s.size)).equals(Buffer.from(source.subarray(s.at, s.at + s.size)))).toBe(true);
        at += s.size;
      }
      expect(at).toBeLessThanOrEqual(mdat.end);
    }
    expect(n).toBe(samples.length);
  });

  it('keeps the time of every picture and writes the length of the video into the header', () => {
    const out = join(flattenMp4(source)!);
    const moov = boxes(out)[1];
    const stts = child(out, moov, 'trak', 'mdia', 'minf', 'stbl', 'stts');
    const [, entries] = u32s(out, stts.body, 2);
    const durations: number[] = [];
    for (let i = 0; i < entries; i++) { const [many, d] = u32s(out, stts.body + 8 + i * 8, 2); for (let k = 0; k < many; k++) durations.push(d); }
    expect(durations.length).toBe(samples.length);
    // every picture starts when its fragment said it does. The second fragment of the sample starts a little after the
    // lengths of the first add up to, so the last picture of the first fragment stays on screen until then
    const starts: number[] = [];
    durations.reduce((t, d) => { starts.push(t); return t + d; }, 0);
    expect(starts).toEqual(samples.map((x) => x.time));
    const second = samples.findIndex((x, i) => i > 0 && x.time !== samples[i - 1].time + samples[i - 1].duration);
    expect(second).toBeGreaterThan(0);
    expect(durations[second - 1]).toBeGreaterThan(samples[second - 1].duration);
    const total = durations.reduce((a, b) => a + b, 0);
    // the media header counts in its own unit (version 1: 64-bit times), the movie header in milliseconds
    const mdhd = child(out, moov, 'trak', 'mdia', 'mdhd');
    expect(out[mdhd.body]).toBe(1);
    const [scale, hi, lo] = u32s(out, mdhd.body + 20, 3);
    expect(hi).toBe(0);
    expect(lo).toBe(total);
    const mvhd = child(out, moov, 'mvhd');
    const [movieScale, mhi, mlo] = u32s(out, mvhd.body + 20, 3);
    expect(mhi).toBe(0);
    expect(mlo).toBe(Math.round((total * movieScale) / scale));
    // a few seconds of video, as recorded
    expect(mlo / movieScale).toBeGreaterThan(3);
    expect(mlo / movieScale).toBeLessThan(4.5);
  });

  it('marks the pictures a player can start from: the first of each fragment', () => {
    const out = join(flattenMp4(source)!);
    const stss = child(out, boxes(out)[1], 'trak', 'mdia', 'minf', 'stbl', 'stss');
    const [, keys] = u32s(out, stss.body, 2);
    const first = fragmentSamples(source);
    const perFragment = boxes(source).filter((x) => x.type === 'moof').map((moof) => new DataView(source.buffer, source.byteOffset).getUint32(child(source, moof, 'traf', 'trun').body + 4));
    expect(u32s(out, stss.body + 8, keys)).toEqual([1, perFragment[0] + 1]);
    expect(first.length).toBe(perFragment[0] + perFragment[1]);
  });

  it('leaves alone what it does not recognise', async () => {
    // an ordinary MP4 has nothing to flatten
    const flat = join(flattenMp4(source)!);
    expect(flattenMp4(flat)).toBeNull();
    // a file cut short, noise, nothing at all
    expect(flattenMp4(source.subarray(0, source.length - 700))).toBeNull();
    expect(flattenMp4(bytes(WEBM))).toBeNull();
    expect(flattenMp4(new Uint8Array(0))).toBeNull();
    // through the door the recorder uses: the same file comes back
    const noise = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])]);
    expect(await flattened(noise)).toBe(noise);
    const done = await flattened(new Blob([source as BlobPart]));
    expect(done.type).toBe('video/mp4');
    expect(new Uint8Array(await done.arrayBuffer())).toEqual(flat);
  });
});

describe('A WebM with no length', () => {
  const source = bytes(WEBM);

  it('gets its length written into the header, and nothing else changes', async () => {
    const patch = webmDurationPatch(source, 500);
    expect(patch).not.toBeNull();
    const out = new Uint8Array(await (await withWebmDuration(new Blob([source as BlobPart], { type: 'video/webm' }), 500)).arrayBuffer());
    // the Info block's size field becomes eight bytes long, and the length (11 bytes) goes in at its end
    const grown = 8 - (patch!.body - patch!.at - 4) + 11;
    expect(out.length).toBe(source.length + grown);
    expect(Buffer.from(out.subarray(0, patch!.at)).equals(Buffer.from(source.subarray(0, patch!.at)))).toBe(true);
    expect(Buffer.from(out.subarray(out.length - (source.length - patch!.end))).equals(Buffer.from(source.subarray(patch!.end)))).toBe(true);
    // the length element: its id, an eight-byte size, and the number as a double, in milliseconds
    const at = patch!.at + 4 + 8 + (patch!.end - patch!.body);
    expect([...out.subarray(at, at + 3)]).toEqual([0x44, 0x89, 0x88]);
    expect(new DataView(out.buffer, out.byteOffset).getFloat64(at + 3)).toBe(500);
  });

  it('is left alone when it already has its length, or is not a WebM', async () => {
    const once = await withWebmDuration(new Blob([source as BlobPart]), 500);
    const twice = await withWebmDuration(once, 900);
    expect(twice).toBe(once);
    const mp4 = new Blob([bytes(MP4) as BlobPart]);
    expect(await withWebmDuration(mp4, 500)).toBe(mp4);
    expect(webmDurationPatch(new Uint8Array(40), 500)).toBeNull();
  });
});

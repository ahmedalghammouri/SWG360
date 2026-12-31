# Step guide media

The pictures the MV step guides ship with live in
`apps/api/src/modules/setup/library/guide-media/` and are listed in
`apps/api/src/modules/setup/library/mv-guides.ts`.

- `part-*.jpg`, `photo-*.jpg`, `video-panel-line.mp4`: cut from the client's process
  flow posters, plant photos and videos (the Referance folder).
- `dwg-*.png`: the work-instruction sketches, drawn by `drawings.py` as SVG and turned
  into PNG by `raster.js`:

  ```
  SVG_OUT=/tmp/wi-svg python3 tools/guide-media/drawings.py
  NODE_PATH=$(npm root -g) node tools/guide-media/raster.js /tmp/wi-svg apps/api/src/modules/setup/library/guide-media
  ```

- `evidence/ev-*.jpg`: sample "as built" photos the demo plant and the acceptance run
  attach to steps that ask for a photo.
- `clip-*.mp4`: the sample camera clips of the demo plant's safety alerts and vision
  inspection. Each is a ten-second scene made with an AI video generator (no real
  place and no real person is in them), on which `scripts/sample-clips.mjs` draws what
  a vision edge draws and a mark, in English and Arabic, that says it is a generated
  sample. The generated sources (about 8 MB each) are kept outside the repository:

  ```
  node scripts/sample-clips.mjs --src DIR     # DIR holds zone.mp4, ppe.mp4, vision.mp4
  ```

The files are copied once per plant into the upload folder when the guides are
loaded (seed, starter library, or `prisma/upgrade.ts` on an existing demo plant).

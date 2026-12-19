"""Work-instruction sketches of a typical 12 kV MV switchgear unit (800 mm), one sheet per step family.
Front view + side section, the step's zone highlighted, numbered balloons and a parts list, title block."""
import html, os
OUT = os.environ.get('SVG_OUT', '/tmp/media/svg')
W, H = 1600, 1060
INK = '#1d2a3a'; THIN = '#5b6b7d'; HL = '#f5b800'; HLF = 'rgba(245,184,0,0.28)'; CU = '#c8702a'
FONT = "font-family='DejaVu Sans, Arial, sans-serif'"

def esc(s): return html.escape(str(s))

def t(x, y, s, size=13, anchor='start', weight='normal', fill=INK, extra=''):
    return f"<text x='{x}' y='{y}' font-size='{size}' text-anchor='{anchor}' font-weight='{weight}' fill='{fill}' {FONT} {extra}>{esc(s)}</text>"

def rect(x, y, w, h, stroke=INK, sw=2, fill='none', extra=''):
    return f"<rect x='{x}' y='{y}' width='{w}' height='{h}' stroke='{stroke}' stroke-width='{sw}' fill='{fill}' {extra}/>"

def line(x1, y1, x2, y2, stroke=INK, sw=1.5, extra=''):
    return f"<line x1='{x1}' y1='{y1}' x2='{x2}' y2='{y2}' stroke='{stroke}' stroke-width='{sw}' {extra}/>"

def circle(cx, cy, r, stroke=INK, sw=1.5, fill='none'):
    return f"<circle cx='{cx}' cy='{cy}' r='{r}' stroke='{stroke}' stroke-width='{sw}' fill='{fill}'/>"

def dim_h(x1, x2, y, label):
    a = f"marker-start='url(#arr)' marker-end='url(#arr)'"
    return line(x1, y, x2, y, THIN, 1, a) + line(x1, y - 8, x1, y + 8, THIN, 1) + line(x2, y - 8, x2, y + 8, THIN, 1) + t((x1 + x2) / 2, y - 6, label, 12, 'middle', fill=THIN)

def dim_v(x, y1, y2, label):
    a = f"marker-start='url(#arr)' marker-end='url(#arr)'"
    return line(x, y1, x, y2, THIN, 1, a) + line(x - 8, y1, x + 8, y1, THIN, 1) + line(x - 8, y2, x + 8, y2, THIN, 1) + t(x - 8, (y1 + y2) / 2, label, 12, 'middle', fill=THIN, extra=f"transform='rotate(-90 {x - 8} {(y1 + y2) / 2})'")

def balloon(n, x, y, tx, ty):
    return line(x, y, tx, ty, INK, 1.2) + circle(x, y, 3, INK, 1, INK) + circle(tx, ty, 15, INK, 1.8, 'white') + t(tx, ty + 5, n, 14, 'middle', 'bold')

def frame(title, titleAr, dwg, rev='A'):
    s = [f"<svg xmlns='http://www.w3.org/2000/svg' width='{W}' height='{H}' viewBox='0 0 {W} {H}'>",
         "<defs><marker id='arr' markerWidth='10' markerHeight='10' refX='5' refY='5' orient='auto-start-reverse'><path d='M0,1 L9,5 L0,9 z' fill='#5b6b7d'/></marker>"
         "<pattern id='hatch' width='8' height='8' patternUnits='userSpaceOnUse' patternTransform='rotate(45)'><line x1='0' y1='0' x2='0' y2='8' stroke='#9aa7b4' stroke-width='1'/></pattern></defs>",
         rect(0, 0, W, H, 'none', 0, 'white'), rect(14, 14, W - 28, H - 28, INK, 2.5), rect(24, 24, W - 48, H - 48, INK, 1)]
    for i in range(8):  # zone ticks
        x = 24 + (W - 48) * (i + 0.5) / 8
        s.append(t(x, 21, 'ABCDEFGH'[i], 10, 'middle', fill=THIN))
    # title block
    bx, by, bw, bh = W - 24 - 560, H - 24 - 150, 560, 150
    s += [rect(bx, by, bw, bh, INK, 1.5, 'white'), line(bx, by + 50, bx + bw, by + 50), line(bx, by + 100, bx + bw, by + 100), line(bx + 380, by + 50, bx + 380, by + 150), line(bx + 470, by + 100, bx + 470, by + 150)]
    s += [t(bx + 12, by + 22, 'WESCOSA · MV SWITCHGEAR 12 kV · 1250 A · 31.5 kA', 13, weight='bold'), t(bx + 12, by + 42, 'Work instruction sketch · IEC 62271-200 · LSC2B-PM', 11, fill=THIN),
          t(bx + 12, by + 70, title, 14, weight='bold'), t(bx + 12, by + 92, titleAr, 12, fill=THIN),
          t(bx + 390, by + 68, 'DRAWING No.', 9, fill=THIN), t(bx + 390, by + 88, dwg, 13, weight='bold'),
          t(bx + 12, by + 118, 'SCALE  NTS · UNITS  mm · SHEET 1/1', 11, fill=THIN), t(bx + 12, by + 140, 'Based on the client process flow and the unit GA; dimensions are typical', 10, fill=THIN),
          t(bx + 390, by + 118, 'REV', 9, fill=THIN), t(bx + 390, by + 140, rev, 16, weight='bold'), t(bx + 480, by + 118, 'STATUS', 9, fill=THIN), t(bx + 480, by + 140, 'FOR WORK', 12, weight='bold', fill='#0b5134')]
    return s

def parts_list(rows, x=W - 24 - 560, y=470, heads=('No.', 'Description', 'Item', 'Qty')):
    s = [rect(x, y, 560, 30 + 26 * len(rows), INK, 1.2, 'white'), line(x, y + 30, x + 560, y + 30), line(x + 46, y, x + 46, y + 30 + 26 * len(rows)), line(x + 400, y, x + 400, y + 30 + 26 * len(rows)), line(x + 500, y, x + 500, y + 30 + 26 * len(rows)),
         t(x + 23, y + 20, heads[0], 11, 'middle', 'bold'), t(x + 56, y + 20, heads[1], 11, weight='bold'), t(x + 410, y + 20, heads[2], 11, weight='bold'), t(x + 530, y + 20, heads[3], 11, 'middle', 'bold')]
    for i, (n, d, item, q) in enumerate(rows):
        yy = y + 30 + 26 * i
        s += [line(x, yy, x + 560, yy, '#c3ccd6', 1), t(x + 23, yy + 18, n, 12, 'middle', 'bold'), t(x + 56, yy + 18, d, 12), t(x + 410, yy + 18, item, 11, fill=THIN), t(x + 530, yy + 18, q, 12, 'middle')]
    return s

def notes(lines, x=W - 24 - 560, y=70):
    s = [t(x, y, 'STEP NOTES', 12, weight='bold')]
    for i, l in enumerate(lines):
        s.append(t(x, y + 24 + 22 * i, f'{i + 1}. {l}', 12))
    return s

# Panel geometry (scale 0.3 px/mm). Front view origin and side view origin.
S = 0.3
FX, FY = 90, 150            # front view top-left (800 x 2200 mm -> 240 x 660)
SX, SY = 470, 150           # side view top-left (1500 x 2200 mm -> 450 x 660)
FW, FH, SD = 800 * S, 2200 * S, 1500 * S
LV_H, CB_H = 600 * S, 900 * S

ZONES = {  # (view, x, y, w, h) in px relative to the view origin
    'frame': [('F', 0, 0, FW, FH), ('S', 0, 0, SD, FH)],
    'lv': [('F', 0, 0, FW, LV_H), ('S', 0, 0, 330 * S, LV_H)],
    'cb': [('F', 0, LV_H, FW, CB_H), ('S', 0, LV_H, 800 * S, CB_H)],
    'cable': [('F', 0, LV_H + CB_H, FW, FH - LV_H - CB_H), ('S', 800 * S, 1100 * S, SD - 800 * S, FH - 1100 * S)],
    'busbar': [('S', 800 * S, 160 * S, SD - 800 * S, 600 * S)],
    'ct': [('S', 900 * S, 1350 * S, 300 * S, 300 * S)],
    'doors': [('F', 0, 0, FW, FH), ('S', -14, 0, 14, FH)],
    'nameplate': [('F', 40, 18, FW - 80, 30), ('F', 40, LV_H + 18, FW - 80, 30)],
    'lvdoor': [('F', 0, 0, FW, LV_H), ('S', -14, 0, 14 + 40, LV_H)],
}

def panel(zones):
    s = []
    # front view
    s.append(t(FX + FW / 2, FY - 40, 'FRONT VIEW', 14, 'middle', 'bold'))
    s += [rect(FX, FY, FW, FH, INK, 2.5), line(FX, FY + LV_H, FX + FW, FY + LV_H, INK, 2), line(FX, FY + LV_H + CB_H, FX + FW, FY + LV_H + CB_H, INK, 2)]
    s += [rect(FX + 4, FY + FH, FW - 8, 18, INK, 1.5, 'url(#hatch)')]  # base frame
    # LV door devices
    s += [rect(FX + 30, FY + 70, 70, 60, INK, 1.5), t(FX + 65, FY + 105, 'RELAY', 9, 'middle'), rect(FX + 130, FY + 70, 70, 50, INK, 1.5), t(FX + 165, FY + 100, 'METER', 9, 'middle')]
    for i in range(4):
        s.append(circle(FX + 45 + i * 50, FY + 150, 8))
    s += [rect(FX + 40, FY + 18, FW - 80, 30, INK, 1.2, '#eef2f6'), t(FX + FW / 2, FY + 38, 'FEEDER  F-01', 10, 'middle', 'bold')]
    # CB door: mimic, window, racking
    s += [rect(FX + 40, FY + LV_H + 18, FW - 80, 30, INK, 1.2, '#eef2f6'), t(FX + FW / 2, FY + LV_H + 38, 'CIRCUIT BREAKER  -Q0', 10, 'middle', 'bold')]
    s += [rect(FX + 70, FY + LV_H + 80, 100, 70, INK, 1.2), t(FX + 120, FY + LV_H + 120, 'VIEW', 9, 'middle', fill=THIN), circle(FX + 120, FY + LV_H + 200, 12), t(FX + 120, FY + LV_H + 228, 'racking', 9, 'middle', fill=THIN)]
    s += [line(FX + FW - 18, FY + LV_H + 110, FX + FW - 18, FY + LV_H + 170, INK, 4), line(FX + FW - 18, FY + 60, FX + FW - 18, FY + 110, INK, 4), line(FX + FW - 18, FY + LV_H + CB_H + 50, FX + FW - 18, FY + LV_H + CB_H + 110, INK, 4)]
    s += [rect(FX + 60, FY + LV_H + CB_H + 40, 120, 70, INK, 1.2), t(FX + 120, FY + LV_H + CB_H + 80, 'CABLE', 9, 'middle', fill=THIN)]
    s += [dim_h(FX, FX + FW, FY - 14, '800'), dim_v(FX - 26, FY, FY + FH, '2200')]
    # side section
    s.append(t(SX + SD / 2, FY - 40, 'SIDE SECTION', 14, 'middle', 'bold'))
    s += [rect(SX, SY, SD, FH, INK, 2.5), rect(SX + 4, SY + FH, SD - 8, 18, INK, 1.5, 'url(#hatch)')]
    s += [line(SX, SY + LV_H, SX + 330 * S, SY + LV_H, INK, 2), line(SX + 330 * S, SY, SX + 330 * S, SY + LV_H, INK, 2)]   # LV box
    s += [line(SX + 800 * S, SY + 160 * S, SX + 800 * S, SY + FH, INK, 2), line(SX + 800 * S, SY + 760 * S, SX + SD, SY + 760 * S, INK, 2), line(SX + 800 * S, SY + 1100 * S, SX + SD, SY + 1100 * S, INK, 2)]
    s += [line(SX, SY + LV_H + CB_H, SX + 800 * S, SY + LV_H + CB_H, INK, 2)]
    # pressure relief flaps
    for i in range(3):
        x0 = SX + 360 * S + i * 120
        s.append(f"<path d='M{x0},{SY} L{x0 + 70},{SY - 18}' stroke='{INK}' stroke-width='2'/>")
    # VCB truck
    vx, vy = SX + 120 * S, SY + LV_H + 200 * S
    s += [rect(vx, vy, 420 * S, 560 * S, INK, 2, '#f3f5f8'), t(vx + 210 * S, vy + 280 * S, 'VCB', 13, 'middle', 'bold'), t(vx + 210 * S, vy + 280 * S + 16, 'withdrawable', 9, 'middle', fill=THIN)]
    for k in range(2):
        yy = vy + 120 * S + k * 300 * S
        s += [line(vx + 420 * S, yy, SX + 760 * S, yy, INK, 3), rect(SX + 760 * S, yy - 12, 40 * S, 24, INK, 1.5, '#dfe5ec')]  # spouts
    s += [circle(vx + 60 * S, vy + 560 * S + 8, 8), circle(vx + 360 * S, vy + 560 * S + 8, 8)]
    # busbars (3 phases, end view)
    for i in range(3):
        cx = SX + 930 * S + i * 160 * S
        s += [rect(cx - 10, SY + 420 * S, 20, 50, CU, 2, '#e8a36b'), line(cx, SY + 420 * S + 50, cx, SY + 700 * S, INK, 1.5, "stroke-dasharray='5 4'")]
    s += [rect(SX + 880 * S, SY + 720 * S, 520 * S, 26, INK, 1.2, '#dfe5ec'), t(SX + 1140 * S, SY + 720 * S + 18, 'insulators', 9, 'middle', fill=THIN)]
    # CTs
    for i in range(3):
        s += [rect(SX + 920 * S + i * 0, SY + 1360 * S + i * 0, 0, 0)]
    s += [rect(SX + 920 * S, SY + 1380 * S, 260 * S, 240 * S, INK, 2, '#eef0f2'), t(SX + 1050 * S, SY + 1500 * S + 5, 'CT ×3', 11, 'middle', 'bold')]
    # cable terminations + earthing switch
    for i in range(3):
        x = SX + 1000 * S + i * 120 * S
        s.append(line(x, SY + 1620 * S, x, SY + FH, INK, 3))
    s += [f"<path d='M{SX + 1260 * S},{SY + 1300 * S} L{SX + 1400 * S},{SY + 1200 * S}' stroke='{INK}' stroke-width='3'/>", circle(SX + 1260 * S, SY + 1300 * S, 6, INK, 1.5, 'white'), t(SX + 1380 * S, SY + 1290 * S, 'ES', 10, 'middle', 'bold')]
    s += [dim_h(SX, SX + SD, FY - 14, '1500')]
    # labels of compartments
    s += [t(SX + 165 * S, SY + 80, 'A', 18, 'middle', 'bold', THIN), t(SX + 60, SY + LV_H + 30, 'B', 18, 'middle', 'bold', THIN), t(SX + SD - 20, SY + 300 * S, 'C', 18, 'middle', 'bold', THIN), t(SX + SD - 20, SY + 1950 * S, 'D', 18, 'middle', 'bold', THIN)]
    s += [t(SX, SY + FH + 50, 'A  LV compartment   B  Circuit-breaker compartment   C  Busbar compartment   D  Cable compartment', 11, fill=THIN)]
    # highlights
    hl = []
    for z in zones:
        for view, x, y, w, h in ZONES[z]:
            ox, oy = (FX, FY) if view == 'F' else (SX, SY)
            hl.append(rect(ox + x, oy + y, w, h, HL, 3, HLF, "stroke-dasharray='10 6'"))
    return s + hl

def sheet(name, title, titleAr, dwg, zones, balloons, parts, step_notes):
    s = frame(title, titleAr, dwg)
    s += panel(zones)
    for n, x, y, tx, ty in balloons:
        s.append(balloon(n, x, y, tx, ty))
    s += parts_list(parts)
    s += notes(step_notes)
    s.append('</svg>')
    open(os.path.join(OUT, name + '.svg'), 'w').write('\n'.join(s))

F = lambda fx, fy: (FX + fx, FY + fy)
Sv = lambda sx, sy: (SX + sx * S, SY + sy * S)

sheet('dwg-power-cell', 'Power cell: frame and mechanical components', 'خلية القدرة: الهيكل والمكونات الميكانيكية', 'SWG-WI-PCA-03', ['cb'],
      [('1', *Sv(60, 700), 420, 230), ('2', *Sv(330, 1000), 420, 330), ('3', *Sv(780, 1020), 420, 430), ('4', *Sv(1260, 1300), 965, 480), ('5', *Sv(1100, 733), 965, 380)],
      [('1', 'Power cell frame kit 800 mm', 'ST-PC-800', '1'), ('2', 'Vacuum circuit breaker, withdrawable', 'VCB-1250', '1'), ('3', 'Spouts and metal shutters', 'ST-PC-800', '1 set'), ('4', 'Earthing switch 12 kV', 'ES-12', '1'), ('5', 'Epoxy support insulators', 'INS-12', '6')],
      ['Build the frame square: check diagonals within 3 mm.', 'Fit shutters and spouts; shutters must close freely.', 'Rack the breaker in and out once before release.', 'Fit the earthing switch and check its interlock.', 'Photograph the finished cell from the front.'])
sheet('dwg-lv-compartment', 'LV compartment box: structure', 'صندوق الجهد المنخفض: الهيكل ولوحة المداخل', 'SWG-WI-LVC-03', ['lv'],
      [('1', *Sv(160, 150), 420, 170), ('2', *Sv(160, 590), 420, 300), ('3', *F(65, 100), 60, 330), ('4', *F(165, 95), 360, 120)],
      [('1', 'LV compartment box kit 800 mm', 'ST-LV-800', '1'), ('2', 'Gland plate with cable entries', 'ST-LV-800', '1'), ('3', 'Relay cut-out (per schematic)', 'RLY-615', '1'), ('4', 'Meter cut-out (per schematic)', 'PM-5560', '1')],
      ['Assemble the box on the power cell; bolts M6 with washers.', 'Fit the gland plate; no sharp edges at cable entries.', 'Check cut-outs against the GA before devices arrive.', 'Bond the box to earth with the green/yellow strap.', 'Photograph the box with the gland plate fitted.'])
sheet('dwg-front-line', 'Front line: doors, covers, partitions', 'خط التجميع الأمامي: الأبواب والأغطية والفواصل', 'SWG-WI-AFL-03', ['doors'],
      [('1', *F(200, 400), 420, 560), ('2', *F(222, 140), 420, 140), ('3', *Sv(800, 900), 965, 560), ('4', *Sv(700, 2160), 965, 660)],
      [('1', 'Door set with hinges 800 mm', 'ST-DR-800', '1 set'), ('2', 'Door handles and locks', 'HW', '3'), ('3', 'Covers and partitions', 'ST-FL-800', '1 set'), ('4', 'Mounting hardware and base frame', 'HW', '1 set')],
      ['Hang the doors; gap around each door 3 ± 1 mm.', 'Doors open 120° without touching the next unit.', 'Fit partitions between compartments B, C and D.', 'All covers fixed with every screw; none left loose.', 'Photograph the unit front with doors closed.'])
sheet('dwg-busbar', 'Main busbars: installation', 'القضبان الرئيسية: التركيب في حجرة القضبان', 'SWG-WI-PX-01', ['busbar'],
      [('1', *Sv(930, 440), 965, 200), ('2', *Sv(1140, 733), 965, 330), ('3', *Sv(1250, 440), 965, 260)],
      [('1', 'Main busbar L1, L2, L3 (copper, tinned)', 'CU-BB', '3'), ('2', 'Busbar support insulators', 'INS-12', '6'), ('3', 'Joint bolts M12 8.8 with spring washers', 'HW', '12')],
      ['Clean the contact faces; no grease on tinned faces.', 'Align holes; never force a bar into place.', 'Hand-tighten all bolts, then torque per the checklist.', 'Phase-to-phase clearance at least 125 mm.', 'Photograph the joints before the covers go on.'])
sheet('dwg-ct', 'Current transformers: fitting', 'محولات التيار في حجرة الكابلات', 'SWG-WI-PX-02', ['ct'],
      [('1', *Sv(1050, 1450), 965, 500), ('2', *Sv(1000, 1700), 965, 560), ('3', *Sv(1260, 1300), 965, 440)],
      [('1', 'MV current transformer 600/5-5 A', 'CT-MV600', '3'), ('2', 'Cable terminations', 'HW', '3'), ('3', 'Earthing switch', 'ES-12', '1')],
      ['Scan every CT serial before fitting it.', 'P1 faces the busbar side; check the polarity mark.', 'Keep the spacing between CTs as on the GA.', 'Secondary terminals stay shorted until wired.', 'Photograph the CTs with labels visible.'])
sheet('dwg-lv-devices', 'LV compartment: electrical devices', 'الأجهزة الكهربائية في حجرة الجهد المنخفض', 'SWG-WI-EA-04', ['lv', 'lvdoor'],
      [('1', *F(65, 100), 420, 150), ('2', *F(165, 95), 420, 230), ('3', *F(95, 150), 420, 310), ('4', *Sv(160, 400), 420, 390)],
      [('1', 'Protection relay REF615', 'RLY-615', '1'), ('2', 'Power meter PM5560', 'PM-5560', '1'), ('3', 'Indicator lamps and selector switches', 'per BOM', '4'), ('4', 'Terminal blocks and MCBs on DIN rail', 'per BOM', '1 set')],
      ['Scan each device before mounting it.', 'Device positions and ratings as on the schematic.', 'Fit the device labels from the marker table.', 'No device mounted over a cable entry.', 'Photograph the compartment with every label readable.'])
sheet('dwg-door', 'Door assembly: devices and door wiring', 'تجميع الباب: الأجهزة وتوصيلات الباب', 'SWG-WI-DA-01', ['lvdoor'],
      [('1', *F(65, 100), 420, 150), ('2', *F(95, 150), 420, 240), ('3', *F(225, 90), 420, 330), ('4', *F(120, 28), 420, 90)],
      [('1', 'Door devices (relay, meter)', 'per BOM', '2'), ('2', 'Push buttons and lamps', 'per BOM', '4'), ('3', 'Hinge-side door harness with loop', 'per WMT', '1'), ('4', 'Door name plate', 'NP-SET', '1')],
      ['Fit devices from the inside; torque terminal screws.', 'Run the harness along the hinge side with a loop.', 'The door opens fully without pulling the harness.', 'Earth the door with a braided strap.', 'Photograph the inside of the door.'])
sheet('dwg-nameplates', 'Name plates: positions on the unit', 'لوحات الأسماء: مواقعها على الوحدة', 'SWG-WI-PX-21', ['nameplate'],
      [('1', *F(120, 33), 420, 150), ('2', *F(120, LV_H + 33), 420, 300)],
      [('1', 'Feeder name plate (LV door)', 'NP-SET', '1'), ('2', 'Circuit-breaker name plate (CB door)', 'NP-SET', '1')],
      ['Text exactly as in the name plate schedule.', 'Plates level, centred, 20 mm below the door top.', 'Fixed with two rivets; no adhesive only.', 'Check spelling in English and Arabic.', 'Photograph each plate straight on.'])

sheet('dwg-ga', 'General arrangement: 12 kV unit 800 mm', 'الترتيب العام: وحدة 12 ك.ف عرض 800 مم', 'SWG-GA-800', [],
      [('A', *Sv(160, 300), 420, 200), ('B', *Sv(330, 1000), 420, 330), ('C', *Sv(1150, 450), 965, 220), ('D', *Sv(1150, 1700), 965, 560)],
      [('A', 'LV compartment: protection, metering, control', 'ST-LV-800', '1'), ('B', 'Circuit-breaker compartment: VCB withdrawable', 'VCB-1250', '1'), ('C', 'Busbar compartment: main busbars 1250 A', 'CU-BB', '3'), ('D', 'Cable compartment: CTs, earthing switch, cables', 'CT-MV600', '3')],
      ['Rated voltage 12 kV, 50 Hz; busbars 1250 A, 31.5 kA 3 s.', 'Internal arc classification IAC AFLR 31.5 kA 1 s.', 'Loss of service continuity LSC2B, partition class PM.', 'Degree of protection IP4X enclosure, IP2X inside.', 'Weight about 950 kg with the breaker.'])

# Torque sheet: joint detail and sequence
s = frame('Busbar joint: sequence and torque', 'وصلة القضبان: تسلسل الربط والعزم', 'SWG-WI-PX-11')
x0, y0 = 120, 200
s += [t(x0 + 220, y0 - 40, 'JOINT DETAIL (PLAN)', 14, 'middle', 'bold'), rect(x0, y0 + 60, 440, 120, CU, 2.5, '#f1c49e'), rect(x0 + 180, y0, 260, 240, CU, 2.5, 'rgba(232,163,107,0.55)')]
order = {(0, 0): '1', (1, 1): '2', (1, 0): '3', (0, 1): '4'}
for (i, j), n in order.items():
    cx, cy = x0 + 250 + i * 120, y0 + 90 + j * 60
    s += [circle(cx, cy, 16, INK, 2, 'white'), line(cx - 10, cy, cx + 10, cy), line(cx, cy - 10, cx, cy + 10), circle(cx + 30, cy - 26, 13, INK, 1.5, HL), t(cx + 30, cy - 21, n, 13, 'middle', 'bold')]
s += [dim_h(x0 + 250, x0 + 370, y0 + 290, '50'), dim_v(x0 + 160, y0 + 90, y0 + 150, '50'), t(x0 + 220, y0 + 340, 'Tighten crosswise 1 → 2 → 3 → 4, then a second pass at full torque.', 13, 'middle')]
s += [t(x0 + 220, y0 + 400, 'BOLT STACK (SECTION)', 14, 'middle', 'bold')]
yy = y0 + 430
for k, (lab, h, col) in enumerate([('bolt head M12', 22, '#dfe5ec'), ('flat washer', 8, '#ffffff'), ('busbar', 30, '#f1c49e'), ('busbar', 30, '#f1c49e'), ('flat washer', 8, '#ffffff'), ('disc spring washer', 10, '#ffffff'), ('nut M12', 22, '#dfe5ec')]):
    s += [rect(x0 + 140, yy, 160, h, INK, 1.5, col), t(x0 + 320, yy + h / 2 + 5, lab, 12)]
    yy += h + 2
s += [rect(x0 + 212, y0 + 430, 16, yy - y0 - 430, INK, 1.5, 'url(#hatch)')]
s += parts_list([('M8', 'Bolt 8.8, disc spring washer', '20 Nm', '±10%'), ('M10', 'Bolt 8.8, disc spring washer', '40 Nm', '±10%'), ('M12', 'Bolt 8.8, disc spring washer', '70 Nm', '±10%'), ('M16', 'Bolt 8.8, disc spring washer', '150 Nm', '±10%')], y=470, heads=('Bolt', 'Joint', 'Torque', 'Tol.'))
s[-len(s):]  # noqa
s += notes(['Use only a calibrated torque wrench (check the label).', 'Read the joint number from the torque checklist.', 'Enter every reading; out of tolerance = re-torque.', 'Mark each torqued bolt with a paint line.', 'Photograph the marked joints.'])
s.append('</svg>')
open(os.path.join(OUT, 'dwg-torque.svg'), 'w').write('\n'.join(s))

# Wire marker and crimp detail
s = frame('Wire preparation: crimp and markers', 'تجهيز الأسلاك: الأطراف وعلامات الأسلاك', 'SWG-WI-WC-01')
x0, y0 = 110, 260
s += [t(x0 + 380, y0 - 70, 'WIRE W005  ·  1.5 mm²  ·  GY  ·  -X1:5  →  -K1:A1', 15, 'middle', 'bold')]
s += [rect(x0, y0, 90, 26, INK, 2, '#dfe5ec'), circle(x0 + 30, y0 + 13, 8, INK, 1.5, 'white'), rect(x0 + 90, y0 + 4, 50, 18, INK, 1.5, '#c9d2dc'), rect(x0 + 140, y0 + 2, 80, 22, INK, 1.5, '#ffffff'), t(x0 + 180, y0 + 18, '-X1:5', 11, 'middle', 'bold')]
s += [rect(x0 + 220, y0 + 6, 340, 14, INK, 1.5, '#9aa7b4')]
s += [rect(x0 + 560, y0 + 2, 80, 22, INK, 1.5, '#ffffff'), t(x0 + 600, y0 + 18, '-K1:A1', 11, 'middle', 'bold'), rect(x0 + 640, y0 + 4, 50, 18, INK, 1.5, '#c9d2dc'), rect(x0 + 690, y0, 70, 26, INK, 2, '#dfe5ec')]
s += [balloon('1', x0 + 30, y0 + 13, x0 + 30, y0 + 110), balloon('2', x0 + 115, y0 + 13, x0 + 115, y0 + 110), balloon('3', x0 + 180, y0 + 24, x0 + 200, y0 + 110), balloon('4', x0 + 380, y0 + 20, x0 + 380, y0 + 110), balloon('5', x0 + 600, y0 + 24, x0 + 600, y0 + 110)]
s += [dim_h(x0 + 90, x0 + 140, y0 - 20, 'strip 8'), t(x0 + 380, y0 + 190, 'Marker text reads from the terminal outwards; both ends carry the far-end address as in the wire marker table.', 13, 'middle')]
s += parts_list([('1', 'Ring terminal M5 (or pin terminal)', 'per WMT', '2'), ('2', 'Insulated crimp sleeve', 'per WMT', '2'), ('3', 'Wire marker, own end', 'per WMT', '1'), ('4', 'Wire 1.5 mm² GY (2.5 mm² BK for CT)', 'per WMT', 'cut'), ('5', 'Wire marker, far end', 'per WMT', '1')])
s += notes(['Cut length and section from the wire marker table.', 'Strip 8 mm; no cut strands.', 'Crimp with the die of the terminal size; pull test.', 'Marker text must match the table exactly.', 'Bundle by harness: TOC, MOC, CT, control.'])
s.append('</svg>')
open(os.path.join(OUT, 'dwg-wire.svg'), 'w').write('\n'.join(s))
print(sorted(os.listdir(OUT)))

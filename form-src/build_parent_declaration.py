#!/usr/bin/env python3
"""Build the Hockey NL Parent Declaration Form as a modern fillable PDF.

Step 1: reportlab draws the static page and the text/choice/check fields.
Step 2: pypdf adds the JavaScript (phone, postal code, date checks), the
        digital signature field, and the email push buttons.

Usage: python3 form-src/build_parent_declaration.py form-src/hockey-nl-logo.jpg OUT.pdf
Requires: reportlab, pypdf, Carlito font (fonts-crosextra-carlito).
"""
import io
import sys

from reportlab.lib.colors import HexColor, white, Color
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter
from pypdf.generic import (ArrayObject, BooleanObject, DecodedStreamObject,
                           DictionaryObject, FloatObject, NameObject,
                           NumberObject, TextStringObject)

LOGO, OUT = sys.argv[1], sys.argv[2]

FONT_DIR = "/usr/share/fonts/truetype/crosextra/"
for name, fn in [("Carlito", "Carlito-Regular.ttf"), ("Carlito-Bold", "Carlito-Bold.ttf"),
                 ("Carlito-Italic", "Carlito-Italic.ttf")]:
    try:
        pdfmetrics.registerFont(TTFont(name, FONT_DIR + fn))
    except Exception:
        pdfmetrics.registerFont(TTFont(name, fn))

NAVY = HexColor("#14234B")
NAVY2 = HexColor("#1F3A7A")
RED = HexColor("#C8102E")
GOLD = HexColor("#F2B705")
INK = HexColor("#1C2433")
MUTED = HexColor("#5B6578")
CARD = HexColor("#F3F5F9")
LINE = HexColor("#C3CAD7")

W, H = 612, 792
M = 34
CW = W - 2 * M

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
DAYS = ["%02d" % d for d in range(1, 32)]
PROVINCES = ["NL", "PE", "NS", "NB", "QC", "ON", "MB", "SK", "AB", "BC", "YT", "NT", "NU"]

buf = io.BytesIO()
c = canvas.Canvas(buf, pagesize=(W, H))
c.setTitle("Hockey NL Parent Declaration Form")
c.setAuthor("Hockey Newfoundland and Labrador")
c.setSubject("Declaration of permanent residence for minor hockey registration")
form = c.acroForm

FIELD_FONT = "Helvetica"
FIELD_SIZE = 10
FH = 20  # field height

# Fields that get extra behaviour in step 2
special = {}  # name -> kind


def label(x, y, text, size=7.2, color=MUTED):
    c.setFont("Carlito-Bold", size)
    c.setFillColor(color)
    c.drawString(x, y, text.upper())


def box(x, y, w, h=FH):
    c.setFillColor(white)
    c.setStrokeColor(LINE)
    c.setLineWidth(0.8)
    c.roundRect(x, y, w, h, 3, stroke=1, fill=1)


def text_field(name, lab, x, y, w, tip, maxlen=60, kind=None, required=True, opt_tag=True):
    """y is the bottom of the entry box."""
    label(x, y + FH + 3.5, lab + ("" if (required or not opt_tag) else "  (optional)"))
    box(x, y, w)
    form.textfield(name=name, tooltip=tip, x=x + 1, y=y + 1, width=w - 2, height=FH - 2,
                   borderWidth=0, borderColor=None, fillColor=None, textColor=INK,
                   fontName=FIELD_FONT, fontSize=FIELD_SIZE, maxlen=maxlen,
                   fieldFlags="required" if required else "")
    if kind:
        special[name] = kind


def combo(name, x, y, w, options, value, tip):
    box(x, y, w)
    form.choice(name=name, tooltip=tip, x=x + 1, y=y + 1, width=w - 2, height=FH - 2,
                borderWidth=0, borderColor=None, fillColor=None, textColor=INK,
                fontName=FIELD_FONT, fontSize=FIELD_SIZE, options=options, value=value,
                fieldFlags="combo")
    special[name] = "combo"


def date_group(prefix, lab, x, y, years, tip, with_day=True):
    label(x, y + FH + 3.5, lab)
    cx = x
    if with_day:
        combo(prefix + "_day", cx, y, 40, ["DD"] + DAYS, "DD", tip + " - day")
        cx += 44
    combo(prefix + "_month", cx, y, 52, ["Month"] + MONTHS, "Month", tip + " - month")
    cx += 56
    combo(prefix + "_year", cx, y, 52, ["Year"] + [str(v) for v in years], "Year", tip + " - year")
    return cx + 52 - x


def section(num, title, top, height, note=None):
    c.setFillColor(CARD)
    c.setStrokeColor(CARD)
    c.roundRect(M, top - height, CW, height, 6, stroke=0, fill=1)
    c.setFillColor(RED)
    c.rect(M, top - height, 3.2, height, stroke=0, fill=1)
    c.setFillColor(NAVY)
    c.circle(M + 18, top - 14, 8.5, stroke=0, fill=1)
    c.setFillColor(white)
    c.setFont("Carlito-Bold", 10.5)
    c.drawCentredString(M + 18, top - 17.6, str(num))
    c.setFillColor(NAVY)
    c.setFont("Carlito-Bold", 12.5)
    c.drawString(M + 32, top - 18, title)
    if note:
        c.setFont("Carlito-Italic", 8.5)
        c.setFillColor(MUTED)
        c.drawRightString(M + CW - 12, top - 17.5, note)


# ---------------------------------------------------------------- header
HB = 78
c.setFillColor(NAVY)
c.rect(0, H - HB, W, HB, stroke=0, fill=1)
c.setFillColor(NAVY2)
p = c.beginPath()
p.moveTo(W - 210, H)
p.lineTo(W, H)
p.lineTo(W, H - HB)
p.lineTo(W - 260, H - HB)
p.close()
c.drawPath(p, stroke=0, fill=1)
c.setFillColor(GOLD)
c.rect(0, H - HB - 4, W, 4, stroke=0, fill=1)
c.setFillColor(RED)
c.rect(0, H - HB - 6.5, W, 2.5, stroke=0, fill=1)

# logo on white tile
tile_w, tile_h = 72, 62
c.setFillColor(white)
c.roundRect(M, H - HB + (HB - tile_h) / 2, tile_w, tile_h, 8, stroke=0, fill=1)
lw = 64
lh = lw * 349 / 409
c.drawImage(LOGO, M + (tile_w - lw) / 2, H - HB + (HB - lh) / 2, lw, lh, mask="auto")

tx = M + tile_w + 16
c.setFillColor(GOLD)
c.setFont("Carlito-Bold", 9)
c.drawString(tx, H - 24, "HOCKEY NEWFOUNDLAND AND LABRADOR  •  MINOR HOCKEY")
c.setFillColor(white)
c.setFont("Carlito-Bold", 27)
c.drawString(tx, H - 49, "Parent Declaration Form")
c.setFont("Carlito", 10.5)
c.setFillColor(HexColor("#C9D3EA"))
c.drawString(tx, H - 65, "Declaration of permanent residence for player registration")

y = H - HB - 6.5 - 10  # top of content

# --------------------------------------------------------- 1. Addressed to
h1 = 70
section(1, "Submitted to", y, h1)
fy = y - 60
text_field("association", "Local Minor Hockey Association (c/o Registrar)", M + 14, fy, 360,
           "Name of the Local Minor Hockey Association where the player will register")
date_group("decl_date", "Date of declaration", M + 14 + 360 + 16, fy, range(2025, 2041),
           "Date of declaration")
y -= h1 + 7

# ------------------------------------------------------- 2. Parent & player
h2 = 106
section(2, "Parent(s) / guardian(s) and player", y, h2)
r1 = y - 60
half = (CW - 28 - 12) / 2
text_field("parent1_name", "Parent / guardian name", M + 14, r1, half,
           "Full name of parent or guardian")
text_field("parent2_name", "Second parent / guardian name", M + 14 + half + 12, r1, half,
           "Full name of second parent or guardian", required=False)
r2 = r1 - 36
pw = 222
text_field("player_name", "Player name", M + 14, r2, pw, "Player's full name")
text_field("hcr_number", "HCR #", M + 14 + pw + 12, r2, 92,
           "Hockey Canada Registry number", maxlen=15, required=False)
date_group("player_dob", "Player's date of birth", M + 14 + pw + 12 + 92 + 12, r2,
           range(2030, 1994, -1), "Player's date of birth")
y -= h2 + 7

# --------------------------------------------- 3. Current permanent residence
h3 = 106
section(3, "Current permanent residence", y, h3)
r1 = y - 60
sw = 300
text_field("cur_street", "Street address", M + 14, r1, sw, "Street address of permanent residence")
tw = CW - 28 - sw - 12 - 52 - 12
text_field("cur_town", "Town / city", M + 14 + sw + 12, r1, tw, "Town or city")
label(M + 14 + sw + 12 + tw + 12, r1 + FH + 3.5, "Prov.")
combo("cur_prov", M + 14 + sw + 12 + tw + 12, r1, 52, PROVINCES, "NL", "Province / territory")
r2 = r1 - 36
text_field("cur_postal", "Postal code", M + 14, r2, 92, "Postal code, format A1A 1A1",
           maxlen=7, kind="postal")
text_field("cur_phone", "Home telephone", M + 14 + 104, r2, 130,
           "Home telephone, format (709) 555-1234", maxlen=14, kind="phone")
since_x = M + 14 + 104 + 130 + 24
date_group("since", "Resided at this address since", since_x, r2, range(2030, 1939, -1),
           "Resided at this address since", with_day=False)
y -= h3 + 7

# ------------------------------------------------------- 4. Former address
h4 = 106
section(4, "Former address", y, h4, note="Address immediately before the one above")
r1 = y - 60
text_field("prev_street", "Street address", M + 14, r1, sw, "Former street address", required=False)
text_field("prev_town", "Town / city", M + 14 + sw + 12, r1, tw, "Former town or city", required=False)
label(M + 14 + sw + 12 + tw + 12, r1 + FH + 3.5, "Prov.")
combo("prev_prov", M + 14 + sw + 12 + tw + 12, r1, 52, ["--"] + PROVINCES, "--",
      "Former province / territory")
r2 = r1 - 36
text_field("prev_postal", "Postal code", M + 14, r2, 92, "Former postal code, format A1A 1A1",
           maxlen=7, kind="postal", required=False)
text_field("prev_phone", "Telephone", M + 14 + 104, r2, 130,
           "Former telephone, format (709) 555-1234", maxlen=14, kind="phone", required=False)
y -= h4 + 7

# ---------------------------------------------- 5. Declaration and signature
h5 = 142
section(5, "Declaration and signature", y, h5)
c.setFont("Carlito", 9.6)
c.setFillColor(INK)
decl = ("I/We, the parent(s) or guardian(s) named above, hereby declare that I/we have established "
        "our permanent residence at the address in Section 3, and have resided there since the date shown.")
from reportlab.lib.utils import simpleSplit
lines = simpleSplit(decl, "Carlito", 9.6, CW - 30)
ty = y - 36
for ln in lines:
    c.drawString(M + 14, ty, ln)
    ty -= 12
c.setFont("Carlito-Bold", 9.6)
c.setFillColor(RED)
c.drawString(M + 14, ty, "NOTE: Falsification of any information may result in discipline as per Hockey Canada regulations.")
ty -= 12
# signature box
sig_top = ty - 6
sig_h = 42
sig_w = 268
sig_y = sig_top - sig_h - 6
label(M + 14, sig_top - 3, "Signature of parent / guardian (digital ID)")
c.setFillColor(white)
c.setStrokeColor(NAVY)
c.setLineWidth(1)
c.roundRect(M + 14, sig_y, sig_w, sig_h, 3, stroke=1, fill=1)
c.setFillColor(HexColor("#9AA3B5"))
c.setFont("Carlito-Italic", 8.5)
c.drawRightString(M + 14 + sig_w - 8, sig_y + sig_h - 12, "Click here to sign with a digital ID")
c.setFillColor(RED)
c.setFont("Carlito-Bold", 13)
c.drawString(M + 21, sig_y + 8, "X")
c.setStrokeColor(LINE)
c.setLineWidth(0.8)
c.line(M + 33, sig_y + 9, M + 14 + sig_w - 10, sig_y + 9)
special["__sig__"] = (M + 14, sig_y, sig_w, sig_h)

# typed signature alternative
ax = M + 14 + sig_w + 18
c.setFillColor(MUTED)
c.setFont("Carlito-Bold", 8)
c.drawCentredString(ax - 9, sig_y + sig_h / 2 - 3, "OR")
aw = CW - 14 - (ax - M)
text_field("sig_typed", "Type full name as signature", ax, sig_y + sig_h - FH, aw,
           "Type your full legal name as your electronic signature", required=False, opt_tag=False)
form.checkbox(name="sig_agree", tooltip="I agree that my typed name is my legal signature",
              x=ax, y=sig_y, size=13, buttonStyle="check", borderColor=NAVY, fillColor=white,
              textColor=NAVY, borderWidth=0.8, checked=False, fieldFlags="")
c.setFont("Carlito", 8.6)
c.setFillColor(INK)
c.drawString(ax + 18, sig_y + 3.4, "I agree my typed name is my legal signature.")
y -= h5 + 7

# -------------------------------------------------- 6. Send (screen only)
h6 = y - 24
section(6, "Send the completed form", y, h6, note="Buttons work in Adobe Acrobat / Reader")
r1 = y - 60
ew = (CW - 28 - 12) / 2
text_field("email_hnl", "Hockey NL email address", M + 14, r1, ew,
           "Hockey NL email address (editable)", maxlen=80, required=False, opt_tag=False)
text_field("email_registrar", "Local branch registrar email address", M + 14 + ew + 12, r1, ew,
           "Local association registrar email address (editable)", maxlen=80, required=False, opt_tag=False)
btn_y = r1 - 31
bw = (CW - 28 - 24) / 3
special["__buttons__"] = [
    ("send_hnl", "Email to Hockey NL", M + 14, btn_y, bw, 22, NAVY),
    ("send_reg", "Email to Branch Registrar", M + 14 + bw + 12, btn_y, bw, 22, NAVY),
    ("send_both", "Email to Both", M + 14 + 2 * (bw + 12), btn_y, bw, 22, RED),
]
c.setFont("Carlito", 8.4)
c.setFillColor(MUTED)
c.drawString(M + 14, btn_y - 13, "Sign first, confirm the email address(es), then click a button: your email program opens with this completed PDF attached.")
y -= h6

# footer
c.setFillColor(MUTED)
c.setFont("Carlito", 7)
c.drawString(M, 12, "Hockey NL  •  Parent Declaration Form")
c.drawRightString(W - M, 12, "Page 1 of 1")

c.showPage()
c.save()

# ===================================================================== step 2
reader = PdfReader(io.BytesIO(buf.getvalue()))
writer = PdfWriter(clone_from=reader)
page = writer.pages[0]
root = writer._root_object
acro = root["/AcroForm"]


def js(code):
    return DictionaryObject({NameObject("/S"): NameObject("/JavaScript"),
                             NameObject("/JS"): TextStringObject(code)})


PHONE_K = r"""
if (!event.willCommit) {
  if (/[^0-9()\-\s.]/.test(event.change)) { event.rc = false; }
  else if (AFMergeChange(event).replace(/\D/g, "").length > 10) { event.rc = false; }
}"""
PHONE_V = r"""
var d = String(event.value).replace(/\D/g, "");
if (d.length === 11 && d.charAt(0) === "1") d = d.substr(1);
if (d === "") { event.value = ""; }
else if (d.length !== 10) {
  app.alert("Please enter a 10-digit phone number, e.g. (709) 555-1234.", 1);
  event.rc = false;
} else {
  event.value = "(" + d.substr(0,3) + ") " + d.substr(3,3) + "-" + d.substr(6);
}"""
POSTAL_K = r"""
if (!event.willCommit) {
  event.change = event.change.toUpperCase();
  var v = AFMergeChange(event).toUpperCase().replace(/\s/g, "");
  var pat = [/[A-Z]/, /[0-9]/, /[A-Z]/, /[0-9]/, /[A-Z]/, /[0-9]/];
  if (v.length > 6) { event.rc = false; }
  else { for (var i = 0; i < v.length; i++) { if (!pat[i].test(v.charAt(i))) { event.rc = false; break; } } }
}"""
POSTAL_V = r"""
var v = String(event.value).toUpperCase().replace(/\s/g, "");
if (v === "") { event.value = ""; }
else if (!/^[ABCEGHJ-NPRSTVXY][0-9][ABCEGHJ-NPRSTV-Z][0-9][ABCEGHJ-NPRSTV-Z][0-9]$/.test(v)) {
  app.alert("Please enter a valid Canadian postal code in the format A1A 1A1.", 1);
  event.rc = false;
} else {
  event.value = v.substr(0,3) + " " + v.substr(3);
}"""
UPPER_F = 'event.value = String(event.value).toUpperCase();'

DOC_JS = r"""
var HNL_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function hnlDateCheck(doc, prefix, part, newVal) {
  var g = function (p) { var f = doc.getField(prefix + "_" + p); return f ? String(f.value) : null; };
  var d = part === "day" ? newVal : g("day");
  var m = part === "month" ? newVal : g("month");
  var y = part === "year" ? newVal : g("year");
  if (m === "Month" || y === "Year") return true;
  var mi = HNL_MONTHS.indexOf(m);
  var today = new Date();
  if (d === null) {
    if (new Date(+y, mi, 1) > today) { app.alert("That date is in the future. Please check it.", 1); return false; }
    return true;
  }
  if (d === "DD") return true;
  var dim = new Date(+y, mi + 1, 0).getDate();
  if (+d > dim) { app.alert(m + " " + y + " has only " + dim + " days. Please check the date.", 1); return false; }
  if (prefix !== "decl_date" && new Date(+y, mi, +d) > today) {
    app.alert("That date is in the future. Please check it.", 1); return false;
  }
  return true;
}

function hnlIsSigned(doc) {
  var s = doc.getField("parent_signature");
  try { if (s && s.signatureInfo().status > 0) return true; } catch (e) {}
  var typed = String(doc.getField("sig_typed").value).replace(/\s/g, "");
  return typed.length > 1 && doc.getField("sig_agree").value !== "Off";
}

function hnlMissing(doc) {
  var req = [["association","Local Minor Hockey Association"],["parent1_name","Parent / guardian name"],
    ["player_name","Player name"],["cur_street","Street address"],["cur_town","Town / city"],
    ["cur_postal","Postal code"],["cur_phone","Home telephone"]];
  var out = [];
  for (var i = 0; i < req.length; i++) {
    if (String(doc.getField(req[i][0]).value).replace(/\s/g,"") === "") out.push(req[i][1]);
  }
  var dates = [["decl_date","Date of declaration",true],["player_dob","Player's date of birth",true],
    ["since","Resided at this address since",false]];
  for (var j = 0; j < dates.length; j++) {
    var p = dates[j][0];
    if ((dates[j][2] && doc.getField(p + "_day").value === "DD") ||
        doc.getField(p + "_month").value === "Month" || doc.getField(p + "_year").value === "Year")
      out.push(dates[j][1]);
  }
  return out;
}

function hnlSend(doc, which) {
  var miss = hnlMissing(doc);
  if (miss.length) { app.alert("Please complete these fields before sending:\n\n- " + miss.join("\n- "), 1); return; }
  if (!hnlIsSigned(doc)) {
    app.alert("Please sign the form first: sign with a digital ID, or type your full name and tick the agreement box.", 1);
    return;
  }
  var to = [];
  var ok = function (a) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a); };
  var hnl = String(doc.getField("email_hnl").value).replace(/\s/g, "");
  var reg = String(doc.getField("email_registrar").value).replace(/\s/g, "");
  if (which === "hnl" || which === "both") {
    if (!ok(hnl)) { app.alert("Please enter a valid Hockey NL email address in Section 6.", 1); return; }
    to.push(hnl);
  }
  if (which === "reg" || which === "both") {
    if (!ok(reg)) { app.alert("Please enter a valid registrar email address in Section 6.", 1); return; }
    to.push(reg);
  }
  var player = String(doc.getField("player_name").value);
  doc.mailDoc({
    bUI: true,
    cTo: to.join(";"),
    cSubject: "Parent Declaration Form - " + player,
    cMsg: "Please find attached the completed Hockey NL Parent Declaration Form for " + player +
          " (" + String(doc.getField("association").value) + ").\n\nSubmitted by: " +
          String(doc.getField("parent1_name").value)
  });
}

(function () {
  var d = this.getField("decl_date_day");
  if (d && d.value === "DD" && this.getField("decl_date_month").value === "Month") {
    var t = new Date();
    d.value = ("0" + t.getDate()).slice(-2);
    this.getField("decl_date_month").value = HNL_MONTHS[t.getMonth()];
    var yf = this.getField("decl_date_year");
    if (t.getFullYear() >= 2025 && t.getFullYear() <= 2040) yf.value = String(t.getFullYear());
  }
}).call(this);
"""

# attach actions to existing widgets
for annot_ref in page["/Annots"]:
    a = annot_ref.get_object()
    name = a.get("/T")
    if name is None:
        continue
    kind = special.get(name)
    aa = DictionaryObject()
    if kind == "phone":
        aa[NameObject("/K")] = js(PHONE_K)
        aa[NameObject("/V")] = js(PHONE_V)
    elif kind == "postal":
        aa[NameObject("/K")] = js(POSTAL_K)
        aa[NameObject("/V")] = js(POSTAL_V)
        aa[NameObject("/F")] = js(UPPER_F)
    elif kind == "combo":
        # commit on select so date checks fire immediately
        ff = int(a.get("/Ff", 0)) | (1 << 26)
        a[NameObject("/Ff")] = NumberObject(ff)
        for pre in ("decl_date", "player_dob", "since"):
            if name.startswith(pre + "_"):
                part = name[len(pre) + 1:]
                aa[NameObject("/V")] = js(
                    'event.rc = hnlDateCheck(this, "%s", "%s", String(event.value));' % (pre, part))
    if len(aa):
        a[NameObject("/AA")] = aa
    if name.startswith("email_"):
        a[NameObject("/F")] = NumberObject(4)

fields = acro["/Fields"]


def add_widget(d):
    ref = writer._add_object(d)
    page["/Annots"].append(ref)
    fields.append(ref)
    return ref


# digital signature field
sx, sy, sw_, sh_ = special["__sig__"]
add_widget(DictionaryObject({
    NameObject("/Type"): NameObject("/Annot"),
    NameObject("/Subtype"): NameObject("/Widget"),
    NameObject("/FT"): NameObject("/Sig"),
    NameObject("/T"): TextStringObject("parent_signature"),
    NameObject("/TU"): TextStringObject("Parent / guardian signature (digital ID)"),
    NameObject("/Rect"): ArrayObject([FloatObject(v) for v in (sx, sy, sx + sw_, sy + sh_)]),
    NameObject("/F"): NumberObject(4),
    NameObject("/P"): page.indirect_reference,
}))
acro[NameObject("/SigFlags")] = NumberObject(1)

# push buttons with drawn appearance, not printed
helvb = writer._add_object(DictionaryObject({
    NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
    NameObject("/BaseFont"): NameObject("/Helvetica-Bold"),
    NameObject("/Encoding"): NameObject("/WinAnsiEncoding")}))


def button_ap(w, h, col, text, darken=0.0):
    r, g, b = col.red * (1 - darken), col.green * (1 - darken), col.blue * (1 - darken)
    tw_ = pdfmetrics.stringWidth(text, "Helvetica-Bold", 9.5)
    rad = 4
    k = 0.5523 * rad
    path = (f"{rad} 0 m {w-rad} 0 l {w-rad+k} 0 {w} {rad-k} {w} {rad} c {w} {h-rad} l "
            f"{w} {h-rad+k} {w-rad+k} {h} {w-rad} {h} c {rad} {h} l {rad-k} {h} 0 {h-rad+k} 0 {h-rad} c "
            f"0 {rad} l 0 {rad-k} {rad-k} 0 {rad} 0 c f")
    content = (f"q {r:.3f} {g:.3f} {b:.3f} rg {path} Q "
               f"BT /HB 9.5 Tf 1 1 1 rg {(w - tw_) / 2:.2f} {(h - 6.8) / 2:.2f} Td ({text}) Tj ET")
    s = DecodedStreamObject()
    s.set_data(content.encode("latin-1"))
    s.update({
        NameObject("/Type"): NameObject("/XObject"), NameObject("/Subtype"): NameObject("/Form"),
        NameObject("/BBox"): ArrayObject([FloatObject(0), FloatObject(0), FloatObject(w), FloatObject(h)]),
        NameObject("/Resources"): DictionaryObject({NameObject("/Font"): DictionaryObject(
            {NameObject("/HB"): helvb})}),
    })
    return writer._add_object(s)


which = {"send_hnl": "hnl", "send_reg": "reg", "send_both": "both"}
for name, text, bx, by, bw_, bh, col in special["__buttons__"]:
    add_widget(DictionaryObject({
        NameObject("/Type"): NameObject("/Annot"),
        NameObject("/Subtype"): NameObject("/Widget"),
        NameObject("/FT"): NameObject("/Btn"),
        NameObject("/Ff"): NumberObject(1 << 16),  # pushbutton
        NameObject("/T"): TextStringObject(name),
        NameObject("/TU"): TextStringObject(text + " (opens your email program with this PDF attached)"),
        NameObject("/Rect"): ArrayObject([FloatObject(v) for v in (bx, by, bx + bw_, by + bh)]),
        NameObject("/F"): NumberObject(0),  # visible on screen, hidden when printed
        NameObject("/H"): NameObject("/P"),
        NameObject("/AP"): DictionaryObject({
            NameObject("/N"): button_ap(bw_, bh, col, text),
            NameObject("/D"): button_ap(bw_, bh, col, text, 0.3)}),
        NameObject("/A"): js('hnlSend(this, "%s");' % which[name]),
        NameObject("/P"): page.indirect_reference,
    }))

# regenerate field appearances so placeholders sit like typed text in every viewer
writer.update_page_form_field_values(page, {
    "decl_date_day": "DD", "decl_date_month": "Month", "decl_date_year": "Year",
    "player_dob_day": "DD", "player_dob_month": "Month", "player_dob_year": "Year",
    "since_month": "Month", "since_year": "Year", "cur_prov": "NL", "prev_prov": "--"})
acro[NameObject("/NeedAppearances")] = BooleanObject(False)  # keep the drawn button styles

# document-level JavaScript
writer.add_js(DOC_JS)
# open with the viewer showing the form at page width
root[NameObject("/ViewerPreferences")] = DictionaryObject(
    {NameObject("/DisplayDocTitle"): BooleanObject(True)})
root[NameObject("/Lang")] = TextStringObject("en-CA")

writer.compress_identical_objects()
for pg in writer.pages:
    pg.compress_content_streams()
with open(OUT, "wb") as f:
    writer.write(f)
print("wrote", OUT)

#!/usr/bin/env python3
"""Penpot .penpot → PowerPoint .pptx converter.

Reads a .penpot ZIP file and converts frames (boards) into PowerPoint slides.
Supports text formatting (font, size, weight, color, alignment), image fills,
colored rectangles, and nested shape groups.
"""

import zipfile, json, sys, io, os
from functools import lru_cache

from PIL import Image

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.oxml.ns import qn
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.enum.shapes import MSO_SHAPE

# -- Constants --
SLIDE_W = 13.333  # widescreen 16:9 in inches
SLIDE_H = 7.5

ROOT_ID = "00000000-0000-0000-0000-000000000000"


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------

def parse_text_content(node):
    """
    Traverse Penpot text content tree and return a list of (paragraph_attrs, runs)
    tuples, where paragraph_attrs is the closest ancestor dict carrying textAlign
    (or None), and runs is a list of text run dicts.
    """
    paragraphs = []

    def traverse(n, current_para_runs=None, current_para_attrs=None):
        if not isinstance(n, dict):
            return

        # Non-typed container nodes (children of paragraph-set) carry paragraph-level
        # textAlign — track them as current_para_attrs.
        t = n.get("type")
        if not t and n.get("children") is not None:
            pa = n if (n.get("textAlign") or n.get("textDecoration")) else current_para_attrs
            for child in n.get("children", []):
                traverse(child, current_para_runs, pa)
            return

        if t == "paragraph":
            para_runs = []
            pa = n if (n.get("textAlign") or n.get("textDecoration")) else current_para_attrs
            paragraphs.append((pa, para_runs))
            for child in n.get("children", []):
                traverse(child, para_runs, pa)
        elif t == "paragraph-set":
            for child in n.get("children", []):
                traverse(child, current_para_runs, current_para_attrs)
        elif n.get("text") is not None:
            # Text run
            if current_para_runs is not None:
                current_para_runs.append(n)
            else:
                para_runs = [n]
                paragraphs.append((current_para_attrs, para_runs))
        else:
            for child in n.get("children", []):
                traverse(child, current_para_runs, current_para_attrs)

    traverse(node)

    if not paragraphs:
        runs = []
        def traverse_flat(n):
            if isinstance(n, dict):
                if n.get("text") is not None:
                    runs.append(n)
                for child in n.get("children", []):
                    traverse_flat(child)
        traverse_flat(node)
        if runs:
            paragraphs.append((None, runs))

    return paragraphs


def text_align_enum(val):
    """Map Penpot textAlign string → python-pptx PP_ALIGN."""
    return {
        "left": PP_ALIGN.LEFT,
        "center": PP_ALIGN.CENTER,
        "right": PP_ALIGN.RIGHT,
        "justify": PP_ALIGN.JUSTIFY,
    }.get(val)


# ---------------------------------------------------------------------------
# Coordinate helpers (96 dpi)
# ---------------------------------------------------------------------------

def px_to_inches(px):
    return px / 96.0


def _strip_effects(sp):
    """Remove the PowerPoint theme style element that causes drop shadows."""
    style = sp._element.find(qn("p:style"))
    if style is not None:
        sp._element.remove(style)


def _center_crop_image(img_bytes, target_w_in, target_h_in):
    """Center-crop image to match target aspect ratio (like CSS object-fit: cover).

    Returns unchanged bytes if image already matches or on error.
    """
    if target_w_in <= 0 or target_h_in <= 0:
        return img_bytes
    try:
        pil_img = Image.open(io.BytesIO(img_bytes))
        img_w, img_h = pil_img.size
        if img_w <= 0 or img_h <= 0:
            return img_bytes
        target_aspect = target_w_in / target_h_in
        img_aspect = img_w / img_h

        if abs(target_aspect - img_aspect) < 0.01:
            return img_bytes  # already matches

        if target_aspect > img_aspect:
            # Target is wider → crop height
            new_h = int(img_w / target_aspect)
            top = (img_h - new_h) // 2
            pil_img = pil_img.crop((0, top, img_w, top + new_h))
        else:
            # Target is taller → crop width
            new_w = int(img_h * target_aspect)
            left = (img_w - new_w) // 2
            pil_img = pil_img.crop((left, 0, left + new_w, img_h))

        buf = io.BytesIO()
        pil_img.save(buf, format="PNG")
        return buf.getvalue()
    except Exception:
        return img_bytes


# ---------------------------------------------------------------------------
# Shape renderers
# ---------------------------------------------------------------------------

def add_textbox_shape(slide, shape, left_in, top_in, width_in, height_in, scale_y=1.0):
    """Add a formatted textbox to a slide from a Penpot text shape.

    Penpot fontSize is in CSS pixels at 96dpi. The shape position is already
    scaled to slide inches, but font size needs its own px→pt conversion
    using the same scale factor applied to heights (scale_y).
    """
    content = shape.get("content")
    if not content:
        return

    paragraphs_data = parse_text_content(content)
    if not paragraphs_data:
        return

    txBox = slide.shapes.add_textbox(
        Inches(left_in), Inches(top_in),
        Inches(width_in), Inches(height_in),
    )
    tf = txBox.text_frame
    tf.word_wrap = True
    
    # Strip PowerPoint default margins for 1-to-1 design match
    tf.margin_left = Inches(0)
    tf.margin_right = Inches(0)
    tf.margin_top = Inches(0)
    tf.margin_bottom = Inches(0)
    _strip_effects(txBox)

    for i, (para_attrs, para_runs) in enumerate(paragraphs_data):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        
        # Alignment: check paragraph attrs first, then fall back to run-level
        align_val = (para_attrs or {}).get("textAlign")
        if not align_val:
            for run_data in para_runs:
                if run_data.get("textAlign"):
                    align_val = run_data.get("textAlign")
                    break
        if align_val:
            p.alignment = text_align_enum(align_val)

        for run_data in para_runs:
            text_val = run_data.get("text", "")
            if not text_val:
                continue
                
            run_obj = p.add_run()
            run_obj.text = text_val

            font = run_obj.font

            ff = run_data.get("fontFamily")
            ff_cleaned = ""
            if ff:
                ff_cleaned = ff.replace('"', '').strip()
                fw = run_data.get("fontWeight", "400")
                if ff_cleaned in ("Styrene A LC", "Styrene B LC"):
                    try:
                        fw_val = int(fw)
                        if fw_val == 500:
                            ff_cleaned = f"{ff_cleaned} Medium"
                        elif fw_val >= 900:
                            ff_cleaned = f"{ff_cleaned} Black"
                        elif fw_val >= 600:
                            ff_cleaned = f"{ff_cleaned} Bold"
                        else:
                            ff_cleaned = f"{ff_cleaned} Regular"
                    except (ValueError, TypeError):
                        ff_cleaned = f"{ff_cleaned} Regular"
                font.name = ff_cleaned

            fs = run_data.get("fontSize")
            if fs is not None:
                try:
                    # Penpot fontSize is in CSS px at 96dpi. Convert to points
                    # using the same scale factor applied to shape heights.
                    # px * scale_y → inches, *72 → points.
                    font.size = Pt(float(fs) * scale_y * 72)
                except (ValueError, TypeError):
                    pass

            fw = run_data.get("fontWeight", "400")
            try:
                fw_val = int(fw)
                # Avoid synthetic bolding if we mapped to a specific style family name
                if ff_cleaned and any(x in ff_cleaned for x in ("Styrene A LC", "Styrene B LC")):
                    font.bold = False
                else:
                    font.bold = fw_val >= 600
            except (ValueError, TypeError):
                pass

            font.italic = run_data.get("fontStyle") == "italic"

            fills_data = run_data.get("fills", [])
            if fills_data and fills_data[0].get("fillColor"):
                color_hex = fills_data[0]["fillColor"].lstrip("#")
                try:
                    font.color.rgb = RGBColor.from_string(color_hex)
                except Exception:
                    pass


def add_graphic_shape(slide, shape, left_in, top_in, width_in, height_in, zf, file_id):
    """Add a rect / ellipse / path shape (image fill, color fill, or stroke-only)."""
    fills = shape.get("fills", [])
    strokes = shape.get("strokes", [])

    if not fills and not strokes:
        return  # invisible shape

    fill = fills[0] if fills else {}

    # --- Image fill ---
    fill_image = fill.get("fillImage")
    if fill_image:
        media_id = fill_image.get("id")
        img_bytes = resolve_image_bytes(media_id, zf, file_id)
        if img_bytes:
            # Penpot image fills act like object-fit: cover
            img_bytes = _center_crop_image(img_bytes, width_in, height_in)
            slide.shapes.add_picture(
                io.BytesIO(img_bytes),
                Inches(left_in), Inches(top_in),
                Inches(width_in), Inches(height_in),
            )
            return

    # --- Color fill ---
    fill_color = fill.get("fillColor")
    t = shape.get("type", "")
    if t == "circle" or t == "ellipse":
        shape_type = MSO_SHAPE.OVAL
    elif shape.get("r1") or shape.get("r2") or shape.get("r3") or shape.get("r4"):
        # Penpot uses individual corner radii r1-r4 (e.g. r1=48).
        shape_type = MSO_SHAPE.ROUNDED_RECTANGLE
    else:
        shape_type = MSO_SHAPE.RECTANGLE

    sp = slide.shapes.add_shape(
        shape_type,
        Inches(left_in), Inches(top_in),
        Inches(width_in), Inches(height_in),
    )

    # Apply corner radius for rounded rectangles
    if shape_type == MSO_SHAPE.ROUNDED_RECTANGLE:
        r_vals = [shape.get(k) or 0 for k in ("r1", "r2", "r3", "r4")]
        max_r = max(r_vals)
        # Penpot corner radius in px, PPTX expects fraction of smaller side
        shape_w = shape.get("width", 1)
        shape_h = shape.get("height", 1)
        # ponytail: use max uniform radius — PPTX ROUNDED_RECTANGLE only supports
        # one adjustment value; asymmetric per-corner radii lost (upgrade: custom XML shapes)
        fraction = min(max_r / min(shape_w, shape_h), 1.0)
        sp.adjustments[0] = fraction

    _strip_effects(sp)

    if fill_color:
        sp.fill.solid()
        try:
            sp.fill.fore_color.rgb = RGBColor.from_string(fill_color.lstrip("#"))
        except Exception:
            pass
    else:
        sp.fill.background()

    # Strokes / borders
    if strokes:
        stroke = strokes[0]
        sc = stroke.get("strokeColor")
        if sc:
            sp.line.color.rgb = RGBColor.from_string(sc.lstrip("#"))
        sp.line.width = Pt(stroke.get("strokeWidth", 1))
    else:
        sp.line.fill.background()


def add_image_shape(slide, shape, left_in, top_in, width_in, height_in, zf, file_id):
    """Add an image shape (fillImage-based) with aspect-preserving center crop."""
    fills = shape.get("fills", [])
    if fills:
        fi = fills[0].get("fillImage")
        if fi:
            media_id = fi.get("id")
            img_bytes = resolve_image_bytes(media_id, zf, file_id)
            if img_bytes:
                img_bytes = _center_crop_image(img_bytes, width_in, height_in)
                slide.shapes.add_picture(
                    io.BytesIO(img_bytes),
                    Inches(left_in), Inches(top_in),
                    Inches(width_in), Inches(height_in),
                )


@lru_cache(maxsize=None)
def resolve_image_bytes(media_id, zf, file_id):
    """Resolve a media ID to image bytes from objects/{mediaId}.png.

    Penpot media mapping:
      fills[i].fillImage.id  →  files/{fileId}/media/{mediaId}.json  →  {mediaId, ...}
      The media.json's mediaId is the actual object file name.
      Falls back to trying media_id directly as object id.
    """
    if not media_id:
        return None

    # Try exact media mapping file path (fast, no scan)
    if file_id:
        media_path = f"files/{file_id}/media/{media_id}.json"
        try:
            media_info = json.loads(zf.read(media_path))
            obj_id = media_info.get("mediaId", media_id)
        except (KeyError, json.JSONDecodeError):
            obj_id = media_id
    else:
        obj_id = media_id

    for ext in ("png", "jpg", "jpeg"):
        path = f"objects/{obj_id}.{ext}"
        if path in zf.namelist():
            return zf.read(path)

    return None


# ---------------------------------------------------------------------------
# Main conversion
# ---------------------------------------------------------------------------

def convert_penpot_to_pptx(input_path, output_path, min_width=0):
    """Open .penpot ZIP, find frames, and produce a .pptx file."""

    print("[PROGRESS] 10: Чтение ZIP-архива...")
    sys.stdout.flush()
    with zipfile.ZipFile(input_path, "r") as zf:
        # --- Manifest ---
        manifest = json.loads(zf.read("manifest.json"))
        file_entry = manifest["files"][0]
        file_id = file_entry["id"]

        # --- Find page id ---
        page_prefix = f"files/{file_id}/pages/"
        page_id = None
        for name in zf.namelist():
            if name.startswith(page_prefix) and name.endswith(".json") and name.count("/") == 3:
                page_id = json.loads(zf.read(name))["id"]
                break
        if not page_id:
            print("ERROR: could not determine page id")
            sys.exit(1)

        # --- Load all shapes ---
        page_dir = f"files/{file_id}/pages/{page_id}/"
        all_shapes = {}
        for name in zf.namelist():
            if name.startswith(page_dir) and name.endswith(".json"):
                obj = json.loads(zf.read(name))
                all_shapes[obj["id"]] = obj

        print("[PROGRESS] 30: Анализ структуры фреймов...")
        sys.stdout.flush()
        # --- Find root ---
        root = all_shapes.get(ROOT_ID)
        if not root:
            print("ERROR: root frame not found")
            sys.exit(1)

        # --- Collect slides (visible, non-root, non-component frames) ---
        slides = []
        skipped_by_viewer = []

        def collect_slides(shape_ids):
            for sid in shape_ids:
                obj = all_shapes.get(sid)
                if not obj:
                    continue
                if obj.get("componentRoot") or obj.get("hideInViewer"):
                    if obj.get("shapes"):
                        collect_slides(obj["shapes"])
                    continue
                if obj["type"] == "frame" and sid != ROOT_ID:
                    # Penpot auto-sets showInViewer=false for nested boards.
                    # Respect this as the primary slide filter.
                    if not obj.get("showInViewer", True):
                        skipped_by_viewer.append(obj)
                        continue
                    slides.append(obj)
                else:
                    # Only recurse into non-frame containers (groups, roots) to find top-level Boards
                    if obj.get("shapes"):
                        collect_slides(obj["shapes"])

        collect_slides(root.get("shapes", []))

        if min_width > 0:
            slides = [s for s in slides if s.get("width", 0) >= min_width]
            # ponytail: --min-width is safety net for boards the designer forgot to nest;
            # upgrade path: designer fixes Penpot structure, then --min-width becomes redundant

        if skipped_by_viewer:
            print(f"Skipped {len(skipped_by_viewer)} board(s) hidden from View mode:")
            for s in skipped_by_viewer:
                print(f"  [{s['id'][:8]}] '{s['name']}'  ({s['width']:.0f}x{s['height']:.0f} px)")

        print(f"Found {len(slides)} slide(s):")
        for s in slides:
            print(f"  [{s['id'][:8]}] '{s['name']}'  ({s['width']:.0f}x{s['height']:.0f} px)  shapes={len(s.get('shapes', []))}")

        if not slides:
            print("WARNING: no slides found. Nothing to export.")
            return

        # --- Build PPTX ---
        prs = Presentation()
        prs.slide_width = Inches(SLIDE_W)
        prs.slide_height = Inches(SLIDE_H)

        # Use a truly blank layout — create one dynamically
        blank_layout = prs.slide_layouts[6]  # index 6 = blank in default template
        # If that fails, strip placeholders from any layout
        try:
            _ = blank_layout.placeholders
        except Exception:
            blank_layout = prs.slide_layouts[-1]

        total_slides = len(slides)
        for idx, frame in enumerate(slides):
            percent = int(30 + (idx / total_slides) * 50)
            slide_name = frame.get("name", f"Слайд {idx+1}")
            print(f"[PROGRESS] {percent}: Конвертация слайда {idx+1}: {slide_name}...")
            sys.stdout.flush()

            slide = prs.slides.add_slide(blank_layout)

            # Frame background fill → full-slide rect
            _draw_background(slide, frame)

            # Coordinates and scales of the slide root frame (Board)
            slide_x = frame.get("x", 0)
            slide_y = frame.get("y", 0)
            slide_w = frame.get("width", 1920)
            slide_h = frame.get("height", 1080)
            scale_x = SLIDE_W / slide_w
            scale_y = SLIDE_H / slide_h

            # Children shapes
            _process_shapes(slide, frame, all_shapes, zf, file_id, slide_x, slide_y, scale_x, scale_y)

        print("[PROGRESS] 85: Генерация и сохранение PowerPoint презентации...")
        sys.stdout.flush()
        prs.save(output_path)
        print(f"\nSaved: {output_path} ({len(slides)} slide(s))")
        print("[PROGRESS] 100: Презентация успешно сохранена!")
        sys.stdout.flush()

        # Font embedding — disabled (shutil will read fonts from the system)
        # fonts_dir = os.path.join(os.path.dirname(__file__) or '.', 'fonts')
        # embed_fonts_direct(output_path, fonts_dir)


# ---------------------------------------------------------------------------
# Direct ZIP font embedding (no COM dependency)
# ---------------------------------------------------------------------------

def get_font_metadata(file_path):
    """Parse the TTF/OTF 'name' table to extract family and subfamily names."""
    import struct
    try:
        with open(file_path, "rb") as f:
            sfnt_version = f.read(4)
            num_tables = struct.unpack(">H", f.read(2))[0]
            f.seek(12)
            
            name_table_offset = None
            for _ in range(num_tables):
                tag = f.read(4)
                checksum = f.read(4)
                offset = struct.unpack(">I", f.read(4))[0]
                length = struct.unpack(">I", f.read(4))[0]
                
                if tag == b"name":
                    name_table_offset = offset
                    break
            
            if name_table_offset is None:
                return None

            f.seek(name_table_offset)
            format_selector, count, string_offset = struct.unpack(">HHH", f.read(6))
            
            records = []
            for _ in range(count):
                platform_id, encoding_id, language_id, name_id, length, offset = struct.unpack(">HHHHHH", f.read(12))
                records.append({
                    'platform_id': platform_id,
                    'encoding_id': encoding_id,
                    'language_id': language_id,
                    'name_id': name_id,
                    'length': length,
                    'offset': offset
                })
                
            names = {}
            for r in records:
                if r['name_id'] not in (1, 2, 4, 16, 17):
                    continue
                
                f.seek(name_table_offset + string_offset + r['offset'])
                string_bytes = f.read(r['length'])
                
                try:
                    if r['platform_id'] in (0, 3):
                        decoded = string_bytes.decode('utf-16be')
                    elif r['platform_id'] == 1:
                        decoded = string_bytes.decode('mac_roman', errors='ignore')
                    else:
                        decoded = string_bytes.decode('utf-8', errors='ignore')
                except Exception:
                    continue
                
                decoded = decoded.replace('\x00', '').strip()
                
                k = r['name_id']
                if k not in names or r['platform_id'] in (0, 3):
                    names[k] = decoded

            family = names.get(16, names.get(1))
            subfamily = names.get(17, names.get(2))
            
            return {
                'family': family,
                'subfamily': subfamily
            }
    except Exception:
        return None


def classify_font_styles(fonts_dir):
    """Scan fonts_dir and group fonts by their family, mapping them to style slots."""
    font_metadata_list = []
    if not os.path.isdir(fonts_dir):
        return {}
        
    for fname in os.listdir(fonts_dir):
        if fname.lower().endswith(('.ttf', '.otf')):
            path = os.path.join(fonts_dir, fname)
            meta = get_font_metadata(path)
            if meta and meta.get('family'):
                font_metadata_list.append((path, meta))
                
    by_family = {}
    for path, meta in font_metadata_list:
        family = meta['family']
        subfamily = meta.get('subfamily') or ''
        
        # Treat Medium and Black as separate families for PowerPoint compatibility
        if subfamily in ('Medium', 'Black'):
            family = f"{family} {subfamily}"
            meta['family'] = family
            meta['subfamily'] = 'Regular'
            
        by_family.setdefault(family, []).append((path, meta))
        
    family_mappings = {}
    for family, items in by_family.items():
        regular_path = None
        bold_path = None
        italic_path = None
        bold_italic_path = None
        
        items = sorted(items, key=lambda x: x[0])
        
        def has_any(subfamily, tags):
            return any(t in subfamily.lower() for t in tags)
            
        for path, meta in items:
            sub = meta.get('subfamily') or ''
            sub_lower = sub.lower()
            is_italic = has_any(sub_lower, ['italic', 'oblique'])
            is_bold = has_any(sub_lower, ['bold', 'black', 'heavy', 'semibold', 'demibold'])
            
            if is_italic and is_bold:
                if not bold_italic_path:
                    bold_italic_path = path
            elif is_italic:
                if not italic_path:
                    italic_path = path
            elif is_bold:
                if not bold_path or sub_lower == 'bold':
                    bold_path = path
            else:
                if not regular_path or sub_lower in ('regular', 'book'):
                    regular_path = path
                    
        if not regular_path:
            for path, meta in items:
                sub = (meta.get('subfamily') or '').lower()
                if not has_any(sub, ['bold', 'black', 'heavy', 'italic', 'oblique']):
                    regular_path = path
                    break
            if not regular_path and items:
                regular_path = items[0][0]
                
        family_mappings[family] = {
            'regular': regular_path,
            'bold': bold_path,
            'italic': italic_path,
            'boldItalic': bold_italic_path
        }
    return family_mappings


def embed_fonts_direct(pptx_path, fonts_dir):
    """Embed .ttf/.otf fonts directly into the PPTX ZIP archive.

    This maps fonts to their families and styles, obfuscates the first 32 bytes
    using a generated UUID key reversed per the OOXML spec, writes them into
    ppt/fonts/{UUID}.odttf, registers them in [Content_Types].xml, builds
    relationships in presentation.xml.rels, and constructs the embeddedFontLst
    element inside ppt/presentation.xml.
    """
    if not os.path.isdir(fonts_dir):
        return

    mappings = classify_font_styles(fonts_dir)
    if not mappings:
        return

    import tempfile, uuid
    import xml.etree.ElementTree as ET

    # Generate GUID and relation details for each font file
    path_to_info = {}
    font_idx = 1
    
    for family, styles in mappings.items():
        for style_name, fpath in styles.items():
            if not fpath:
                continue
            if fpath in path_to_info:
                continue
            
            font_uuid = uuid.uuid4()
            uuid_str = str(font_uuid).upper()
            encoded_name = f"%7B{uuid_str}%7D.odttf"
            
            # Prepare XOR key: big-endian bytes of the GUID reversed
            raw_hex = uuid_str.replace('-', '')
            guid_bytes = bytes.fromhex(raw_hex)
            key = guid_bytes[::-1]
            
            # Read and obfuscate
            try:
                with open(fpath, 'rb') as f:
                    raw = bytearray(f.read())
                
                # XOR the first 32 bytes
                for j in range(min(32, len(raw))):
                    raw[j] ^= key[j % 16]
                    
                archive_path = f"ppt/fonts/{encoded_name}"
                r_id = f"rIdFont{font_idx}"
                font_idx += 1
                
                path_to_info[fpath] = {
                    'archive_path': archive_path,
                    'r_id': r_id,
                    'data': bytes(raw),
                    'encoded_name': encoded_name
                }
                print(f"  Embedding font: {fpath} -> {archive_path} (rId: {r_id})")
            except Exception as e:
                print(f"WARNING: failed to read/obfuscate font {fpath}: {e}")

    if not path_to_info:
        return

    # Read original PPTX, write new one with fonts added
    tmp_fd, tmp_path = tempfile.mkstemp(suffix='.pptx')
    os.close(tmp_fd)

    with zipfile.ZipFile(pptx_path, 'r') as zin:
        with zipfile.ZipFile(tmp_path, 'w', zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                data = zin.read(item.filename)

                if item.filename == '[Content_Types].xml':
                    ct_xml = data.decode('utf-8')
                    insertion = ''
                    for fpath, info in path_to_info.items():
                        insertion += f'<Override PartName="/{info["archive_path"]}" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>\n'
                    if '.odttf' not in ct_xml:
                        insertion += '<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>\n'
                    ct_xml = ct_xml.replace('</Types>', f'{insertion}</Types>')
                    data = ct_xml.encode('utf-8')

                elif item.filename == 'ppt/_rels/presentation.xml.rels':
                    rels_xml = data.decode('utf-8')
                    rels_insertion = ''
                    for fpath, info in path_to_info.items():
                        rels_insertion += (
                            f'<Relationship Id="{info["r_id"]}" '
                            f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" '
                            f'Target="fonts/{info["encoded_name"]}" '
                            f'TargetMode="Internal"/>\n'
                        )
                    rels_xml = rels_xml.replace('</Relationships>', f'{rels_insertion}</Relationships>')
                    data = rels_xml.encode('utf-8')

                elif item.filename == 'ppt/presentation.xml':
                    ET.register_namespace('p', 'http://schemas.openxmlformats.org/presentationml/2006/main')
                    ET.register_namespace('r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
                    ET.register_namespace('a', 'http://schemas.openxmlformats.org/drawingml/2006/main')
                    
                    root = ET.fromstring(data)
                    p_ns = 'http://schemas.openxmlformats.org/presentationml/2006/main'
                    r_ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
                    
                    embedded_font_lst = ET.Element(f'{{{p_ns}}}embeddedFontLst')
                    
                    for family, styles in mappings.items():
                        embedded_font = ET.SubElement(embedded_font_lst, f'{{{p_ns}}}embeddedFont')
                        ET.SubElement(embedded_font, f'{{{p_ns}}}font', typeface=family)
                        
                        for style_name in ('regular', 'bold', 'italic', 'boldItalic'):
                            fpath = styles.get(style_name)
                            if fpath and fpath in path_to_info:
                                r_id = path_to_info[fpath]['r_id']
                                ET.SubElement(embedded_font, f'{{{p_ns}}}{style_name}', {f'{{{r_ns}}}id': r_id})
                                
                    # Order elements correctly per OpenXML schema sequence
                    order = [
                        f'{{{p_ns}}}sldMasterIdLst',
                        f'{{{p_ns}}}notesMasterIdLst',
                        f'{{{p_ns}}}handoutMasterIdLst',
                        f'{{{p_ns}}}sldIdLst',
                        f'{{{p_ns}}}sldSz',
                        f'{{{p_ns}}}notesSz',
                        f'{{{p_ns}}}smartTags',
                        f'{{{p_ns}}}embeddedFontLst',
                        f'{{{p_ns}}}custShowLst',
                        f'{{{p_ns}}}photoAlbum',
                        f'{{{p_ns}}}custDataLst',
                        f'{{{p_ns}}}kinsoku',
                        f'{{{p_ns}}}defaultTextStyle',
                        f'{{{p_ns}}}modifyVerifier',
                        f'{{{p_ns}}}extLst'
                    ]
                    
                    children = list(root)
                    children.append(embedded_font_lst)
                    
                    tag_to_index = {tag: idx for idx, tag in enumerate(order)}
                    children.sort(key=lambda x: tag_to_index.get(x.tag, 999))
                    
                    root[:] = children
                    data = b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + ET.tostring(root, encoding='utf-8')

                zout.writestr(item, data)

            # Add obfuscated font files
            for fpath, info in path_to_info.items():
                zout.writestr(info['archive_path'], info['data'])

    os.replace(tmp_path, pptx_path)
    print(f"  Embedded {len(path_to_info)} font files via direct ZIP manipulation")


def _draw_background(slide, frame):
    """If the frame has a solid fill, draw a full-slide background rectangle."""
    fills = frame.get("fills", [])
    if fills:
        fc = fills[0].get("fillColor")
        if fc:
            sp = slide.shapes.add_shape(
                MSO_SHAPE.RECTANGLE,
                Inches(0), Inches(0),
                Inches(SLIDE_W), Inches(SLIDE_H),
            )
            sp.fill.solid()
            try:
                sp.fill.fore_color.rgb = RGBColor.from_string(fc.lstrip("#"))
            except Exception:
                pass
            sp.line.fill.background()
            _strip_effects(sp)


def _process_shapes(slide, parent_frame, all_shapes, zf, file_id, slide_x, slide_y, scale_x, scale_y):
    """Recursively add child shapes to the slide, positioned relative to slide origin."""
    for sid in parent_frame.get("shapes", []):
        shape = all_shapes.get(sid)
        if not shape:
            continue

        # Component instance or hidden → skip as shape but recurse its children
        if shape.get("componentRoot") or shape.get("hideInViewer"):
            if shape.get("shapes"):
                _process_shapes(slide, shape, all_shapes, zf, file_id, slide_x, slide_y, scale_x, scale_y)
            continue

        # Relative position within slide frame, scaled to slide inches
        # For shapes with null x/y (e.g. paths inside groups), fall back to selrect
        if (shape.get("x") is None or shape.get("width") is None) and shape.get("selrect"):
            sr = shape["selrect"]
            sh_x = sr.get("x", 0)
            sh_y = sr.get("y", 0)
            sh_w = sr.get("width", 1)
            sh_h = sr.get("height", 1)
            left = (sh_x - slide_x) * scale_x
            top = (sh_y - slide_y) * scale_y
            width = sh_w * scale_x
            height = sh_h * scale_y
        else:
            left = ((shape.get("x") or 0) - slide_x) * scale_x
            top = ((shape.get("y") or 0) - slide_y) * scale_y
            width = (shape.get("width") or 0) * scale_x
            height = (shape.get("height") or 0) * scale_y

        t = shape.get("type")

        if t == "text":
            add_textbox_shape(slide, shape, left, top, width, height, scale_y)
        elif t in ("rect", "circle", "ellipse", "path"):
            add_graphic_shape(slide, shape, left, top, width, height, zf, file_id)
        elif t == "image":
            add_image_shape(slide, shape, left, top, width, height, zf, file_id)
        elif t in ("group", "frame"):
            # Groups and nested frames: recurse to process their children relative to the slide
            _process_shapes(slide, shape, all_shapes, zf, file_id, slide_x, slide_y, scale_x, scale_y)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def main():
    import argparse
    parser = argparse.ArgumentParser(description="Convert Penpot presentation to PPTX.")
    parser.add_argument("input_file", help="Path to input .penpot file")
    parser.add_argument("output_file", nargs="?", help="Path to output .pptx file")
    parser.add_argument("--min-width", type=float, default=0, help="Minimum width in pixels for a Board to be treated as a slide (useful to skip small cards/components)")

    args = parser.parse_args()

    input_file = args.input_file
    output_file = args.output_file
    if not output_file:
        output_file = os.path.splitext(input_file)[0] + ".pptx"

    if not os.path.isfile(input_file):
        print(f"ERROR: input file not found: {input_file}")
        sys.exit(1)

    print(f"Converting: {input_file}  ->  {output_file}")
    convert_penpot_to_pptx(input_file, output_file, min_width=args.min_width)


if __name__ == "__main__":
    main()

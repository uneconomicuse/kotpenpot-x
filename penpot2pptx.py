#!/usr/bin/env python3
"""Penpot .penpot → PowerPoint .pptx converter.

Reads a .penpot ZIP file and converts frames (boards) into PowerPoint slides.
Supports text formatting (font, size, weight, color, alignment), image fills,
colored rectangles, and nested shape groups.
"""

import zipfile, json, sys, io, os
from functools import lru_cache

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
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

def extract_text_runs(node):
    """Recursively extract all leaf text nodes from a Penpot content tree."""
    runs = []
    if isinstance(node, dict):
        if node.get("text") is not None:
            runs.append(node)
        for child in node.get("children", []):
            runs.extend(extract_text_runs(child))
    return runs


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


# ---------------------------------------------------------------------------
# Shape renderers
# ---------------------------------------------------------------------------

def add_textbox_shape(slide, shape, left_in, top_in, width_in, height_in):
    """Add a formatted textbox to a slide from a Penpot text shape."""
    content = shape.get("content")
    if not content:
        return

    runs = extract_text_runs(content)
    if not runs:
        return

    txBox = slide.shapes.add_textbox(
        Inches(left_in), Inches(top_in),
        Inches(width_in), Inches(height_in),
    )
    tf = txBox.text_frame
    tf.word_wrap = True

    for i, run_data in enumerate(runs):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()

        # Paragraph alignment (from any run that carries it)
        align_val = run_data.get("textAlign")
        if align_val:
            p.alignment = text_align_enum(align_val)

        run_obj = p.add_run()
        run_obj.text = run_data.get("text", "")

        font = run_obj.font

        ff = run_data.get("fontFamily")
        if ff:
            font.name = ff

        fs = run_data.get("fontSize")
        if fs is not None:
            try:
                font.size = Pt(float(fs))
            except (ValueError, TypeError):
                pass

        fw = run_data.get("fontWeight", "400")
        try:
            font.bold = int(fw) >= 600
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
            slide.shapes.add_picture(
                io.BytesIO(img_bytes),
                Inches(left_in), Inches(top_in),
                Inches(width_in), Inches(height_in),
            )
            return

    # --- Color fill ---
    fill_color = fill.get("fillColor")
    shape_type = MSO_SHAPE.RECTANGLE if shape.get("type") in ("rect", "path") else MSO_SHAPE.OVAL

    sp = slide.shapes.add_shape(
        shape_type,
        Inches(left_in), Inches(top_in),
        Inches(width_in), Inches(height_in),
    )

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
    """Add an image shape (fillImage-based)."""
    fills = shape.get("fills", [])
    if fills:
        fi = fills[0].get("fillImage")
        if fi:
            media_id = fi.get("id")
            img_bytes = resolve_image_bytes(media_id, zf, file_id)
            if img_bytes:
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

def convert_penpot_to_pptx(input_path, output_path):
    """Open .penpot ZIP, find frames, and produce a .pptx file."""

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

        # --- Find root ---
        root = all_shapes.get(ROOT_ID)
        if not root:
            print("ERROR: root frame not found")
            sys.exit(1)

        # --- Collect slides (visible, non-root, non-component frames) ---
        slides = []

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
                    slides.append(obj)
                if obj.get("shapes"):
                    collect_slides(obj["shapes"])

        collect_slides(root.get("shapes", []))

        print(f"Found {len(slides)} slide(s):")
        for s in slides:
            print(f"  [{s['id'][:8]}] '{s['name']}'  ({s['width']:.0f}×{s['height']:.0f} px)  shapes={len(s.get('shapes', []))}")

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

        for frame in slides:
            slide = prs.slides.add_slide(blank_layout)

            # Frame background fill → full-slide rect
            _draw_background(slide, frame)

            # Children shapes
            _process_shapes(slide, frame, all_shapes, zf, file_id)

        prs.save(output_path)
        print(f"\nSaved: {output_path} ({len(slides)} slide(s))")

        # Font embedding on Windows
        if os.name == "nt":
            registered = []
            fonts_dir = os.path.join(os.path.dirname(__file__) or '.', 'fonts')
            if os.path.isdir(fonts_dir) and any(
                f.lower().endswith(('.ttf', '.otf')) for f in os.listdir(fonts_dir)
            ):
                print("  Registering custom fonts from fonts/ directory...")
                registered = register_fonts_from_dir(fonts_dir)
            try:
                embed_fonts_win32(output_path)
            finally:
                if registered:
                    unregister_fonts(registered)


# ---------------------------------------------------------------------------
# Font registration helpers (Windows API, temporary before COM embedding)
# ---------------------------------------------------------------------------

def register_fonts_from_dir(fonts_dir):
    """Temporarily register all .ttf/.otf fonts from a directory for the
    current process via Windows AddFontResourceEx (FR_PRIVATE).
    Returns list of absolute paths registered (for cleanup)."""
    import ctypes
    from ctypes import wintypes

    if not os.path.isdir(fonts_dir):
        return []

    FR_PRIVATE = 0x10  # Font available only to this process
    AddFontResourceEx = ctypes.windll.gdi32.AddFontResourceExW
    AddFontResourceEx.restype = wintypes.BOOL

    registered = []
    for fname in sorted(os.listdir(fonts_dir)):
        if fname.lower().endswith(('.ttf', '.otf')):
            path = os.path.abspath(os.path.join(fonts_dir, fname))
            # Try FR_PRIVATE first, fall back to FR_NOT_ENUM (0x20), then 0
            for flags in (FR_PRIVATE, 0x20, 0):
                if AddFontResourceEx(path, flags, 0):
                    registered.append(path)
                    print(f"  Registered font: {fname}")
                    break
            else:
                print(f"  Warning: could not register font: {fname}")
    return registered


def unregister_fonts(font_paths):
    """Remove temporarily registered fonts via RemoveFontResourceEx."""
    import ctypes
    RemoveFontResourceEx = ctypes.windll.gdi32.RemoveFontResourceExW

    for path in font_paths:
        try:
            RemoveFontResourceEx(path, 0x10, 0)
        except Exception:
            pass


def embed_fonts_win32(pptx_path):
    """Open PPTX in PowerPoint via COM and embed fonts (Windows only)."""
    try:
        import win32com.client
    except ImportError:
        print("  Font embedding skipped: install pywin32 (`pip install pywin32`)")
        return

    abs_path = os.path.abspath(pptx_path)
    try:
        powerpoint = win32com.client.Dispatch("PowerPoint.Application")
        presentation = powerpoint.Presentations.Open(abs_path)
        # ppSaveAsDefault = 1, EmbedTrueTypeFonts = True
        presentation.SaveAs(abs_path, 1, True)
        presentation.Close()
        print(f"  Fonts embedded in: {os.path.basename(pptx_path)}")
    except Exception as e:
        print(f"  Font embedding failed: {e}")
    finally:
        try:
            powerpoint.Quit()
        except Exception:
            pass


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


def _process_shapes(slide, parent_frame, all_shapes, zf, file_id):
    """Recursively add child shapes to the slide, positioned relative to parent."""
    parent_x = parent_frame.get("x", 0)
    parent_y = parent_frame.get("y", 0)
    parent_w = parent_frame.get("width", 1920)
    parent_h = parent_frame.get("height", 1080)

    # Scale factor: map frame pixels → slide inches
    scale_x = SLIDE_W / parent_w
    scale_y = SLIDE_H / parent_h

    for sid in parent_frame.get("shapes", []):
        shape = all_shapes.get(sid)
        if not shape:
            continue

        # Component instance or hidden → skip as shape but recurse its children
        if shape.get("componentRoot") or shape.get("hideInViewer"):
            if shape.get("shapes"):
                _process_shapes(slide, shape, all_shapes, zf, file_id)
            continue

        # Relative position within parent frame, scaled to slide inches
        left = (shape.get("x", 0) - parent_x) * scale_x
        top = (shape.get("y", 0) - parent_y) * scale_y
        width = shape.get("width", 0) * scale_x
        height = shape.get("height", 0) * scale_y

        t = shape.get("type")

        if t == "text":
            add_textbox_shape(slide, shape, left, top, width, height)
        elif t in ("rect", "ellipse", "path"):
            add_graphic_shape(slide, shape, left, top, width, height, zf, file_id)
        elif t == "image":
            add_image_shape(slide, shape, left, top, width, height, zf, file_id)
        elif t in ("group", "frame"):
            # Groups and nested frames: use them as coordinate origin for children
            _process_shapes(slide, shape, all_shapes, zf, file_id)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def main():
    if len(sys.argv) < 2:
        print("Usage: python penpot2pptx.py <input.penpot> [output.pptx]")
        sys.exit(1)

    input_file = sys.argv[1]
    output_file = sys.argv[2] if len(sys.argv) > 2 else os.path.splitext(input_file)[0] + ".pptx"

    if not os.path.isfile(input_file):
        print(f"ERROR: input file not found: {input_file}")
        sys.exit(1)

    print(f"Converting: {input_file}  →  {output_file}")
    convert_penpot_to_pptx(input_file, output_file)


if __name__ == "__main__":
    main()

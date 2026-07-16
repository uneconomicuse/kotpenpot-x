import os
from PIL import Image

raw_path = r"C:\Users\Roman\.gemini\antigravity\brain\d64d5252-437f-409a-9072-3061a8dbcb0d\white_cat_spritesheet_1784209124630.jpg"
output_dir = r"c:\0_pets\penpot-pptx\public"

img = Image.open(raw_path).convert("RGBA")
width, height = img.size
pixels = img.load()

# 1. Clean the entire image using palette quantization
clean_img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
clean_pixels = clean_img.load()

def get_clean_color(r, g, b):
    # Check if background grey check
    # Check colors are around 86 and 137, pure grays
    sat = max(r, g, b) - min(r, g, b)
    avg = (r + g + b) // 3
    
    if sat < 5 and 60 < avg < 160:
        return (0, 0, 0, 0)
        
    # Classify into cat colors
    # Pure White Body
    if r > 215 and g > 215 and b > 215 and sat < 15:
        return (255, 255, 255, 255)
        
    # Black Outline
    if avg < 100 and sat < 20:
        return (0, 0, 0, 255)
        
    # Orange (Ears, tail details)
    # High red, medium green, low blue
    if r > 160 and g > 80 and b < 160 and (r - b > 35):
        return (240, 140, 60, 255)
        
    # Pink (Cheeks, inner ears)
    # High red, medium green, medium/high blue
    if r > 210 and g < 235 and b > 180 and (r - g > 8):
        return (250, 160, 160, 255)
        
    # Grey shadow (belly shading, tail tip shadow)
    if r > 140 and g > 140 and b > 140 and sat < 15:
        return (220, 225, 235, 255)
        
    # Default to transparent for anything else
    return (0, 0, 0, 0)

for y in range(height):
    for x in range(width):
        r, g, b, a = pixels[x, y]
        clean_pixels[x, y] = get_clean_color(r, g, b)

# Coordinates from find_gen_grid.py
idle_coords = [
    (111, 99, 195, 178),
    (214, 98, 297, 178),
    (316, 98, 399, 178),
    (418, 98, 501, 178),
    (521, 98, 604, 178),
    (625, 95, 707, 178),
    (727, 98, 809, 178),
    (828, 99, 911, 178)
]

walk_coords = [
    (109, 201, 199, 281),
    (209, 200, 300, 281),
    (311, 200, 404, 282),
    (413, 197, 507, 281),
    (515, 198, 609, 279),
    (618, 197, 712, 279),
    (723, 198, 815, 280),
    (823, 197, 916, 281)
]

dash_coords = [
    (186, 526, 290, 602),
    (298, 526, 402, 600),
    (409, 526, 512, 601),
    (516, 526, 615, 604),
    (618, 526, 717, 603),
    (720, 526, 819, 604)
]

sleep_coords = [
    (215, 956, 302, 1014),
    (316, 956, 403, 1014),
    (418, 956, 506, 1014),
    (522, 956, 609, 1014),
    (624, 959, 711, 1016)
]

hurt_coords = [
    (723, 730, 798, 819),
    (825, 726, 916, 819),
    (926, 730, 1002, 819)
]

jump_coords = [
    (112, 327, 199, 406),
    (215, 327, 300, 406),
    (312, 311, 402, 406),
    (415, 288, 504, 382),
    (513, 288, 607, 374),
    (622, 301, 711, 391),
    (725, 317, 812, 405)
]

roll_coords = [
    (215, 826, 292, 921),
    (315, 829, 400, 921),
    (429, 834, 503, 920),
    (521, 835, 607, 921),
    (618, 874, 712, 921),
    (720, 875, 816, 921),
    (822, 877, 917, 921)
]

def compile_animation(coords_list, output_name, is_jump=False):
    num_frames = len(coords_list)
    sheet = Image.new("RGBA", (64 * num_frames, 64), (0, 0, 0, 0))
    scale = 48.0 / 79.0
    ground_y = 406
    
    for i, coords in enumerate(coords_list):
        min_x, min_y, max_x, max_y = coords
        frame = clean_img.crop((min_x, min_y, max_x + 1, max_y + 1))
        
        # Resize using nearest neighbor
        new_w = int(frame.width * scale)
        new_h = int(frame.height * scale)
        if new_w <= 0: new_w = 1
        if new_h <= 0: new_h = 1
        
        frame_resized = frame.resize((new_w, new_h), Image.Resampling.NEAREST)
        
        cx = (64 - new_w) // 2
        
        if is_jump:
            offset_y = ground_y - max_y
            scaled_offset = int(offset_y * scale)
            cy = 58 - new_h - scaled_offset
        else:
            cy = 58 - new_h
            
        sheet.paste(frame_resized, (i * 64 + cx, cy))
        
    out_path = os.path.join(output_dir, output_name)
    sheet.save(out_path)
    print(f"Saved clean sprite sheet: {output_name} ({num_frames} frames)")

compile_animation(idle_coords, "cat-idle.png")
compile_animation(walk_coords, "cat-walk.png")
compile_animation(dash_coords, "cat-dash.png")
compile_animation(sleep_coords, "cat-sleep.png")
compile_animation(hurt_coords, "cat-hurt.png")
compile_animation(jump_coords, "cat-jump.png", is_jump=True)
compile_animation(roll_coords, "cat-roll.png")

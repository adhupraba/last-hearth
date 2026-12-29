// LAST HEARTH native world renderer (Linux): software compositor for the Blood
// `lh.render.build_world_ops` JSON (same ops the browser paints in web/world.js), using the
// pre-baked 3D sprite atlas + ground tiles in game/assets/native/native_world.bin.
// Renders one opaque RGBA frame per call; Blood uploads it through the ui image API.

#define _GNU_SOURCE
#include <png.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <unistd.h>
#include <limits.h>
#include <time.h>
static int g_prof = -1;
static double pnow(void) { struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts); return ts.tv_sec * 1000.0 + ts.tv_nsec / 1e6; }
static double pt0, ptg, ptp, ptsh, ptord, ptgr, ptfog, ptli, ptvg;
#define PROF_START() if (g_prof < 0) g_prof = getenv("LH_WORLD_PROFILE") ? 1 : 0; if (g_prof) pt0 = pnow();
#define PROF_END(var) if (g_prof) { double n_ = pnow(); var += n_ - pt0; pt0 = n_; }

#define PI_F 3.14159265358979f

// ---------------------------------------------------------------- types

typedef struct { int w, h; uint32_t *px; } Img;

typedef struct {
    int kind;        // 0 solid, 1 linear, 2 radial, 3 pattern
    float r, g, b, a;
    float x0, y0, x1, y1; // linear endpoints / radial center + radii (p[0]=cx,p[1]=cy,p[2]=r0,p[3]=r1)
    int nstops;
    struct { float t, r, g, b, a; } stops[6];
    Img *tile;       // pattern tile
    float tile_m;    // world metres per tile repeat
    float pat_alpha; // alpha multiplier for pattern fills
} Paint;

typedef struct {
    float a, b, c, d, e, f;
} Mat;

static inline void mat_id(Mat *m) { m->a = 1; m->b = 0; m->c = 0; m->d = 1; m->e = 0; m->f = 0; }
static inline void mat_mul(const Mat *p, const Mat *q, Mat *o) {
    // result = p * q
    Mat r;
    r.a = p->a * q->a + p->c * q->b;
    r.b = p->b * q->a + p->d * q->b;
    r.c = p->a * q->c + p->c * q->d;
    r.d = p->b * q->c + p->d * q->d;
    r.e = p->a * q->e + p->c * q->f + p->e;
    r.f = p->b * q->e + p->d * q->f + p->f;
    *o = r;
}
static inline int mat_inv(const Mat *m, Mat *inv) {
    float det = m->a * m->d - m->b * m->c;
    if (fabsf(det) < 1e-12f) return 0;
    float id = 1.0f / det;
    inv->a = m->d * id;
    inv->b = -m->b * id;
    inv->c = -m->c * id;
    inv->d = m->a * id;
    inv->e = (m->c * m->f - m->d * m->e) * id;
    inv->f = (m->b * m->e - m->a * m->f) * id;
    return 1;
}
static inline void mat_pt(const Mat *m, float x, float y, float *ox, float *oy) {
    *ox = m->a * x + m->c * y + m->e;
    *oy = m->b * x + m->d * y + m->f;
}

// canvas state
static Img *g_tgt = NULL;
static Mat g_mat;
static float g_alpha = 1.0f;
static int g_comp = 0; // 0 source-over, 1 lighter, 2 multiply
static struct { Mat m; float alpha; int comp; } g_stack[24];
static int g_sp = 0;

static void c_save(void) {
    if (g_sp < 24) { g_stack[g_sp].m = g_mat; g_stack[g_sp].alpha = g_alpha; g_stack[g_sp].comp = g_comp; g_sp++; }
}
static void c_restore(void) {
    if (g_sp > 0) { g_sp--; g_mat = g_stack[g_sp].m; g_alpha = g_stack[g_sp].alpha; g_comp = g_stack[g_sp].comp; }
}
static void c_set_transform(float a, float b, float c, float d, float e, float f) {
    g_mat.a = a; g_mat.b = b; g_mat.c = c; g_mat.d = d; g_mat.e = e; g_mat.f = f;
}
static void c_translate(float x, float y) {
    Mat t = {1, 0, 0, 1, x, y}, r;
    mat_mul(&g_mat, &t, &r);
    g_mat = r;
}
static void c_scale(float x, float y) {
    Mat t = {x, 0, 0, y, 0, 0}, r;
    mat_mul(&g_mat, &t, &r);
    g_mat = r;
}
static void c_rotate(float ang) {
    float c = cosf(ang), s = sinf(ang);
    Mat t = {c, s, -s, c, 0, 0}, r;
    mat_mul(&g_mat, &t, &r);
    g_mat = r;
}

// ---------------------------------------------------------------- pixel ops

static inline uint32_t pack_rgba(float r, float g, float b) {
    int ri = (int)(r * 255.0f + 0.5f), gi = (int)(g * 255.0f + 0.5f), bi = (int)(b * 255.0f + 0.5f);
    if (ri < 0) ri = 0; else if (ri > 255) ri = 255;
    if (gi < 0) gi = 0; else if (gi > 255) gi = 255;
    if (bi < 0) bi = 0; else if (bi > 255) bi = 255;
    return (uint32_t)ri | ((uint32_t)gi << 8) | ((uint32_t)bi << 16) | 0xFF000000u;
}

static inline void put_px(Img *im, int x, int y, float r, float g, float b, float a, float alpha, int comp) {
    if (x < 0 || y < 0 || x >= im->w || y >= im->h) return;
    float sa = a * alpha;
    if (sa <= 0.0005f) return;
    if (sa > 1.0f) sa = 1.0f;
    uint32_t d = im->px[(size_t)y * im->w + x];
    float dr = (d & 255) * (1.0f / 255.0f);
    float dg = ((d >> 8) & 255) * (1.0f / 255.0f);
    float db = ((d >> 16) & 255) * (1.0f / 255.0f);
    float or_, og, ob;
    if (comp == 1) {
        or_ = dr + r * sa; og = dg + g * sa; ob = db + b * sa;
    } else if (comp == 2) {
        or_ = dr * (1.0f - sa) + dr * r * sa;
        og = dg * (1.0f - sa) + dg * g * sa;
        ob = db * (1.0f - sa) + db * b * sa;
    } else {
        or_ = r * sa + dr * (1.0f - sa);
        og = g * sa + dg * (1.0f - sa);
        ob = b * sa + db * (1.0f - sa);
    }
    im->px[(size_t)y * im->w + x] = pack_rgba(or_, og, ob);
}

// ---------------------------------------------------------------- paint

static Paint paint_solid(float r, float g, float b, float a) {
    Paint p; memset(&p, 0, sizeof(p));
    p.kind = 0; p.r = r; p.g = g; p.b = b; p.a = a;
    return p;
}
static Paint paint_rgb8(int r, int g, int b, float a) {
    return paint_solid(r / 255.0f, g / 255.0f, b / 255.0f, a);
}
static Paint paint_hex(uint32_t hex, float a) {
    return paint_rgb8((hex >> 16) & 255, (hex >> 8) & 255, hex & 255, a);
}
static void pstop(Paint *p, float t, float r, float g, float b, float a) {
    if (p->nstops >= 6) return;
    p->stops[p->nstops].t = t; p->stops[p->nstops].r = r; p->stops[p->nstops].g = g;
    p->stops[p->nstops].b = b; p->stops[p->nstops].a = a; p->nstops++;
}
static void pstop8(Paint *p, float t, int r, int g, int b, float a) {
    pstop(p, t, r / 255.0f, g / 255.0f, b / 255.0f, a);
}
static Paint paint_linear(float x0, float y0, float x1, float y1) {
    Paint p; memset(&p, 0, sizeof(p));
    p.kind = 1; p.x0 = x0; p.y0 = y0; p.x1 = x1; p.y1 = y1;
    return p;
}
static Paint paint_radial(float cx, float cy, float r0, float r1) {
    Paint p; memset(&p, 0, sizeof(p));
    p.kind = 2; p.x0 = cx; p.y0 = cy; p.x1 = r0; p.y1 = r1;
    return p;
}
static Paint paint_pattern(Img *tile, float tile_m, float alpha) {
    Paint p; memset(&p, 0, sizeof(p));
    p.kind = 3; p.tile = tile; p.tile_m = tile_m; p.pat_alpha = alpha;
    return p;
}

static inline float sample_img_chan(const Img *im, float u, float v, int wrap, int c) {
    // bilinear sample in pixel coordinates (u in [0,w], v in [0,h))
    int w = im->w, h = im->h;
    if (wrap) {
        u = fmodf(u, (float)w); if (u < 0) u += w;
        v = fmodf(v, (float)h); if (v < 0) v += h;
    } else {
        if (u < 0) u = 0; if (v < 0) v = 0;
        if (u > w - 1) u = w - 1; if (v > h - 1) v = h - 1;
    }
    int x0 = (int)floorf(u), y0 = (int)floorf(v);
    float fx = u - x0, fy = v - y0;
    int x1 = x0 + 1, y1 = y0 + 1;
    if (wrap) { x0 = ((x0 % w) + w) % w; x1 = ((x1 % w) + w) % w; y0 = ((y0 % h) + h) % h; y1 = ((y1 % h) + h) % h; }
    else { if (x1 >= w) x1 = w - 1; if (y1 >= h) y1 = h - 1; if (x0 >= w) x0 = w - 1; if (y0 >= h) y0 = h - 1; }
    uint32_t p00 = im->px[(size_t)y0 * w + x0], p10 = im->px[(size_t)y0 * w + x1];
    uint32_t p01 = im->px[(size_t)y1 * w + x0], p11 = im->px[(size_t)y1 * w + x1];
    float v00 = ((p00 >> (c * 8)) & 255) * (1.0f / 255.0f);
    float v10 = ((p10 >> (c * 8)) & 255) * (1.0f / 255.0f);
    float v01 = ((p01 >> (c * 8)) & 255) * (1.0f / 255.0f);
    float v11 = ((p11 >> (c * 8)) & 255) * (1.0f / 255.0f);
    float a = v00 + (v10 - v00) * fx;
    float b = v01 + (v11 - v01) * fx;
    return a + (b - a) * fy;
}

// RGBA bilinear sampler (4 channels from the same 4 texel loads) and alpha-only variant.
static inline void sample_rgba4(const Img *im, float u, float v, float *r, float *g, float *b, float *a) {
    int w = im->w, h = im->h;
    if (u < 0) u = 0; else if (u > w - 1) u = w - 1;
    if (v < 0) v = 0; else if (v > h - 1) v = h - 1;
    int x0 = (int)u, y0 = (int)v;
    float fx = u - x0, fy = v - y0;
    int x1 = x0 + 1 < w ? x0 + 1 : x0;
    int y1 = y0 + 1 < h ? y0 + 1 : y0;
    const uint32_t *row0 = im->px + (size_t)y0 * w;
    const uint32_t *row1 = im->px + (size_t)y1 * w;
    uint32_t p00 = row0[x0], p10 = row0[x1], p01 = row1[x0], p11 = row1[x1];
    float w00 = (1.0f - fx) * (1.0f - fy), w10 = fx * (1.0f - fy), w01 = (1.0f - fx) * fy, w11 = fx * fy;
    const float k = 1.0f / 255.0f;
    *r = ((p00 & 255) * w00 + (p10 & 255) * w10 + (p01 & 255) * w01 + (p11 & 255) * w11) * k;
    *g = (((p00 >> 8) & 255) * w00 + ((p10 >> 8) & 255) * w10 + ((p01 >> 8) & 255) * w01 + ((p11 >> 8) & 255) * w11) * k;
    *b = (((p00 >> 16) & 255) * w00 + ((p10 >> 16) & 255) * w10 + ((p01 >> 16) & 255) * w01 + ((p11 >> 16) & 255) * w11) * k;
    *a = (((p00 >> 24) & 255) * w00 + ((p10 >> 24) & 255) * w10 + ((p01 >> 24) & 255) * w01 + ((p11 >> 24) & 255) * w11) * k;
}
static inline float sample_alpha(const Img *im, float u, float v) {
    int w = im->w, h = im->h;
    if (u < 0) u = 0; else if (u > w - 1) u = w - 1;
    if (v < 0) v = 0; else if (v > h - 1) v = h - 1;
    int x0 = (int)u, y0 = (int)v;
    float fx = u - x0, fy = v - y0;
    int x1 = x0 + 1 < w ? x0 + 1 : x0;
    int y1 = y0 + 1 < h ? y0 + 1 : y0;
    const uint32_t *row0 = im->px + (size_t)y0 * w;
    const uint32_t *row1 = im->px + (size_t)y1 * w;
    float a00 = row0[x0] >> 24, a10 = row0[x1] >> 24, a01 = row1[x0] >> 24, a11 = row1[x1] >> 24;
    float lo = a00 + (a10 - a00) * fx, hi = a01 + (a11 - a01) * fx;
    return (lo + (hi - lo) * fy) * (1.0f / 255.0f);
}

static inline void eval_stops(const Paint *p, float t, float *r, float *g, float *b, float *a) {
    if (t <= p->stops[0].t) { *r = p->stops[0].r; *g = p->stops[0].g; *b = p->stops[0].b; *a = p->stops[0].a; return; }
    int n = p->nstops;
    if (t >= p->stops[n - 1].t) { *r = p->stops[n - 1].r; *g = p->stops[n - 1].g; *b = p->stops[n - 1].b; *a = p->stops[n - 1].a; return; }
    for (int i = 0; i < n - 1; i++) {
        float t0 = p->stops[i].t, t1 = p->stops[i + 1].t;
        if (t >= t0 && t <= t1) {
            float k = t1 > t0 ? (t - t0) / (t1 - t0) : 0.0f;
            *r = p->stops[i].r + (p->stops[i + 1].r - p->stops[i].r) * k;
            *g = p->stops[i].g + (p->stops[i + 1].g - p->stops[i].g) * k;
            *b = p->stops[i].b + (p->stops[i + 1].b - p->stops[i].b) * k;
            *a = p->stops[i].a + (p->stops[i + 1].a - p->stops[i].a) * k;
            return;
        }
    }
}

static inline void paint_eval(const Paint *p, float lx, float ly, float *r, float *g, float *b, float *a) {
    if (p->kind == 0) { *r = p->r; *g = p->g; *b = p->b; *a = p->a; return; }
    if (p->kind == 1) {
        float dx = p->x1 - p->x0, dy = p->y1 - p->y0;
        float d2 = dx * dx + dy * dy;
        float t = d2 > 1e-9f ? ((lx - p->x0) * dx + (ly - p->y0) * dy) / d2 : 0.0f;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        eval_stops(p, t, r, g, b, a);
        return;
    }
    if (p->kind == 2) {
        float dx = lx - p->x0, dy = ly - p->y0;
        float d = sqrtf(dx * dx + dy * dy);
        float rr = p->y1 - p->x1;
        float t = rr > 1e-6f ? (d - p->x1) / rr : 0.0f;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        eval_stops(p, t, r, g, b, a);
        return;
    }
    // pattern
    Img *t = p->tile;
    if (!t) { *r = *g = *b = *a = 0; return; }
    float s = (float)t->w / p->tile_m;
    float u = lx * s, v = ly * s;
    *r = sample_img_chan(t, u, v, 1, 0);
    *g = sample_img_chan(t, u, v, 1, 1);
    *b = sample_img_chan(t, u, v, 1, 2);
    *a = p->pat_alpha;
}

// ---------------------------------------------------------------- shapes

static void fill_poly(const Paint *paint, const float *pts, int n, int comp, float alpha) {
    if (!g_tgt || n < 3) return;
    Img *im = g_tgt;
    Mat inv;
    if (!mat_inv(&g_mat, &inv)) return;
    float minx = 1e9f, maxx = -1e9f, miny = 1e9f, maxy = -1e9f;
    for (int i = 0; i < n; i++) {
        float x, y;
        mat_pt(&g_mat, pts[i * 2], pts[i * 2 + 1], &x, &y);
        if (x < minx) minx = x; if (x > maxx) maxx = x;
        if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
    int x0 = (int)floorf(minx), x1 = (int)ceilf(maxx), y0 = (int)floorf(miny), y1 = (int)ceilf(maxy);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > im->w) x1 = im->w; if (y1 > im->h) y1 = im->h;
    for (int y = y0; y < y1; y++) {
        for (int x = x0; x < x1; x++) {
            float lx = inv.a * (x + 0.5f) + inv.c * (y + 0.5f) + inv.e;
            float ly = inv.b * (x + 0.5f) + inv.d * (y + 0.5f) + inv.f;
            int inside = 0;
            for (int i = 0, j = n - 1; i < n; j = i++) {
                float xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1];
                if (((yi > ly) != (yj > ly)) && (lx < (xj - xi) * (ly - yi) / (yj - yi) + xi)) inside = !inside;
            }
            if (!inside) continue;
            float r, g, b, a;
            paint_eval(paint, lx, ly, &r, &g, &b, &a);
            put_px(im, x, y, r, g, b, a, alpha, comp);
        }
    }
}

static void fill_rect(const Paint *paint, float x, float y, float w, float h, int comp, float alpha) {
    float pts[8] = { x, y, x + w, y, x + w, y + h, x, y + h };
    fill_poly(paint, pts, 4, comp, alpha);
}

static void stroke_rect(const Paint *paint, float x, float y, float w, float h, float lw, int comp, float alpha) {
    fill_rect(paint, x, y, w, lw, comp, alpha);
    fill_rect(paint, x, y + h - lw, w, lw, comp, alpha);
    fill_rect(paint, x, y + lw, lw, h - 2 * lw > 0 ? h - 2 * lw : 0, comp, alpha);
    fill_rect(paint, x + w - lw, y + lw, lw, h - 2 * lw > 0 ? h - 2 * lw : 0, comp, alpha);
}

// ellipse fill / ring stroke in current local space
static void fill_ellipse(const Paint *paint, float cx, float cy, float rx, float ry, int comp, float alpha) {
    if (!g_tgt || rx <= 0 || ry <= 0) return;
    Img *im = g_tgt;
    Mat inv;
    if (!mat_inv(&g_mat, &inv)) return;
    float ex[8] = { cx - rx, cy - ry, cx + rx, cy - ry, cx + rx, cy + ry, cx - rx, cy + ry };
    // rotated not used for filled ellipses (all axis-aligned in local space); safe bbox
    float minx = 1e9f, maxx = -1e9f, miny = 1e9f, maxy = -1e9f;
    for (int i = 0; i < 4; i++) {
        float px, py; mat_pt(&g_mat, ex[i * 2], ex[i * 2 + 1], &px, &py);
        if (px < minx) minx = px; if (px > maxx) maxx = px; if (py < miny) miny = py; if (py > maxy) maxy = py;
    }
    int x0 = (int)floorf(minx), x1 = (int)ceilf(maxx), y0 = (int)floorf(miny), y1 = (int)ceilf(maxy);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > im->w) x1 = im->w; if (y1 > im->h) y1 = im->h;
    for (int y = y0; y < y1; y++) {
        for (int x = x0; x < x1; x++) {
            float lx = inv.a * (x + 0.5f) + inv.c * (y + 0.5f) + inv.e;
            float ly = inv.b * (x + 0.5f) + inv.d * (y + 0.5f) + inv.f;
            float dx = (lx - cx) / rx, dy = (ly - cy) / ry;
            if (dx * dx + dy * dy > 1.0f) continue;
            float r, g, b, a;
            paint_eval(paint, lx, ly, &r, &g, &b, &a);
            put_px(im, x, y, r, g, b, a, alpha, comp);
        }
    }
}

static void stroke_ellipse(const Paint *paint, float cx, float cy, float rx, float ry, float lw, int dashed, int comp, float alpha) {
    if (!g_tgt || rx <= 0 || ry <= 0) return;
    Img *im = g_tgt;
    Mat inv;
    if (!mat_inv(&g_mat, &inv)) return;
    float minx = 1e9f, maxx = -1e9f, miny = 1e9f, maxy = -1e9f;
    float rpad = lw;
    float corners[8] = { cx - rx - rpad, cy - ry - rpad, cx + rx + rpad, cy - ry - rpad, cx + rx + rpad, cy + ry + rpad, cx - rx - rpad, cy + ry + rpad };
    for (int i = 0; i < 4; i++) {
        float px, py; mat_pt(&g_mat, corners[i * 2], corners[i * 2 + 1], &px, &py);
        if (px < minx) minx = px; if (px > maxx) maxx = px; if (py < miny) miny = py; if (py > maxy) maxy = py;
    }
    int x0 = (int)floorf(minx), x1 = (int)ceilf(maxx), y0 = (int)floorf(miny), y1 = (int)ceilf(maxy);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > im->w) x1 = im->w; if (y1 > im->h) y1 = im->h;
    float rm = (rx + ry) * 0.5f;
    for (int y = y0; y < y1; y++) {
        for (int x = x0; x < x1; x++) {
            float lx = inv.a * (x + 0.5f) + inv.c * (y + 0.5f) + inv.e;
            float ly = inv.b * (x + 0.5f) + inv.d * (y + 0.5f) + inv.f;
            float dx = (lx - cx) / rx, dy = (ly - cy) / ry;
            float q = sqrtf(dx * dx + dy * dy);
            float d = (q - 1.0f) * (rx < ry ? rx : ry);
            if (fabsf(d) > lw * 0.5f) continue;
            if (dashed) {
                float ang = atan2f((ly - cy) / ry, (lx - cx) / rx);
                float arc = (ang / (2.0f * PI_F)) * (2.0f * PI_F * rm);
                if (arc < 0) arc += 2.0f * PI_F * rm;
                if (fmodf(arc, 17.0f) >= 8.0f) continue;
            }
            float r, g, b, a;
            paint_eval(paint, lx, ly, &r, &g, &b, &a);
            put_px(im, x, y, r, g, b, a, alpha, comp);
        }
    }
}

static void draw_image_mode(Img *tex, float dx, float dy, float dw, float dh, int tint, float tr, float tg, float tb, int comp, float alpha) {
    if (!tex || !g_tgt || dw == 0.0f || dh == 0.0f) return;
    Img *im = g_tgt;
    Mat inv;
    if (!mat_inv(&g_mat, &inv)) return;
    float minx = 1e9f, maxx = -1e9f, miny = 1e9f, maxy = -1e9f;
    float cs[8] = { dx, dy, dx + dw, dy, dx + dw, dy + dh, dx, dy + dh };
    for (int i = 0; i < 4; i++) {
        float x, y; mat_pt(&g_mat, cs[i * 2], cs[i * 2 + 1], &x, &y);
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
    int x0 = (int)floorf(minx), x1 = (int)ceilf(maxx), y0 = (int)floorf(miny), y1 = (int)ceilf(maxy);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > im->w) x1 = im->w; if (y1 > im->h) y1 = im->h;
    float iw = 1.0f / dw, ih = 1.0f / dh;
    float dux = inv.a * iw, dvx = inv.b * ih;
    for (int y = y0; y < y1; y++) {
        float lx = inv.a * (x0 + 0.5f) + inv.c * (y + 0.5f) + inv.e;
        float ly = inv.b * (x0 + 0.5f) + inv.d * (y + 0.5f) + inv.f;
        float u = (lx - dx) * iw, v = (ly - dy) * ih;
        for (int x = x0; x < x1; x++, u += dux, v += dvx) {
            if (u < 0.0f || u >= 1.0f || v < 0.0f || v >= 1.0f) continue;
            float su = u * tex->w, sv = v * tex->h;
            float sr, sg, sb, sa;
            if (tint) {
                sr = tr; sg = tg; sb = tb;
                sa = sample_alpha(tex, su, sv);
            } else {
                sample_rgba4(tex, su, sv, &sr, &sg, &sb, &sa);
            }
            if (sa <= 0.002f) continue;
            put_px(im, x, y, sr, sg, sb, sa, alpha, comp);
        }
    }
}
static void draw_image(Img *tex, float dx, float dy, float dw, float dh) {
    draw_image_mode(tex, dx, dy, dw, dh, 0, 0, 0, 0, g_comp, g_alpha);
}
static void draw_image_tint(Img *tex, float dx, float dy, float dw, float dh, float r, float g, float b, int comp, float alpha) {
    draw_image_mode(tex, dx, dy, dw, dh, 1, r, g, b, comp, alpha);
}

// ---------------------------------------------------------------- asset pack

typedef struct { char *name; const uint8_t *png; uint32_t len; Img *img; } PackImg;
typedef struct { char name[24]; float x, y; } PadPt;
typedef struct {
    char name[24];
    int unit, frames, dirs, pad_count;
    uint32_t w, h, base;
    float ax, ay;
    PadPt pads[4];
} SpriteDef;

static uint8_t *g_pack = NULL;
static size_t g_pack_len = 0;
static PackImg *g_imgs = NULL;
static uint32_t g_img_count = 0;
static SpriteDef *g_sprites = NULL;
static uint32_t g_sprite_count = 0;
static int g_world_ready = 0;

static uint16_t rd16(const uint8_t *p) { return (uint16_t)(p[0] | (p[1] << 8)); }
static uint32_t rd32(const uint8_t *p) { return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24); }
static float rdf32(const uint8_t *p) { uint32_t u = rd32(p); float f; memcpy(&f, &u, 4); return f; }

static int file_ok(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) return 0;
    fclose(f);
    return 1;
}

static int load_pack(void) {
    char path[PATH_MAX];
    const char *env = getenv("LH_NATIVE_ASSET_DIR");
    if (!env) env = getenv("LH_ASSET_DIR");
    char cand[PATH_MAX];
    const char *found = NULL;
    if (env && env[0]) {
        snprintf(cand, sizeof(cand), "%s/native_world.bin", env);
        if (file_ok(cand)) found = cand;
    }
    const char *rels[] = { "game/assets/native/native_world.bin", "../game/assets/native/native_world.bin", "assets/native/native_world.bin", "native_world.bin" };
    if (!found) {
        for (size_t i = 0; i < sizeof(rels) / sizeof(rels[0]); i++) {
            if (file_ok(rels[i])) { found = rels[i]; break; }
        }
    }
    if (!found) {
        char exe[PATH_MAX];
        ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
        if (n > 0) {
            exe[n] = 0;
            char *slash = strrchr(exe, '/');
            if (slash) {
                *slash = 0;
                const char *subs[] = { "/../game/assets/native/native_world.bin", "/assets/native/native_world.bin", "/../assets/native/native_world.bin" };
                for (size_t i = 0; i < sizeof(subs) / sizeof(subs[0]); i++) {
                    snprintf(cand, sizeof(cand), "%s%s", exe, subs[i]);
                    if (file_ok(cand)) { found = cand; break; }
                }
            }
        }
    }
    if (!found) { fprintf(stderr, "lh_world: native_world.bin not found (run _tools/bake_native_world.mjs)\n"); return 0; }
    snprintf(path, sizeof(path), "%s", found);
    FILE *f = fopen(path, "rb");
    if (!f) return 0;
    fseek(f, 0, SEEK_END);
    long sz = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (sz < 16) { fclose(f); return 0; }
    g_pack = (uint8_t *)malloc((size_t)sz);
    if (!g_pack) { fclose(f); return 0; }
    if (fread(g_pack, 1, (size_t)sz, f) != (size_t)sz) { fclose(f); free(g_pack); g_pack = NULL; return 0; }
    fclose(f);
    g_pack_len = (size_t)sz;
    if (memcmp(g_pack, "LHNW", 4) != 0) { fprintf(stderr, "lh_world: bad pack magic\n"); return 0; }
    const uint8_t *p = g_pack + 8;
    g_img_count = rd32(g_pack + 8);
    g_sprite_count = rd32(g_pack + 12);
    p = g_pack + 16;
    g_imgs = (PackImg *)calloc(g_img_count, sizeof(PackImg));
    for (uint32_t i = 0; i < g_img_count; i++) {
        uint16_t nl = rd16(p); p += 2;
        char *nm = (char *)malloc(nl + 1);
        memcpy(nm, p, nl); nm[nl] = 0; p += nl;
        uint32_t len = rd32(p); p += 4;
        g_imgs[i].name = nm;
        g_imgs[i].png = p; g_imgs[i].len = len;
        p += len;
    }
    g_sprites = (SpriteDef *)calloc(g_sprite_count, sizeof(SpriteDef));
    for (uint32_t i = 0; i < g_sprite_count; i++) {
        uint16_t raw_nl = rd16(p); p += 2;
        uint16_t nl = raw_nl; if (nl >= sizeof(g_sprites[i].name)) nl = sizeof(g_sprites[i].name) - 1;
        memcpy(g_sprites[i].name, p, nl); g_sprites[i].name[nl] = 0; p += raw_nl;
        g_sprites[i].unit = *p++;
        g_sprites[i].frames = *p++;
        g_sprites[i].dirs = *p++;
        g_sprites[i].pad_count = *p++;
        g_sprites[i].w = rd32(p); p += 4;
        g_sprites[i].h = rd32(p); p += 4;
        g_sprites[i].ax = rdf32(p); p += 4;
        g_sprites[i].ay = rdf32(p); p += 4;
        g_sprites[i].base = rd32(p); p += 4;
        for (int k = 0; k < g_sprites[i].pad_count; k++) {
            uint16_t raw_pn = rd16(p); p += 2;
            uint16_t pn = raw_pn; if (pn >= 24) pn = 23;
            memcpy(g_sprites[i].pads[k].name, p, pn); g_sprites[i].pads[k].name[pn] = 0; p += raw_pn;
            g_sprites[i].pads[k].x = rdf32(p); p += 4;
            g_sprites[i].pads[k].y = rdf32(p); p += 4;
        }
    }
    return 1;
}

static Img *decode_png(const uint8_t *data, size_t len) {
    png_image image;
    memset(&image, 0, sizeof(image));
    image.version = PNG_IMAGE_VERSION;
    if (!png_image_begin_read_from_memory(&image, data, len)) return NULL;
    image.format = PNG_FORMAT_RGBA;
    Img *im = (Img *)malloc(sizeof(Img));
    if (!im) { png_image_free(&image); return NULL; }
    im->w = (int)image.width;
    im->h = (int)image.height;
    size_t nbytes = (size_t)im->w * im->h * 4;
    im->px = (uint32_t *)malloc(nbytes);
    if (!im->px || !png_image_finish_read(&image, NULL, im->px, 0, NULL)) {
        free(im->px); free(im); png_image_free(&image); return NULL;
    }
    png_image_free(&image);
    return im;
}

static Img *img_by_name(const char *name) {
    for (uint32_t i = 0; i < g_img_count; i++) {
        if (strcmp(g_imgs[i].name, name) == 0) {
            if (!g_imgs[i].img) g_imgs[i].img = decode_png(g_imgs[i].png, g_imgs[i].len);
            return g_imgs[i].img;
        }
    }
    return NULL;
}
static Img *img_by_index(uint32_t ix) {
    if (ix >= g_img_count) return NULL;
    if (!g_imgs[ix].img) g_imgs[ix].img = decode_png(g_imgs[ix].png, g_imgs[ix].len);
    return g_imgs[ix].img;
}
static SpriteDef *sprite_by_name(const char *name) {
    for (uint32_t i = 0; i < g_sprite_count; i++) {
        if (strcmp(g_sprites[i].name, name) == 0) return &g_sprites[i];
    }
    return NULL;
}
static float sprite_pad(const SpriteDef *sd, const char *name, float *px, float *py) {
    for (int i = 0; i < sd->pad_count; i++) {
        if (strcmp(sd->pads[i].name, name) == 0) { *px = sd->pads[i].x; *py = sd->pads[i].y; return 1.0f; }
    }
    return 0.0f;
}

int lh_world_init(void) {
    if (g_world_ready) return 1;
    if (!load_pack()) return 0;
    g_world_ready = 1;
    return 1;
}

// ---------------------------------------------------------------- ops parsing

typedef struct { char k[16]; float x, z, h; int zk, bk, el, en, cls, ab, kd, op, oc; float fx, fz, wp, lx, lz, fl, atk, al, low, flash, ax, az; } Sp;
typedef struct { int t; float x0, z0, x1, z1; } GRect;
typedef struct { float x, z; int near; } PadS;
typedef struct { float x, z, y, r, a; int cr, cg, cb; } LightS;
typedef struct { int kind; float x, z, y, rot, a; } RagS;
typedef struct { int t, kind; float x, z, y, rot, size, a; } GibS;

#define MAX_SPRITES 640
#define MAX_GOUND 192
#define MAX_PADS 48
#define MAX_LIGHTS 48
#define MAX_RAGS 64
#define MAX_GIBS 192

static Sp g_spr[MAX_SPRITES]; static int g_nspr;
static GRect g_gnd[MAX_GOUND]; static int g_ngnd;
static PadS g_pads[MAX_PADS]; static int g_npad;
static LightS g_lights[MAX_LIGHTS]; static int g_nlight;
static RagS g_rags[MAX_RAGS]; static int g_nrag;
static GibS g_gibs[MAX_GIBS]; static int g_ngib;

typedef struct { const char *p; const char *e; } Scan;

static void skip_ws(Scan *s) {
    while (s->p < s->e && (*s->p == ' ' || *s->p == '\n' || *s->p == '\r' || *s->p == '\t' || *s->p == ',')) s->p++;
}
static int parse_string(Scan *s, char *out, int cap) {
    skip_ws(s);
    if (s->p >= s->e || *s->p != '"') return 0;
    s->p++;
    int n = 0;
    while (s->p < s->e && *s->p != '"') {
        if (n < cap - 1) out[n++] = *s->p;
        s->p++;
    }
    if (s->p < s->e) s->p++;
    if (out) out[n] = 0;
    return 1;
}
static int parse_number(Scan *s, double *out) {
    skip_ws(s);
    if (s->p >= s->e) return 0;
    char *end = NULL;
    double v = strtod(s->p, &end);
    if (end == s->p) return 0;
    s->p = end;
    *out = v;
    return 1;
}

typedef void (*FieldCb)(void *ctx, const char *key, int is_str, double num, const char *str);

static void parse_flat_obj(Scan *s, FieldCb cb, void *ctx) {
    skip_ws(s);
    if (s->p >= s->e || *s->p != '{') return;
    s->p++;
    while (s->p < s->e) {
        skip_ws(s);
        if (s->p < s->e && *s->p == '}') { s->p++; break; }
        char key[24];
        if (!parse_string(s, key, sizeof(key))) break;
        skip_ws(s);
        if (s->p < s->e && *s->p == ':') s->p++;
        skip_ws(s);
        if (s->p < s->e && *s->p == '"') {
            char val[32];
            parse_string(s, val, sizeof(val));
            cb(ctx, key, 1, 0.0, val);
        } else if (s->p < s->e && (*s->p == '-' || (*s->p >= '0' && *s->p <= '9'))) {
            double num = 0;
            parse_number(s, &num);
            cb(ctx, key, 0, num, "");
        } else {
            // skip unknown token
            while (s->p < s->e && *s->p != ',' && *s->p != '}') s->p++;
        }
    }
}

static void parse_array(const char *json, const char *key, FieldCb cb, void *ctx) {
    char pat[32];
    snprintf(pat, sizeof(pat), "\"%s\":[", key);
    const char *p = strstr(json, pat);
    if (!p) return;
    Scan s = { p + strlen(pat), json + strlen(json) };
    while (s.p < s.e) {
        skip_ws(&s);
        if (s.p >= s.e || *s.p == ']') break;
        if (*s.p == '{') { parse_flat_obj(&s, cb, ctx); }
        else { s.p++; }
    }
}

static double top_num(const char *json, const char *key) {
    char pat[32];
    snprintf(pat, sizeof(pat), "\"%s\":", key);
    const char *p = strstr(json, pat);
    if (!p) return 0.0;
    p += strlen(pat);
    return strtod(p, NULL);
}

static const char *top_str(const char *json, const char *key, char *out, int cap) {
    char pat[32];
    snprintf(pat, sizeof(pat), "\"%s\":", key);
    const char *p = strstr(json, pat);
    if (!p) { out[0] = 0; return out; }
    Scan s = { p + strlen(pat), p + strlen(pat) + 64 };
    parse_string(&s, out, cap);
    return out;
}

static void cb_ground(void *ctx, const char *key, int is_str, double num, const char *str) {
    (void)ctx;
    GRect *g = &g_gnd[g_ngnd > 0 ? g_ngnd - 1 : 0];
    if (is_str) {
        if (strcmp(key, "t") == 0) {
            if (g_ngnd > 0) g = &g_gnd[g_ngnd - 1];
            if (strcmp(str, "base") == 0) g->t = 0;
            else if (strcmp(str, "lot") == 0) g->t = 1;
            else if (strcmp(str, "road") == 0) g->t = 2;
            else if (strcmp(str, "dash") == 0) g->t = 3;
        }
        return;
    }
    if (g_ngnd == 0) return;
    if (strcmp(key, "t") == 0) { /* numeric fallback */ }
    else if (strcmp(key, "x0") == 0) g->x0 = (float)(num / 100.0);
    else if (strcmp(key, "z0") == 0) g->z0 = (float)(num / 100.0);
    else if (strcmp(key, "x1") == 0) g->x1 = (float)(num / 100.0);
    else if (strcmp(key, "z1") == 0) g->z1 = (float)(num / 100.0);
}
static void ground_start(void) {
    if (g_ngnd < MAX_GOUND) { memset(&g_gnd[g_ngnd], 0, sizeof(GRect)); g_ngnd++; }
}
static void cb_pad(void *ctx, const char *key, int is_str, double num, const char *str) {
    (void)ctx; (void)str;
    if (is_str || g_npad == 0) return;
    PadS *p = &g_pads[g_npad - 1];
    if (strcmp(key, "x") == 0) p->x = (float)(num / 100.0);
    else if (strcmp(key, "z") == 0) p->z = (float)(num / 100.0);
    else if (strcmp(key, "n") == 0) p->near = (int)num;
}
static void cb_light(void *ctx, const char *key, int is_str, double num, const char *str) {
    (void)ctx;
    if (g_nlight == 0) return;
    LightS *l = &g_lights[g_nlight - 1];
    if (is_str) {
        if (strcmp(key, "c") == 0) {
            unsigned v = 0; sscanf(str, "%x", &v);
            l->cr = (v >> 16) & 255; l->cg = (v >> 8) & 255; l->cb = v & 255;
        }
        return;
    }
    if (strcmp(key, "x") == 0) l->x = (float)(num / 100.0);
    else if (strcmp(key, "z") == 0) l->z = (float)(num / 100.0);
    else if (strcmp(key, "y") == 0) l->y = (float)(num / 100.0);
    else if (strcmp(key, "r") == 0) l->r = (float)(num / 100.0);
    else if (strcmp(key, "a") == 0) l->a = (float)(num / 1000.0);
}
static void cb_rag(void *ctx, const char *key, int is_str, double num, const char *str) {
    (void)ctx; (void)str;
    if (is_str || g_nrag == 0) return;
    RagS *r = &g_rags[g_nrag - 1];
    if (strcmp(key, "k") == 0) r->kind = (int)num;
    else if (strcmp(key, "x") == 0) r->x = (float)(num / 100.0);
    else if (strcmp(key, "z") == 0) r->z = (float)(num / 100.0);
    else if (strcmp(key, "y") == 0) r->y = (float)(num / 100.0);
    else if (strcmp(key, "r") == 0) r->rot = (float)(num / 100.0);
    else if (strcmp(key, "a") == 0) r->a = (float)(num / 1000.0);
}
static void cb_gib(void *ctx, const char *key, int is_str, double num, const char *str) {
    (void)ctx; (void)str;
    if (is_str || g_ngib == 0) return;
    GibS *g = &g_gibs[g_ngib - 1];
    if (strcmp(key, "t") == 0) g->t = (int)num;
    else if (strcmp(key, "k") == 0) g->kind = (int)num;
    else if (strcmp(key, "x") == 0) g->x = (float)(num / 100.0);
    else if (strcmp(key, "z") == 0) g->z = (float)(num / 100.0);
    else if (strcmp(key, "y") == 0) g->y = (float)(num / 100.0);
    else if (strcmp(key, "r") == 0) g->rot = (float)(num / 100.0);
    else if (strcmp(key, "s") == 0) g->size = (float)(num / 100.0);
    else if (strcmp(key, "a") == 0) g->a = (float)(num / 1000.0);
}
static void cb_sprite(void *ctx, const char *key, int is_str, double num, const char *str) {
    (void)ctx;
    if (g_nspr == 0) return;
    Sp *s = &g_spr[g_nspr - 1];
    if (is_str) {
        if (strcmp(key, "k") == 0) { snprintf(s->k, sizeof(s->k), "%s", str); }
        return;
    }
    if (strcmp(key, "x") == 0) s->x = (float)(num / 100.0);
    else if (strcmp(key, "z") == 0) s->z = (float)(num / 100.0);
    else if (strcmp(key, "h") == 0) s->h = (float)(num / 100.0);
    else if (strcmp(key, "zk") == 0) s->zk = (int)num;
    else if (strcmp(key, "bk") == 0) s->bk = (int)num;
    else if (strcmp(key, "el") == 0) s->el = (int)num;
    else if (strcmp(key, "en") == 0) s->en = (int)num;
    else if (strcmp(key, "cls") == 0) s->cls = (int)num;
    else if (strcmp(key, "ab") == 0) s->ab = (int)num;
    else if (strcmp(key, "kd") == 0) s->kd = (int)num;
    else if (strcmp(key, "op") == 0) s->op = (int)num;
    else if (strcmp(key, "oc") == 0) s->oc = (int)num;
    else if (strcmp(key, "fx") == 0) s->fx = (float)(num / 100.0);
    else if (strcmp(key, "fz") == 0) s->fz = (float)(num / 100.0);
    else if (strcmp(key, "wp") == 0) s->wp = (float)(num / 100.0);
    else if (strcmp(key, "lx") == 0) s->lx = (float)(num / 100.0);
    else if (strcmp(key, "lz") == 0) s->lz = (float)(num / 100.0);
    else if (strcmp(key, "fl") == 0) s->fl = (float)(num / 1000.0);
    else if (strcmp(key, "atk") == 0) s->atk = (float)(num / 1000.0);
    else if (strcmp(key, "al") == 0) s->al = (float)(num / 1000.0);
    else if (strcmp(key, "low") == 0) s->low = (float)(num / 1000.0);
    else if (strcmp(key, "flash") == 0) s->flash = (float)(num / 1000.0);
    else if (strcmp(key, "ax") == 0) s->ax = (float)(num / 100.0);
    else if (strcmp(key, "az") == 0) s->az = (float)(num / 100.0);
}

// ---------------------------------------------------------------- world constants/state

#define YAW_SIN 0.4695f
#define YAW_COS 0.8829f
#define PITCH_SIN 0.8192f
#define PITCH_COS 0.5736f
#define BAKE_PPM 24.0f
#define DIR_STEP (PI_F / 4.0f)

static float ANG_X = 0.410837f;

static Img g_fb;
static Img *g_ground[3] = { NULL, NULL, NULL };
static Img *g_shadow = NULL;
static float g_ops_zoom, g_ops_cx, g_ops_cz, g_ops_dark, g_ops_tick, g_ops_fog;
static int g_ops_map;
static float g_proj_hx = 28.0f, g_proj_hz = 24.0f;
static int g_have_hearth = 0;

static inline void proj(float x, float z, float y, float zoom, float W, float H, float *sx, float *sy) {
    float dx = x - g_ops_cx, dz = z - g_ops_cz;
    float rx = dx * YAW_COS - dz * YAW_SIN;
    float rz = dx * YAW_SIN + dz * YAW_COS;
    *sx = rx * zoom + W * 0.5f;
    *sy = (rz * PITCH_SIN - y * PITCH_COS) * zoom + H * 0.5f;
}

// ---------------------------------------------------------------- ground build

static const char *ground_tex_names[3] = { "tex/grassA", "tex/railGround", "tex/quarGround" };
static const char *lot_tex_names[3] = { "tex/dirtLot", "tex/railLot", "tex/quarLot" };
static const char *road_tex_names[3] = { "tex/asphalt", "tex/railRoad", "tex/quarRoad" };

static Img *make_ground(int map_id) {
    const int P = 16, MX = 16, MY = 16, GW = 88, GH = 72;
    Img *im = (Img *)malloc(sizeof(Img));
    im->w = GW * P; im->h = GH * P;
    im->px = (uint32_t *)calloc((size_t)im->w * im->h, 4);
    for (int i = 0; i < im->w * im->h; i++) im->px[i] = pack_rgba(0.02f, 0.027f, 0.04f);
    Img *saved_tgt = g_tgt;
    Mat saved_m = g_mat; float saved_a = g_alpha; int saved_c = g_comp; int saved_sp = g_sp;
    g_tgt = im; c_set_transform((float)P, 0, 0, (float)P, (float)(MX * P), (float)(MY * P));
    g_alpha = 1.0f; g_comp = 0; g_sp = 0;
    int mi = ((map_id % 3) + 3) % 3;
    Img *gtex = img_by_name(ground_tex_names[mi]);
    Img *ltex = img_by_name(lot_tex_names[mi]);
    Img *rtex = img_by_name(road_tex_names[mi]);
    Paint pg = paint_pattern(gtex, 3.4f, 1.0f);
    fill_rect(&pg, -MX, -MY, GW, GH, 0, 1.0f);
    for (int i = 0; i < g_ngnd; i++) {
        if (g_gnd[i].t != 0) continue;
        fill_rect(&pg, g_gnd[i].x0, g_gnd[i].z0, g_gnd[i].x1 - g_gnd[i].x0, g_gnd[i].z1 - g_gnd[i].z0, 0, 1.0f);
    }
    Paint pl = paint_pattern(ltex, 3.0f, 0.94f);
    for (int i = 0; i < g_ngnd; i++) {
        if (g_gnd[i].t != 1) continue;
        fill_rect(&pl, g_gnd[i].x0, g_gnd[i].z0, g_gnd[i].x1 - g_gnd[i].x0, g_gnd[i].z1 - g_gnd[i].z0, 0, 1.0f);
    }
    int rail_map = mi == 1;
    Paint pr = paint_pattern(rtex, 3.2f, 1.0f);
    Paint border = paint_rgb8(6, 8, 12, 0.55f);
    for (int i = 0; i < g_ngnd; i++) {
        if (g_gnd[i].t != 2) continue;
        GRect *q = &g_gnd[i];
        float rx0 = q->x0, rz0 = q->z0, rx1 = q->x1, rz1 = q->z1;
        float rw = rx1 - rx0, rd = rz1 - rz0;
        fill_rect(&pr, rx0, rz0, rw, rd, 0, 1.0f);
        stroke_rect(&border, rx0, rz0, rw, rd, 0.14f, 0, 1.0f);
        if (rail_map && (rw < rd ? rw : rd) >= 2.4f) {
            if (rw >= rd) {
                float zc = (rz0 + rz1) * 0.5f, half = rd * 0.5f - 0.72f; if (half < 0.5f) half = 0.5f;
                for (float sx = rx0 + 0.35f; sx < rx1 - 0.2f; sx += 0.74f) {
                    Paint c1 = paint_hex(0x3d3025, 1.0f); fill_rect(&c1, sx, zc - half, 0.24f, half * 2.0f, 0, 1.0f);
                    Paint c2 = paint_rgb8(170, 138, 100, 0.28f); fill_rect(&c2, sx, zc - half, 0.07f, half * 2.0f, 0, 1.0f);
                    Paint c3 = paint_rgb8(8, 7, 6, 0.55f); fill_rect(&c3, sx + 0.24f, zc - half, 0.07f, half * 2.0f, 0, 1.0f);
                }
                for (int k = 0; k < 2; k++) {
                    float off = k == 0 ? -0.56f : 0.56f;
                    Paint a1 = paint_hex(0x1f2429, 1.0f); fill_rect(&a1, rx0, zc + off - 0.08f, rw, 0.16f, 0, 1.0f);
                    Paint a2 = paint_hex(0x8c97a3, 1.0f); fill_rect(&a2, rx0, zc + off - 0.05f, rw, 0.08f, 0, 1.0f);
                    Paint a3 = paint_rgb8(240, 244, 250, 0.6f); fill_rect(&a3, rx0, zc + off - 0.035f, rw, 0.022f, 0, 1.0f);
                }
            } else {
                float xc = (rx0 + rx1) * 0.5f, half = rw * 0.5f - 0.72f; if (half < 0.5f) half = 0.5f;
                for (float sz = rz0 + 0.35f; sz < rz1 - 0.2f; sz += 0.74f) {
                    Paint c1 = paint_hex(0x3d3025, 1.0f); fill_rect(&c1, xc - half, sz, half * 2.0f, 0.24f, 0, 1.0f);
                    Paint c2 = paint_rgb8(170, 138, 100, 0.28f); fill_rect(&c2, xc - half, sz, half * 2.0f, 0.07f, 0, 1.0f);
                    Paint c3 = paint_rgb8(8, 7, 6, 0.55f); fill_rect(&c3, xc - half, sz + 0.24f, half * 2.0f, 0.07f, 0, 1.0f);
                }
                for (int k = 0; k < 2; k++) {
                    float off = k == 0 ? -0.56f : 0.56f;
                    Paint a1 = paint_hex(0x1f2429, 1.0f); fill_rect(&a1, xc + off - 0.08f, rz0, 0.16f, rd, 0, 1.0f);
                    Paint a2 = paint_hex(0x8c97a3, 1.0f); fill_rect(&a2, xc + off - 0.05f, rz0, 0.08f, rd, 0, 1.0f);
                    Paint a3 = paint_rgb8(240, 244, 250, 0.6f); fill_rect(&a3, xc + off - 0.035f, rz0, 0.022f, rd, 0, 1.0f);
                }
            }
        }
    }
    Paint dash = paint_rgb8(232, 226, 200, rail_map ? 0.28f : 0.55f);
    for (int i = 0; i < g_ngnd; i++) {
        if (g_gnd[i].t != 3) continue;
        float dw = g_gnd[i].x1 - g_gnd[i].x0, dd = g_gnd[i].z1 - g_gnd[i].z0;
        if (rail_map && (dw > dd ? dw : dd) > 1.5f) continue;
        fill_rect(&dash, g_gnd[i].x0, g_gnd[i].z0, dw, dd, 0, 1.0f);
    }
    Paint outer = paint_rgb8(5, 8, 12, 0.55f);
    stroke_rect(&outer, 0.0f, 0.0f, 56.0f, 40.0f, 0.6f, 0, 1.0f);
    g_tgt = saved_tgt; g_mat = saved_m; g_alpha = saved_a; g_comp = saved_c; g_sp = saved_sp;
    return im;
}

// ---------------------------------------------------------------- sprite helpers

static float shadow_radius(const Sp *s) {
    const char *k = s->k;
    if (strcmp(k, "z") == 0) return s->zk == 4 ? 1.15f : (s->zk == 3 ? 0.68f : 0.46f);
    if (strcmp(k, "hearth") == 0) return 1.75f;
    if (strcmp(k, "crate") == 0) return 0.56f;
    if (strcmp(k, "pgun") == 0 || strcmp(k, "pmelee") == 0 || strcmp(k, "pdown") == 0) return 0.46f;
    if (strcmp(k, "barricade") == 0) return 0.95f;
    if (strcmp(k, "autogun") == 0) return 0.58f;
    if (strcmp(k, "flamevent") == 0) return 0.66f;
    if (strcmp(k, "shockcoil") == 0) return 0.58f;
    if (strcmp(k, "generator") == 0) return 0.72f;
    if (strcmp(k, "medbay") == 0) return 1.18f;
    if (strncmp(k, "house", 5) == 0) return 2.95f;
    if (strncmp(k, "tree", 4) == 0) return 1.05f;
    if (strncmp(k, "car", 3) == 0) return 2.05f;
    if (strncmp(k, "cont", 4) == 0) return 2.85f;
    if (strncmp(k, "tent", 4) == 0) return 2.15f;
    if (strcmp(k, "pole0") == 0) return 0.24f;
    if (strcmp(k, "wall0") == 0) return 3.1f;
    return 0.9f;
}

static int dir_of(float fx, float fz) {
    if (fx == 0.0f && fz == 0.0f) return 0;
    float a = atan2f(fz, fx) / DIR_STEP;
    int d = (int)lroundf(a);
    d %= 8;
    if (d < 0) d += 8;
    return d;
}

static Img *unit_img(const SpriteDef *sd, int frame, int dir) {
    if (sd->frames <= 0 || sd->dirs <= 0) return NULL;
    int f = frame % sd->frames; if (f < 0) f += sd->frames;
    int d = dir % sd->dirs; if (d < 0) d += sd->dirs;
    return img_by_index(sd->base + (uint32_t)(f * sd->dirs + d));
}

static void draw_unit(const SpriteDef *u, float sx, float sy, float s, int dir, int frame, float alpha,
                      float white_flash, float red_mul, float scale, float halo, float lift, float tilt) {
    if (!u) return;
    float x = -u->ax * s, y = -u->ay * s, w = u->w * s, h = u->h * s;
    Img *im = unit_img(u, frame, dir);
    if (!im) return;
    // halo first (red silhouette, lighter, larger scale)
    if (halo > 0.0f) {
        c_save(); c_translate(sx, sy); if (tilt != 0.0f) c_rotate(tilt);
        float sc = scale * 1.1f; c_scale(sc, sc);
        draw_image_tint(im, x, y, w, h, 1.0f, 0.325f, 0.278f, 1, fminf(1.0f, 0.42f * halo));
        c_restore();
    }
    c_save(); c_translate(sx, sy); if (tilt != 0.0f) c_rotate(tilt); c_scale(scale, scale);
    g_alpha = fminf(1.0f, fmaxf(0.0f, alpha)); g_comp = 0;
    draw_image(im, x, y, w, h);
    c_restore();
    if (lift > 0.01f) {
        c_save(); c_translate(sx, sy); if (tilt != 0.0f) c_rotate(tilt); c_scale(scale, scale);
        g_alpha = fminf(1.0f, fmaxf(0.0f, alpha * lift)); g_comp = 1;
        draw_image(im, x, y, w, h);
        c_restore();
    }
    if (red_mul > 0.0f) {
        c_save(); c_translate(sx, sy); if (tilt != 0.0f) c_rotate(tilt); c_scale(scale, scale);
        draw_image_tint(im, x, y, w, h, 1.0f, 0.325f, 0.278f, 1, red_mul);
        c_restore();
    }
    if (white_flash > 0.01f) {
        c_save(); c_translate(sx, sy); if (tilt != 0.0f) c_rotate(tilt); c_scale(scale, scale);
        draw_image_tint(im, x, y, w, h, 1, 1, 1, 1, fminf(1.0f, white_flash));
        c_restore();
    }
}

static void draw_ragdoll(const RagS *r, float s, float zoom, float W, float H, float dark) {
    int zk = r->kind;
    char nm[16];
    const SpriteDef *u = NULL;
    if (zk == 4) u = sprite_by_name("boss0");
    else { snprintf(nm, sizeof(nm), "z%d", ((zk % 4) + 4) % 4); u = sprite_by_name(nm); }
    if (!u) return;
    int fi = u->frames > 1 ? 1 : 0;
    Img *im = unit_img(u, fi, 2);
    if (!im) return;
    float hero = zk == 4 ? 1.05f : (zk == 3 ? 1.16f : 1.2f);
    float sx, sy;
    proj(r->x, r->z, r->y, zoom, W, H, &sx, &sy);
    float ox = -u->ax * s, oy = -u->ay * s, w = u->w * s, h = u->h * s;
    float cyOff = 0.62f * zoom * PITCH_COS;
    float a = r->a * 2.4f; if (a < 0) a = 0; if (a > 1) a = 1;
    c_save();
    c_translate(sx, sy - cyOff * hero);
    c_rotate(r->rot);
    c_scale(hero, hero);
    g_alpha = a; g_comp = 0; draw_image(im, ox, oy + cyOff, w, h);
    if (dark > 0.05f) { g_alpha = a * 0.42f * dark; g_comp = 1; draw_image(im, ox, oy + cyOff, w, h); }
    c_restore();
}

static void draw_gib(const GibS *g, float zoom, float W, float H, float dark) {
    int t = g->t, zk = g->kind;
    float skin[5][3] = { {0x93/255.f,0xad/255.f,0x6f/255.f}, {0xc6/255.f,0x6a/255.f,0x5b/255.f}, {0x7f/255.f,0xbd/255.f,0x6a/255.f}, {0x8a/255.f,0x6b/255.f,0xa1/255.f}, {0x8a/255.f,0x6b/255.f,0xa1/255.f} };
    float cols[4][3][3] = {
        { {0x7e/255.f,0x1f/255.f,0x24/255.f}, {0xa8/255.f,0x2a/255.f,0x30/255.f}, {0xc8/255.f,0x46/255.f,0x4c/255.f} },
        { {0x5f/255.f,0x7a/255.f,0x48/255.f}, {skin[4][0],skin[4][1],skin[4][2]}, {0xcf/255.f,0xd9/255.f,0xb8/255.f} },
        { {0xb9/255.f,0xb1/255.f,0x9c/255.f}, {0xe9/255.f,0xdf/255.f,0xc8/255.f}, {0xff/255.f,0xfa/255.f,0xf0/255.f} },
        { {0x43/255.f,0x12/255.f,0x16/255.f}, {0x61/255.f,0x19/255.f,0x1e/255.f}, {0x7e/255.f,0x26/255.f,0x2c/255.f} },
    };
    if (t < 0 || t > 3) t = 0;
    if (zk >= 0 && zk < 5 && t == 1) { memcpy(cols[1][1], skin[zk], sizeof(skin[zk])); }
    float rad = (g->size / 100.0f) * zoom * 1.15f; if (rad < 1.7f) rad = 1.7f;
    float a = g->a * 2.6f; if (a < 0) a = 0; if (a > 1) a = 1;
    float gx, gy, sx, sy;
    proj(g->x, g->z, 0.0f, zoom, W, H, &gx, &gy);
    proj(g->x, g->z, g->y, zoom, W, H, &sx, &sy);
    c_save();
    Paint sh = paint_solid(0, 0, 0, 0.26f);
    fill_ellipse(&sh, gx, gy, rad * 0.95f, rad * 0.45f, 0, a);
    c_translate(sx, sy);
    c_rotate(g->rot);
    Paint c0 = paint_solid(cols[t][0][0], cols[t][0][1], cols[t][0][2], 1.0f);
    Paint c1 = paint_solid(cols[t][1][0], cols[t][1][1], cols[t][1][2], 1.0f);
    fill_ellipse(&c0, 0, 0, rad * 1.15f, rad * 0.78f, 0, a);
    float lw = rad * 0.18f; if (lw < 0.8f) lw = 0.8f;
    Paint st = paint_rgb8(18, 8, 10, 0.82f);
    stroke_ellipse(&st, 0, 0, rad * 1.15f, rad * 0.78f, lw, 0, 0, a);
    // rotated inner highlight ellipse (-0.3 rad, offset -rad*.3,-rad*.28)
    c_save(); c_translate(-rad * 0.3f, -rad * 0.28f); c_rotate(-0.3f);
    fill_ellipse(&c1, 0, 0, rad * 0.48f, rad * 0.3f, 0, a);
    c_restore();
    if (t == 2) {
        Paint c2 = paint_solid(cols[2][0][0], cols[2][0][1], cols[2][0][2], 1.0f);
        fill_rect(&c2, -rad * 0.9f, -rad * 0.16f, rad * 1.8f, rad * 0.32f, 0, a);
    }
    if (dark > 0.05f) fill_ellipse(&c0, 0, 0, rad * 1.15f, rad * 0.78f, 1, a * 0.3f * dark);
    c_restore();
}

static void draw_hearth(const Sp *sp, float sx, float sy, float s, float zoom, float tick) {
    const SpriteDef *sd = sprite_by_name("hearth");
    if (!sd) return;
    Img *im = img_by_index(sd->base);
    if (!im) return;
    float x = sx - sd->ax * s, y = sy - sd->ay * s;
    draw_image(im, x, y, sd->w * s, sd->h * s);
    float low = sp->low, fl = sp->flash;
    float fx0 = sx, fy0 = sy - 1.2f * zoom * 0.62f;
    float padx, pady;
    if (sprite_pad(sd, "flame", &padx, &pady) > 0.5f) { fx0 = x + padx * s; fy0 = y + pady * s; }
    float t = tick;
    int cr = low > 0.55f;
    float flameH = (1.35f - low * 0.5f) * zoom;
    float fw = 1.35f * zoom;
    c_save();
    // glow halo
    {
        Paint g = paint_radial(fx0, fy0 - flameH * 0.35f, 2.0f, 2.0f * zoom);
        if (cr) { pstop8(&g, 0.0f, 255, 110, 70, 0.42f); pstop8(&g, 0.45f, 255, 90, 50, 0.15f); pstop8(&g, 1.0f, 255, 120, 40, 0.0f); }
        else { pstop8(&g, 0.0f, 255, 186, 104, 0.42f); pstop8(&g, 0.45f, 255, 150, 60, 0.15f); pstop8(&g, 1.0f, 255, 120, 40, 0.0f); }
        fill_rect(&g, fx0 - 2.2f * zoom, fy0 - flameH * 0.35f - 2.2f * zoom, 4.4f * zoom, 4.4f * zoom, 1, 1.0f);
    }
    // flame tongues (5 quadratics, approximated by 3-point sampled curves)
    const int NT = 5;
    for (int i = 0; i < NT; i++) {
        float k = (i - (NT - 1) * 0.5f) / ((NT - 1) * 0.5f);
        float sway = sinf(t * 0.33f + i * 1.7f) * fw * 0.2f;
        float hgt = flameH * (1.0f - fabsf(k) * 0.46f) * (0.78f + 0.22f * sinf(t * 0.47f + i * 2.3f));
        float bx = fx0 + k * fw * 0.62f;
        float bw = fw * 0.27f;
        float tipx = fx0 + k * fw * 0.26f + sway;
        float tipy = fy0 - hgt;
        Paint fg = paint_linear(0.0f, fy0, 0.0f, tipy);
        if (cr) { pstop8(&fg, 0.0f, 255, 170, 110, 0.92f); pstop8(&fg, 0.5f, 255, 84, 44, 0.82f); pstop8(&fg, 1.0f, 190, 26, 16, 0.0f); }
        else { pstop8(&fg, 0.0f, 255, 196, 96, 0.95f); pstop8(&fg, 0.35f, 255, 142, 52, 0.92f); pstop8(&fg, 0.78f, 255, 84, 28, 0.72f); pstop8(&fg, 1.0f, 190, 34, 14, 0.0f); }
        float pts[96];
        int np = 0;
        #define QSAMP(x0,y0,cx,cy,x1,y1) \
            for (int q = 0; q < 8; q++) { float u = q / 8.0f; float a = (1-u)*(1-u), b = 2*(1-u)*u, c = u*u; \
                pts[np*2] = a*(x0)+b*(cx)+c*(x1); pts[np*2+1] = a*(y0)+b*(cy)+c*(y1); np++; }
        pts[np*2] = bx - bw; pts[np*2+1] = fy0; np++;
        QSAMP(bx - bw, fy0, bx - bw * 0.85f, fy0 - hgt * 0.5f, tipx, tipy)
        QSAMP(tipx, tipy, bx + bw * 0.85f, fy0 - hgt * 0.45f, bx + bw, fy0)
        QSAMP(bx + bw, fy0, bx, fy0 + bw * 0.4f, bx - bw, fy0)
        #undef QSAMP
        fill_poly(&fg, pts, np, 1, 1.0f);
    }
    // hot inner core
    {
        float ch = flameH * (0.42f + 0.06f * sinf(t * 0.6f));
        Paint cg = paint_linear(0.0f, fy0, 0.0f, fy0 - ch);
        if (cr) { pstop8(&cg, 0.0f, 255, 214, 170, 0.85f); pstop8(&cg, 0.55f, 255, 120, 70, 0.6f); pstop8(&cg, 1.0f, 255, 140, 50, 0.0f); }
        else { pstop8(&cg, 0.0f, 255, 244, 200, 0.9f); pstop8(&cg, 0.55f, 255, 196, 96, 0.65f); pstop8(&cg, 1.0f, 255, 140, 50, 0.0f); }
        fill_ellipse(&cg, fx0 + sinf(t * 0.5f) * fw * 0.06f, fy0 - ch * 0.4f, fw * 0.24f, ch * 0.55f, 1, 1.0f);
    }
    // sparks
    for (int i = 0; i < 8; i++) {
        float t2 = fmodf(t * 0.9f + i * 53.0f, 90.0f) / 90.0f;
        float px = fx0 + sinf(i * 2.3f + t * 0.11f) * fw * (0.25f + t2 * 0.7f);
        float py = fy0 - flameH * (0.25f + t2 * 1.1f);
        Paint sc = (i % 2) ? paint_hex(0xffd27a, 1.0f) : paint_hex(0xff9a45, 1.0f);
        fill_rect(&sc, px - 1.1f, py - 1.1f, 2.2f, 2.2f, 1, (1.0f - t2) * 0.8f);
    }
    c_restore();
    if (fl > 0.02f) {
        c_save();
        draw_image_tint(im, x, y, sd->w * s, sd->h * s, 1.0f, 0.325f, 0.278f, 1, fminf(0.7f, fl));
        c_restore();
    }
}

static void draw_autogun(const Sp *sp, float sx, float sy, float s) {
    const SpriteDef *base = sprite_by_name("autogun_base");
    const SpriteDef *barrel = sprite_by_name("autogun_barrel");
    if (!base || !barrel) return;
    Img *bim = img_by_index(base->base), *rim = img_by_index(barrel->base);
    if (!bim || !rim) return;
    float bx = sx - base->ax * s, by = sy - base->ay * s;
    draw_image(bim, bx, by, base->w * s, base->h * s);
    float pvx, pvy;
    if (sprite_pad(base, "pivot", &pvx, &pvy) > 0.5f) {
        float px = bx + pvx * s, py = by + pvy * s;
        float gx = sp->ax * YAW_COS - sp->az * YAW_SIN;
        float gy = (sp->ax * YAW_SIN + sp->az * YAW_COS) * PITCH_SIN;
        float delta = atan2f(gy, gx) - ANG_X;
        c_save(); c_translate(px, py); c_rotate(delta);
        draw_image(rim, -barrel->ax * s, -barrel->ay * s, barrel->w * s, barrel->h * s);
        c_restore();
    }
    if (sp->oc == 1) {
        c_save();
        float cx = sx, cy = sy - 1.2f * PITCH_COS * s * BAKE_PPM;
        float R = 2.2f * s * BAKE_PPM;
        Paint g = paint_radial(cx, cy, 1.0f, R);
        pstop8(&g, 0.0f, 190, 150, 255, 0.42f); pstop8(&g, 1.0f, 160, 120, 255, 0.0f);
        fill_rect(&g, cx - R, cy - R, R * 2.0f, R * 2.0f, 1, 1.0f);
        c_restore();
    }
    float fl = sp->fl; if (fl > 1.0f) fl = 1.0f;
    if (fl > 0.01f) draw_image_tint(bim, bx, by, base->w * s, base->h * s, 1, 1, 1, 1, fl);
}

static void draw_crate(const Sp *sp, float sx, float sy, float s, float zoom, float tick) {
    int opened = sp->op == 1;
    const SpriteDef *sd = sprite_by_name(opened ? "crate_open" : "crate");
    if (!sd) return;
    Img *im = img_by_index(sd->base);
    if (!im) return;
    float gain = 1.24f;
    draw_image(im, sx - sd->ax * s * gain, sy - sd->ay * s * gain, sd->w * s * gain, sd->h * s * gain);
    if (!opened) {
        float bob = sinf(tick * 0.08f + ((int)sp->x) * 0.01f) * 2.2f;
        float cr = 1.0f, cg = 0.85f, cb = 0.5f;
        if (sp->kd == 1) { cr = 0.71f; cg = 0.61f; cb = 1.0f; }
        else if (sp->kd == 2) { cr = 0.56f; cg = 0.91f; cb = 0.64f; }
        float bx = sx, by = sy - 1.15f * zoom * 0.9f + bob;
        c_save();
        Paint col = paint_solid(cr, cg, cb, 1.0f);
        stroke_ellipse(&col, sx, sy, 0.5f * zoom, 0.5f * zoom * PITCH_SIN, 2.0f, 0, 1, 0.26f);
        c_translate(bx, by); c_rotate(PI_F * 0.25f);
        Paint col2 = paint_solid(cr, cg, cb, 1.0f);
        fill_rect(&col2, -3.2f, -3.2f, 6.4f, 6.4f, 1, 1.0f);
        fill_rect(&col2, -5.8f, -5.8f, 11.6f, 11.6f, 1, 0.4f);
        c_restore();
    }
}

static void draw_static(const SpriteDef *sd, float sx, float sy, float s, float flash) {
    if (!sd) return;
    Img *im = img_by_index(sd->base);
    if (!im) return;
    float x = sx - sd->ax * s, y = sy - sd->ay * s, w = sd->w * s, h = sd->h * s;
    draw_image(im, x, y, w, h);
    if (flash > 0.01f) draw_image_tint(im, x, y, w, h, 1, 1, 1, 1, fminf(1.0f, flash));
}

static void draw_zombie(const Sp *sp, float sx, float sy, float s, float dark) {
    char nm[16];
    const SpriteDef *u = NULL;
    if (sp->zk == 4) { snprintf(nm, sizeof(nm), "boss%d", ((sp->bk % 3) + 3) % 3); u = sprite_by_name(nm); }
    else { snprintf(nm, sizeof(nm), "z%d", ((sp->zk % 4) + 4) % 4); u = sprite_by_name(nm); }
    if (!u) return;
    int dir = dir_of(sp->fx, sp->fz);
    float atk = sp->atk;
    float wp = sp->wp;
    int walkF = wp > 0.05f ? ((int)floorf(wp / (PI_F * 0.5f) + 0.5f)) % 4 : 0;
    int frame = atk > 0.3f ? 1 : walkF;
    int el = sp->el == 1, en = sp->en == 1;
    float fl = fminf(1.0f, sp->fl);
    float hero = sp->zk == 4 ? 1.06f : (sp->zk == 3 ? 1.16f : 1.28f);
    float scale = hero * (el ? 1.08f : 1.0f) * (1.0f + atk * 0.04f);
    float lift = 0.50f * dark;
    float tilt = -(sp->lx * YAW_COS - sp->lz * YAW_SIN) * 0.95f;
    draw_unit(u, sx, sy, s, dir, frame, 1.0f, fl, en ? 0.34f : 0.0f, scale, el ? 1.0f : 0.0f, lift, tilt);
}

static void draw_player(const Sp *sp, float sx, float sy, float s, float dark) {
    int cls = ((sp->cls % 4) + 4) % 4;
    char nm[32];
    int down = strcmp(sp->k, "pdown") == 0;
    int melee = strcmp(sp->k, "pmelee") == 0;
    snprintf(nm, sizeof(nm), "%s_%d", down ? "player_down" : (melee ? "player_melee" : "player_gun"), cls);
    const SpriteDef *u = sprite_by_name(nm);
    if (!u) return;
    float alpha = sp->al;
    float fl = fminf(1.0f, sp->fl);
    int dir = down ? 0 : dir_of(sp->fx, sp->fz);
    float wp = sp->wp;
    int pframe = down ? 0 : (wp > 0.05f ? ((int)floorf(wp / (PI_F * 0.5f) + 0.5f)) % 4 : 0);
    if (sp->ab == 1) {
        c_save();
        c_translate(sx, sy);
        c_scale(1.0f, PITCH_SIN);
        float z = s * BAKE_PPM;
        Paint g = paint_radial(0.0f, 0.0f, 2.0f, 1.6f * z * 1.2f);
        pstop8(&g, 0.0f, 255, 214, 150, 0.5f); pstop8(&g, 1.0f, 255, 180, 84, 0.0f);
        fill_ellipse(&g, 0.0f, 0.0f, 2.2f * z, 2.2f * z, 1, 1.0f);
        c_restore();
    }
    float ptilt = down ? 0.0f : -(sp->lx * YAW_COS - sp->lz * YAW_SIN) * 0.9f;
    draw_unit(u, sx, sy, s, dir, pframe, alpha, fl, 0.0f, down ? 1.1f : 1.34f, 0.0f, 0.36f * dark, ptilt);
}

// ---------------------------------------------------------------- world draw

typedef struct { int type; int ix; float d; } OrderItem;

static int cmp_order(const void *a, const void *b) {
    const OrderItem *x = (const OrderItem *)a, *y = (const OrderItem *)b;
    return x->d < y->d ? -1 : (x->d > y->d ? 1 : 0);
}

static void full_screen_paint(const Paint *p, int comp, float alpha) {
    fill_rect(p, 0.0f, 0.0f, (float)g_fb.w, (float)g_fb.h, comp, alpha);
}


// ---------------------------------------------------------------- fast full-frame passes

static double g_tg1 = 0, g_tg2 = 0;
static uint32_t *g_ghalf = NULL;
static int g_ghalf_w = 0, g_ghalf_h = 0;

static void fast_ground(Img *tex, Img *fb, float ga, float gb, float gc, float gd, float ge, float gf) {
    Mat m = { ga, gb, gc, gd, ge, gf }, inv;
    if (!mat_inv(&m, &inv)) return;
    float Sx = (float)tex->w / 88.0f, Sy = (float)tex->h / 72.0f;
    float Ux = inv.a * Sx, Uy = inv.c * Sx, U0 = (inv.e + 16.0f) * Sx;
    float Vx = inv.b * Sy, Vy = inv.d * Sy, V0 = (inv.f + 16.0f) * Sy;
    float tw = (float)tex->w, th = (float)tex->h;
    int hw = (fb->w + 1) / 2, hh = (fb->h + 1) / 2;
    if (!g_ghalf || hw != g_ghalf_w || hh != g_ghalf_h) {
        free(g_ghalf); g_ghalf = (uint32_t *)malloc((size_t)hw * hh * 4);
        g_ghalf_w = hw; g_ghalf_h = hh;
    }
    double _q0 = g_prof > 0 ? pnow() : 0;
    for (int hy = 0; hy < hh; hy++) {
        float sy = (float)(hy * 2 + 1);
        float u = U0 + Uy * sy + Ux * 1.0f;
        float v = V0 + Vy * sy + Vx * 1.0f;
        uint32_t *hrow = g_ghalf + (size_t)hy * hw;
        for (int hx = 0; hx < hw; hx++, u += Ux * 2.0f, v += Vx * 2.0f) {
            if (u < 0.0f || u >= tw || v < 0.0f || v >= th) { hrow[hx] = 0; continue; }
            float r, g, b, a;
            sample_rgba4(tex, u, v, &r, &g, &b, &a);
            hrow[hx] = pack_rgba(r, g, b);
        }
    }
    double _q1 = g_prof > 0 ? pnow() : 0; if (g_prof > 0) g_tg1 += _q1 - _q0;
    // 2x2 nearest upsample into the framebuffer (writes 4 pixels per sampled texel)
    for (int hy = 0; hy < hh; hy++) {
        const uint32_t *hrow = g_ghalf + (size_t)hy * hw;
        uint32_t *o0 = fb->px + (size_t)(hy * 2) * fb->w;
        uint32_t *o1 = (hy * 2 + 1 < fb->h) ? o0 + fb->w : o0;
        for (int hx = 0; hx < hw; hx++) {
            uint32_t px = hrow[hx];
            if ((px & 0xFF000000u) == 0u) continue;
            int x = hx * 2;
            if (x < fb->w) { o0[x] = px; o1[x] = px; }
            if (x + 1 < fb->w) { o0[x + 1] = px; o1[x + 1] = px; }
        }
    }
    if (g_prof > 0) g_tg2 += pnow() - _q1;
}

static void fast_grade(Img *fb, float dark) {
    float mr = 1.0f - 0.68f * dark, mg = 1.0f - 0.60f * dark, mb = 1.0f - 0.42f * dark;
    float top[3] = { 70.0f * 0.12f * dark, 110.0f * 0.12f * dark, 180.0f * 0.12f * dark };
    float bot[3] = { 24.0f * 0.05f * dark, 44.0f * 0.05f * dark, 96.0f * 0.05f * dark };
    float invh = 1.0f / (float)(fb->h > 1 ? fb->h - 1 : 1);
    for (int y = 0; y < fb->h; y++) {
        float t = y * invh;
        float ar = top[0] + (bot[0] - top[0]) * t, ag = top[1] + (bot[1] - top[1]) * t, ab = top[2] + (bot[2] - top[2]) * t;
        uint32_t *row = fb->px + (size_t)y * fb->w;
        for (int x = 0; x < fb->w; x++) {
            uint32_t d = row[x];
            float r = (d & 255) * mr + ar, g = ((d >> 8) & 255) * mg + ag, b = ((d >> 16) & 255) * mb + ab;
            if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
            row[x] = (uint32_t)(int)r | ((uint32_t)(int)g << 8) | ((uint32_t)(int)b << 16) | 0xFF000000u;
        }
    }
}

static float g_tlut[1025];

static void fast_vignette(Img *fb, float W, float H) {
    float cx = W * 0.5f, cy = H * 0.48f;
    float r0 = (W < H ? W : H) * 0.34f, r1 = (W > H ? W : H) * 0.72f;
    float inv = 1.0f / (r1 - r0);
    float tx = cx, ty = cy;
    for (int y = 0; y < fb->h; y++) {
        float dy = y + 0.5f - ty;
        uint32_t *row = fb->px + (size_t)y * fb->w;
        for (int x = 0; x < fb->w; x++) {
            float dx = x + 0.5f - tx;
            float t = (sqrtf(dx * dx + dy * dy) - r0) * inv;
            if (t <= 0.0f) continue;
            if (t > 1.0f) t = 1.0f;
            float a = t * 0.62f;
            float ia = 1.0f - a;
            uint32_t d = row[x];
            float r = 4.0f * a + (d & 255) * ia, g = 6.0f * a + ((d >> 8) & 255) * ia, b = 11.0f * a + ((d >> 16) & 255) * ia;
            row[x] = (uint32_t)(int)r | ((uint32_t)(int)g << 8) | ((uint32_t)(int)b << 16) | 0xFF000000u;
        }
    }
}

static void fast_fog(Img *fb, float fx, float fy, float R0, float R1) {
    float inv = 1.0f / (R1 - R0 > 1e-3f ? R1 - R0 : 1.0f);
    for (int y = 0; y < fb->h; y++) {
        float dy = y + 0.5f - fy;
        uint32_t *row = fb->px + (size_t)y * fb->w;
        for (int x = 0; x < fb->w; x++) {
            float dx = x + 0.5f - fx;
            float t = (sqrtf(dx * dx + dy * dy) - R0) * inv;
            if (t <= 0.0f) continue;
            if (t > 1.0f) t = 1.0f;
            float a = t < 0.55f ? (t / 0.55f) * 0.55f : 0.55f + ((t - 0.55f) / 0.45f) * (0.88f - 0.55f);
            float ia = 1.0f - a;
            uint32_t d = row[x];
            float r = 9.0f * a + (d & 255) * ia, g = 12.0f * a + ((d >> 8) & 255) * ia, b = 19.0f * a + ((d >> 16) & 255) * ia;
            row[x] = (uint32_t)(int)r | ((uint32_t)(int)g << 8) | ((uint32_t)(int)b << 16) | 0xFF000000u;
        }
    }
}

static void fast_light(Img *fb, float sx, float sy, float rpx, float cr, float cg, float cb, float A) {
    int x0 = (int)(sx - rpx), x1 = (int)(sx + rpx), y0 = (int)(sy - rpx), y1 = (int)(sy + rpx);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > fb->w) x1 = fb->w; if (y1 > fb->h) y1 = fb->h;
    float inv = 1.0f / rpx;
    for (int y = y0; y < y1; y++) {
        float dy = y + 0.5f - sy;
        uint32_t *row = fb->px + (size_t)y * fb->w;
        for (int x = x0; x < x1; x++) {
            float dx = x + 0.5f - sx;
            float t = sqrtf(dx * dx + dy * dy) * inv;
            if (t >= 1.0f) continue;
            float a;
            if (t <= 0.35f) a = 0.46f + (0.20f - 0.46f) * (t / 0.35f);
            else a = 0.20f * (1.0f - (t - 0.35f) / 0.65f);
            a *= A;
            uint32_t d = row[x];
            float r = (d & 255) + cr * a, g = ((d >> 8) & 255) + cg * a, b = ((d >> 16) & 255) + cb * a;
            if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
            row[x] = (uint32_t)(int)r | ((uint32_t)(int)g << 8) | ((uint32_t)(int)b << 16) | 0xFF000000u;
        }
    }
}

int lh_world_draw(const uint8_t *ops_b, size_t ops_len, uint32_t W, uint32_t H) {
    if (!g_world_ready && !lh_world_init()) return 0;
    if (W == 0 || H == 0 || W > 4096 || H > 4096) return 0;
    char *json = (char *)malloc(ops_len + 1);
    if (!json) return 0;
    memcpy(json, ops_b, ops_len); json[ops_len] = 0;
    if (strncmp(json, "{\"v\":1", 6) != 0) { free(json); return 0; }

    g_ops_zoom = (float)top_num(json, "zoom") / 100.0f;
    g_ops_cx = (float)top_num(json, "cx") / 100.0f;
    g_ops_cz = (float)top_num(json, "cz") / 100.0f;
    g_ops_dark = (float)top_num(json, "dark") / 1000.0f; if (g_ops_dark < 0) g_ops_dark = 0; if (g_ops_dark > 1) g_ops_dark = 1;
    g_ops_tick = (float)top_num(json, "tick");
    g_ops_map = (int)top_num(json, "map");
    g_ops_fog = (float)top_num(json, "fog");

    // reset collections and parse arrays
    g_nspr = 0; g_ngnd = 0; g_npad = 0; g_nlight = 0; g_nrag = 0; g_ngib = 0;
    // ground: pre-create slots as we parse (each object callback needs a current slot)
    {
        char pat[] = "\"ground\":[";
        const char *p = strstr(json, pat);
        if (p) {
            Scan s = { p + strlen(pat), json + strlen(json) };
            while (s.p < s.e) {
                skip_ws(&s);
                if (s.p >= s.e || *s.p == ']') break;
                if (*s.p == '{') {
                    if (g_ngnd >= MAX_GOUND) break;
                    memset(&g_gnd[g_ngnd], 0, sizeof(GRect));
                    g_gnd[g_ngnd].t = 0;
                    g_ngnd++;
                    parse_flat_obj(&s, cb_ground, NULL);
                } else s.p++;
            }
        }
    }
    parse_array(json, "pads", cb_pad, NULL);
    // pads/lights/rags/gibs need a slot per object; do custom loops for those and sprites
    {
        char pat[] = "\"pads\":[";
        const char *p = strstr(json, pat);
        if (p) {
            Scan s = { p + strlen(pat), json + strlen(json) };
            while (s.p < s.e) {
                skip_ws(&s);
                if (s.p >= s.e || *s.p == ']') break;
                if (*s.p == '{') {
                    if (g_npad >= MAX_PADS) break;
                    memset(&g_pads[g_npad], 0, sizeof(PadS));
                    g_npad++;
                    parse_flat_obj(&s, cb_pad, NULL);
                } else s.p++;
            }
        }
    }
    {
        char pat[] = "\"lights\":[";
        const char *p = strstr(json, pat);
        if (p) {
            Scan s = { p + strlen(pat), json + strlen(json) };
            while (s.p < s.e) {
                skip_ws(&s);
                if (s.p >= s.e || *s.p == ']') break;
                if (*s.p == '{') {
                    if (g_nlight >= MAX_LIGHTS) break;
                    memset(&g_lights[g_nlight], 0, sizeof(LightS));
                    g_nlight++;
                    parse_flat_obj(&s, cb_light, NULL);
                } else s.p++;
            }
        }
    }
    {
        char pat[] = "\"ragdolls\":[";
        const char *p = strstr(json, pat);
        if (p) {
            Scan s = { p + strlen(pat), json + strlen(json) };
            while (s.p < s.e) {
                skip_ws(&s);
                if (s.p >= s.e || *s.p == ']') break;
                if (*s.p == '{') {
                    if (g_nrag >= MAX_RAGS) break;
                    memset(&g_rags[g_nrag], 0, sizeof(RagS));
                    g_nrag++;
                    parse_flat_obj(&s, cb_rag, NULL);
                } else s.p++;
            }
        }
    }
    {
        char pat[] = "\"gibs\":[";
        const char *p = strstr(json, pat);
        if (p) {
            Scan s = { p + strlen(pat), json + strlen(json) };
            while (s.p < s.e) {
                skip_ws(&s);
                if (s.p >= s.e || *s.p == ']') break;
                if (*s.p == '{') {
                    if (g_ngib >= MAX_GIBS) break;
                    memset(&g_gibs[g_ngib], 0, sizeof(GibS));
                    g_ngib++;
                    parse_flat_obj(&s, cb_gib, NULL);
                } else s.p++;
            }
        }
    }
    {
        char pat[] = "\"sprites\":[";
        const char *p = strstr(json, pat);
        if (p) {
            Scan s = { p + strlen(pat), json + strlen(json) };
            while (s.p < s.e) {
                skip_ws(&s);
                if (s.p >= s.e || *s.p == ']') break;
                if (*s.p == '{') {
                    if (g_nspr >= MAX_SPRITES) break;
                    memset(&g_spr[g_nspr], 0, sizeof(Sp));
                    g_nspr++;
                    parse_flat_obj(&s, cb_sprite, NULL);
                } else s.p++;
            }
        }
    }

    // framebuffer
    if ((int)W != g_fb.w || (int)H != g_fb.h) {
        free(g_fb.px);
        g_fb.w = (int)W; g_fb.h = (int)H;
        g_fb.px = (uint32_t *)malloc((size_t)W * H * 4);
        if (!g_fb.px) { free(json); g_fb.w = g_fb.h = 0; return 0; }
    }
    Img *im = &g_fb;
    for (size_t i = 0; i < (size_t)W * H; i++) im->px[i] = pack_rgba(0.02f, 0.027f, 0.039f);
    g_tgt = im;
    g_alpha = 1.0f; g_comp = 0; g_sp = 0; mat_id(&g_mat);

    if (!g_shadow) g_shadow = img_by_name("shadow");
    float zoom = g_ops_zoom, Wf = (float)W, Hf = (float)H;
    float s = zoom / BAKE_PPM;
    float camX = g_ops_cx, camZ = g_ops_cz;
    float dark = g_ops_dark, tick = g_ops_tick;

    PROF_START()
    // ground cache
    int mi = ((g_ops_map % 3) + 3) % 3;
    if (!g_ground[mi]) g_ground[mi] = make_ground(g_ops_map);
    if (g_ground[mi]) {
        float a = zoom * YAW_COS, b = zoom * YAW_SIN * PITCH_SIN, cc = -zoom * YAW_SIN, dd = zoom * YAW_COS * PITCH_SIN;
        float e = Wf * 0.5f - (camX * YAW_COS - camZ * YAW_SIN) * zoom;
        float f = Hf * 0.5f - (camX * YAW_SIN + camZ * YAW_COS) * PITCH_SIN * zoom;
        fast_ground(g_ground[mi], im, a, b, cc, dd, e, f);
    }

    PROF_END(ptg)
    // build pads
    for (int i = 0; i < g_npad; i++) {
        PadS *p = &g_pads[i];
        float sx, sy; proj(p->x, p->z, 0.03f, zoom, Wf, Hf, &sx, &sy);
        c_save(); c_translate(sx, sy); c_scale(1.0f, PITCH_SIN);
        float r = 1.36f * zoom;
        if (p->near) {
            Paint col = paint_rgb8(255, 180, 84, 0.95f);
            stroke_ellipse(&col, 0, 0, r, r, 3.2f, 0, 0, 1.0f);
            Paint fill = paint_rgb8(255, 180, 84, 0.13f);
            fill_ellipse(&fill, 0, 0, r, r, 0, 1.0f);
            Paint col2 = paint_rgb8(255, 200, 120, 0.55f);
            stroke_ellipse(&col2, 0, 0, r * 0.72f, r * 0.72f, 1.6f, 0, 0, 1.0f);
            Paint sq = paint_rgb8(255, 190, 96, 0.95f);
            for (int k = 0; k < 4; k++) {
                float ang = k * PI_F * 0.5f + PI_F * 0.25f;
                float cxp = cosf(ang) * r * 0.86f, cyp = sinf(ang) * r * 0.86f;
                c_save(); c_translate(cxp, cyp); c_rotate(ang + PI_F * 0.25f);
                fill_rect(&sq, -3.2f, -3.2f, 6.4f, 6.4f, 0, 1.0f);
                c_restore();
            }
        } else {
            Paint col = paint_rgb8(220, 214, 196, 0.22f);
            stroke_ellipse(&col, 0, 0, r, r, 2.2f, 1, 0, 1.0f);
            Paint col2 = paint_rgb8(220, 214, 196, 0.14f);
            stroke_ellipse(&col2, 0, 0, r * 0.9f, r * 0.9f, 1.4f, 0, 0, 1.0f);
        }
        c_restore();
    }

    PROF_END(ptp)
    // find hearth (first light) for fog
    if (g_nlight > 0) { g_proj_hx = g_lights[0].x; g_proj_hz = g_lights[0].z; g_have_hearth = 1; }

    // soft ground shadows
    if (g_shadow) {
        for (int i = 0; i < g_nspr; i++) {
            Sp *sp = &g_spr[i];
            float sx, sy; proj(sp->x, sp->z, 0.0f, zoom, Wf, Hf, &sx, &sy);
            float R = shadow_radius(sp) * zoom * 1.12f;
            c_save();
            draw_image_tint(g_shadow, sx - R, sy - R * 0.52f, R * 2.0f, R * 1.06f, 0, 0, 0, 0, 0.92f);
            c_restore();
        }
        for (int i = 0; i < g_nrag; i++) {
            RagS *r = &g_rags[i];
            float gx, gy; proj(r->x, r->z, 0.0f, zoom, Wf, Hf, &gx, &gy);
            int zk = r->kind;
            float rm = (zk == 4 ? 1.15f : (zk == 3 ? 0.68f : 0.48f)) * zoom * 1.1f;
            float lift = (r->y * 0.35f); if (lift > 1) lift = 1;
            float a = 0.8f * (1.0f - lift * 0.6f) * fminf(1.0f, r->a); if (a < 0) a = 0;
            if (a > 0.001f) {
                c_save();
                draw_image_tint(g_shadow, gx - rm, gy - rm * 0.52f, rm * 2.0f, rm * 1.06f, 0, 0, 0, 0, a);
                c_restore();
            }
        }
    }

    PROF_END(ptsh)
    // depth sort sprites + ragdolls + gibs
    OrderItem order[MAX_SPRITES + MAX_RAGS + MAX_GIBS];
    int no = 0;
    for (int i = 0; i < g_nspr; i++) order[no++] = (OrderItem){ 0, i, g_spr[i].x * YAW_SIN + g_spr[i].z * YAW_COS };
    for (int i = 0; i < g_nrag; i++) order[no++] = (OrderItem){ 1, i, g_rags[i].x * YAW_SIN + g_rags[i].z * YAW_COS + 0.12f };
    for (int i = 0; i < g_ngib; i++) order[no++] = (OrderItem){ 2, i, g_gibs[i].x * YAW_SIN + g_gibs[i].z * YAW_COS + 0.08f };
    qsort(order, (size_t)no, sizeof(OrderItem), cmp_order);

    for (int oi = 0; oi < no; oi++) {
        if (order[oi].type == 1) { draw_ragdoll(&g_rags[order[oi].ix], s, zoom, Wf, Hf, dark); continue; }
        if (order[oi].type == 2) { draw_gib(&g_gibs[order[oi].ix], zoom, Wf, Hf, dark); continue; }
        Sp *sp = &g_spr[order[oi].ix];
        float sx, sy; proj(sp->x, sp->z, 0.0f, zoom, Wf, Hf, &sx, &sy);
        if (strcmp(sp->k, "z") == 0) draw_zombie(sp, sx, sy, s, dark);
        else if (strcmp(sp->k, "pgun") == 0 || strcmp(sp->k, "pmelee") == 0 || strcmp(sp->k, "pdown") == 0) draw_player(sp, sx, sy, s, dark);
        else if (strcmp(sp->k, "hearth") == 0) draw_hearth(sp, sx, sy, s, zoom, tick);
        else if (strcmp(sp->k, "autogun") == 0) draw_autogun(sp, sx, sy, s);
        else if (strcmp(sp->k, "crate") == 0) draw_crate(sp, sx, sy, s, zoom, tick);
        else draw_static(sprite_by_name(sp->k), sx, sy, s, sp->fl);
    }

    PROF_END(ptord)
    // night grade (multiply) + cool moonlit lift (lighter)
    if (dark > 0.01f) fast_grade(im, dark);

    PROF_END(ptgr)
    // fog modifier (radial darkness around the hearth)
    if (g_ops_fog > 0.5f) {
        float hx = g_have_hearth ? g_proj_hx : 28.0f, hz = g_have_hearth ? g_proj_hz : 24.0f;
        float fx, fy; proj(hx, hz, 0.4f, zoom, Wf, Hf, &fx, &fy);
        float R1 = 15.0f * zoom, R0 = 7.5f * zoom;
        fast_fog(im, fx, fy, R0, R1);
    }

    PROF_END(ptfog)
    // dynamic additive lights
    for (int i = 0; i < g_nlight; i++) {
        LightS *l = &g_lights[i];
        float sx, sy; proj(l->x, l->z, l->y, zoom, Wf, Hf, &sx, &sy);
        float rpx = l->r * zoom * 1.55f;
        float base = l->a * (0.32f + 0.68f * dark);
        float flick = 0.86f + 0.14f * sinf(tick * 0.43f + l->x * 1.7f);
        float A = base * flick; if (A > 0.85f) A = 0.85f;
        if (A <= 0.01f) continue;
        fast_light(im, sx, sy, rpx, (float)l->cr, (float)l->cg, (float)l->cb, A);
    }

    PROF_END(ptli)
    // vignette
    fast_vignette(im, Wf, Hf);

    PROF_END(ptvg)
    if (g_prof) { static int pc = 0; if (++pc % 20 == 0) { fprintf(stderr, "world ms: ground %.1f (sample %.1f up %.1f) pads %.1f shadows %.1f order %.1f grade %.1f fog %.1f lights %.1f vignette %.1f\n", ptg, g_tg1, g_tg2, ptp, ptsh, ptord, ptgr, ptfog, ptli, ptvg); ptg=ptp=ptsh=ptord=ptgr=ptfog=ptli=ptvg=0; g_tg1=g_tg2=0; } }
    free(json);
    return 1;
}

uint32_t lh_world_copy(uint8_t *out, uint32_t cap) {
    if (!g_fb.px || !out) return 0;
    uint32_t n = (uint32_t)g_fb.w * (uint32_t)g_fb.h * 4u;
    if (n > cap) n = cap;
    memcpy(out, g_fb.px, n);
    return n;
}

uint32_t lh_world_width(void) { return (uint32_t)g_fb.w; }
uint32_t lh_world_height(void) { return (uint32_t)g_fb.h; }

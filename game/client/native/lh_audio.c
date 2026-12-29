// LAST HEARTH native audio host (Linux): PulseAudio simple sink + small software mixer.
//
// Blood owns all audio logic (which cue, when, music stem crossfade targets, volumes).
// This shim is the device layer: it lazily loads the same WAV assets the browser plays
// (mono PCM16, 16 kHz music / 24 kHz SFX), mixes active loops and one-shots at 48 kHz
// stereo on a worker thread and writes blocks to the default PulseAudio device.
// When no Pulse server is reachable every call is a fast no-op, matching the old silent host.

#define _GNU_SOURCE
#include <pulse/pulseaudio.h>
#include <pulse/simple.h>
#include <pulse/error.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <limits.h>

#define OUT_RATE 48000
#define BLOCK_FRAMES 960
#define MAX_CLIPS 64
#define MAX_VOICES 32
#define MAX_ID 48

typedef struct {
    char id[MAX_ID];
    int16_t *pcm;
    size_t frames;
    int rate;
    int tried;
} Clip;

typedef struct {
    Clip *clip;
    double pos;
    float gain;
    float cur;
    int loop;
    int active;
    int stopping;
    uint64_t born;
} Voice;

static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_t g_thread;
static pa_simple *g_pa = NULL;
static int g_started = 0;
static int g_ok = 0;
static int g_quit = 0;
static char g_dir[PATH_MAX];
static Clip g_clips[MAX_CLIPS];
static int g_clip_count = 0;
static Voice g_voices[MAX_VOICES];
static uint64_t g_seq = 0;

static int file_readable(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) return 0;
    fclose(f);
    return 1;
}

static void find_audio_dir(void) {
    char cand[PATH_MAX];
    const char *env = getenv("LH_AUDIO_DIR");
    if (env && env[0]) {
        snprintf(cand, sizeof(cand), "%s/mus_title.wav", env);
        if (file_readable(cand)) { snprintf(g_dir, sizeof(g_dir), "%s", env); return; }
    }
    const char *rels[] = { "game/assets/audio", "../game/assets/audio", "assets/audio", "audio" };
    for (size_t i = 0; i < sizeof(rels) / sizeof(rels[0]); i++) {
        snprintf(cand, sizeof(cand), "%s/mus_title.wav", rels[i]);
        if (file_readable(cand)) { snprintf(g_dir, sizeof(g_dir), "%s", rels[i]); return; }
    }
    char exe[PATH_MAX];
    ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
    if (n > 0) {
        exe[n] = 0;
        char *slash = strrchr(exe, '/');
        if (slash) {
            *slash = 0;
            const char *subs[] = { "/../game/assets/audio", "/assets/audio", "/../assets/audio" };
            for (size_t i = 0; i < sizeof(subs) / sizeof(subs[0]); i++) {
                snprintf(cand, sizeof(cand), "%s%s/mus_title.wav", exe, subs[i]);
                if (file_readable(cand)) { snprintf(cand, sizeof(cand), "%s%s", exe, subs[i]); snprintf(g_dir, sizeof(g_dir), "%s", cand); return; }
            }
        }
    }
    g_dir[0] = 0;
}

static uint16_t rd16(const uint8_t *p) { return (uint16_t)(p[0] | (p[1] << 8)); }
static uint32_t rd32(const uint8_t *p) { return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24); }

static int load_wav(const char *path, int16_t **out_pcm, size_t *out_frames, int *out_rate) {
    FILE *f = fopen(path, "rb");
    if (!f) return 0;
    fseek(f, 0, SEEK_END);
    long sz = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (sz < 44 || sz > 64 * 1024 * 1024) { fclose(f); return 0; }
    uint8_t *buf = (uint8_t *)malloc((size_t)sz);
    if (!buf) { fclose(f); return 0; }
    if (fread(buf, 1, (size_t)sz, f) != (size_t)sz) { free(buf); fclose(f); return 0; }
    fclose(f);
    if (memcmp(buf, "RIFF", 4) != 0 || memcmp(buf + 8, "WAVE", 4) != 0) { free(buf); return 0; }
    int fmt = 0, ch = 0, bits = 0, rate = 0;
    const uint8_t *data = NULL;
    uint32_t data_len = 0;
    size_t off = 12;
    while (off + 8 <= (size_t)sz) {
        const uint8_t *ck = buf + off;
        uint32_t clen = rd32(ck + 4);
        if (memcmp(ck, "fmt ", 4) == 0 && clen >= 16 && off + 8 + clen <= (size_t)sz) {
            fmt = rd16(ck + 8);
            ch = rd16(ck + 10);
            rate = (int)rd32(ck + 12);
            bits = rd16(ck + 22);
        } else if (memcmp(ck, "data", 4) == 0 && off + 8 + clen <= (size_t)sz) {
            data = ck + 8;
            data_len = clen;
        }
        off += 8 + clen + (clen & 1u);
    }
    if (fmt != 1 || bits != 16 || (ch != 1 && ch != 2) || rate <= 0 || !data) { free(buf); return 0; }
    size_t total = data_len / (size_t)(2 * ch);
    int16_t *pcm = (int16_t *)malloc(total * sizeof(int16_t));
    if (!pcm) { free(buf); return 0; }
    for (size_t i = 0; i < total; i++) {
        const uint8_t *p = data + i * 2u * (size_t)ch;
        int v = (int16_t)rd16(p);
        if (ch == 2) v = (v + (int16_t)rd16(p + 2)) / 2;
        pcm[i] = (int16_t)v;
    }
    free(buf);
    *out_pcm = pcm;
    *out_frames = total;
    *out_rate = rate;
    return 1;
}

static Clip *get_clip(const char *id) {
    if (!id || !id[0] || !g_dir[0]) return NULL;
    for (int i = 0; i < g_clip_count; i++) {
        if (strcmp(g_clips[i].id, id) == 0) {
            return g_clips[i].tried ? &g_clips[i] : NULL;
        }
    }
    if (g_clip_count >= MAX_CLIPS) return NULL;
    Clip *c = &g_clips[g_clip_count++];
    memset(c, 0, sizeof(*c));
    snprintf(c->id, sizeof(c->id), "%s", id);
    c->tried = 1;
    char path[PATH_MAX];
    snprintf(path, sizeof(path), "%s/%s.wav", g_dir, id);
    if (!load_wav(path, &c->pcm, &c->frames, &c->rate)) {
        c->pcm = NULL;
        c->frames = 0;
        return NULL;
    }
    return c;
}

static void *mix_loop(void *arg) {
    (void)arg;
    int16_t out[BLOCK_FRAMES * 2];
    float acc[BLOCK_FRAMES];
    int err = 0;
    for (;;) {
        pthread_mutex_lock(&g_lock);
        if (g_quit) { pthread_mutex_unlock(&g_lock); break; }
        for (int i = 0; i < BLOCK_FRAMES; i++) acc[i] = 0.0f;
        for (int v = 0; v < MAX_VOICES; v++) {
            Voice *vo = &g_voices[v];
            if (!vo->active || !vo->clip || !vo->clip->pcm) continue;
            if (vo->stopping) {
                vo->gain = 0.0f;
            }
            vo->cur += (vo->gain - vo->cur) * 0.25f;
            if (vo->stopping && vo->cur < 0.002f) { vo->active = 0; continue; }
            Clip *c = vo->clip;
            double step = (double)c->rate / (double)OUT_RATE;
            double p = vo->pos;
            double g = vo->cur;
            size_t n = c->frames;
            for (int i = 0; i < BLOCK_FRAMES; i++) {
                if (p >= (double)n) {
                    if (vo->loop) { p -= (double)n; if (p >= (double)n) p = 0.0; }
                    else { vo->active = 0; break; }
                }
                size_t i0 = (size_t)p;
                size_t i1 = i0 + 1 < n ? i0 + 1 : i0;
                double frac = p - (double)i0;
                double s = (double)c->pcm[i0] * (1.0 - frac) + (double)c->pcm[i1] * frac;
                acc[i] += (float)(s * g);
                p += step;
            }
            if (vo->active) {
                vo->pos = p;
                if (vo->loop && n > 0) {
                    while (vo->pos >= (double)n) vo->pos -= (double)n;
                }
            }
            if (!vo->loop && vo->pos >= (double)n) vo->active = 0;
        }
        pthread_mutex_unlock(&g_lock);
        for (int i = 0; i < BLOCK_FRAMES; i++) {
            float s = acc[i];
            if (s > 32767.0f) s = 32767.0f;
            if (s < -32768.0f) s = -32768.0f;
            out[i * 2] = (int16_t)s;
            out[i * 2 + 1] = (int16_t)s;
        }
        if (pa_simple_write(g_pa, out, sizeof(out), &err) < 0) {
            pthread_mutex_lock(&g_lock);
            g_ok = 0;
            g_quit = 1;
            pthread_mutex_unlock(&g_lock);
            break;
        }
    }
    return NULL;
}

static int g_inited = 0;

static int ensure_started_locked(void) {
    if (g_started) return g_ok;
    g_started = 1;
    if (!g_inited) { g_inited = 1; find_audio_dir(); }
    pa_sample_spec ss;
    ss.format = PA_SAMPLE_S16LE;
    ss.rate = OUT_RATE;
    ss.channels = 2;
    int err = 0;
    g_pa = pa_simple_new(NULL, "LAST HEARTH", PA_STREAM_PLAYBACK, NULL, "game", &ss, NULL, NULL, &err);
    if (!g_pa) {
        fprintf(stderr, "lh_audio: no audio device (%s) — running silent\n", pa_strerror(err));
        g_ok = 0;
        return 0;
    }
    g_quit = 0;
    if (pthread_create(&g_thread, NULL, mix_loop, NULL) != 0) {
        pa_simple_free(g_pa);
        g_pa = NULL;
        g_ok = 0;
        return 0;
    }
    pthread_detach(g_thread);
    g_ok = 1;
    return 1;
}

int lh_audio_start(void) {
    pthread_mutex_lock(&g_lock);
    int ok = ensure_started_locked();
    pthread_mutex_unlock(&g_lock);
    return ok;
}

static Voice *find_loop_locked(const char *id) {
    for (int i = 0; i < MAX_VOICES; i++) {
        Voice *v = &g_voices[i];
        if (v->active && v->loop && v->clip && strcmp(v->clip->id, id) == 0) return v;
    }
    return NULL;
}

static Voice *alloc_voice_locked(void) {
    for (int i = 0; i < MAX_VOICES; i++) {
        if (!g_voices[i].active) return &g_voices[i];
    }
    // steal the oldest one-shot (never a loop)
    Voice *oldest = NULL;
    for (int i = 0; i < MAX_VOICES; i++) {
        Voice *v = &g_voices[i];
        if (v->loop) continue;
        if (!oldest || v->born < oldest->born) oldest = v;
    }
    return oldest;
}

void lh_audio_cmd(const unsigned char *cmd_b, size_t cmd_len, const unsigned char *id_b, size_t id_len, float gain, int looping) {
    char cmd[MAX_ID], id[MAX_ID];
    size_t cl = cmd_len < MAX_ID - 1 ? cmd_len : MAX_ID - 1;
    size_t il = id_len < MAX_ID - 1 ? id_len : MAX_ID - 1;
    memcpy(cmd, cmd_b, cl); cmd[cl] = 0;
    memcpy(id, id_b, il); id[il] = 0;
    if (gain < 0.0f) gain = 0.0f;
    if (gain > 4.0f) gain = 4.0f;
    pthread_mutex_lock(&g_lock);
    if (!ensure_started_locked()) { pthread_mutex_unlock(&g_lock); return; }
    if (strcmp(cmd, "play") == 0) {
        Clip *c = get_clip(id);
        if (c) {
            Voice *v = alloc_voice_locked();
            if (v) {
                memset(v, 0, sizeof(*v));
                v->clip = c; v->pos = 0.0; v->gain = gain; v->cur = gain;
                v->loop = 0; v->active = 1; v->born = ++g_seq;
            }
        }
    } else if (strcmp(cmd, "music") == 0) {
        Voice *v = find_loop_locked(id);
        if (!v) {
            Clip *c = get_clip(id);
            if (c) {
                v = alloc_voice_locked();
                if (v) {
                    memset(v, 0, sizeof(*v));
                    v->clip = c; v->pos = 0.0; v->gain = gain; v->cur = 0.0f;
                    v->loop = 1; v->active = 1; v->born = ++g_seq;
                }
            }
        } else {
            v->gain = gain;
            v->stopping = 0;
        }
    } else if (strcmp(cmd, "gain") == 0) {
        Voice *v = find_loop_locked(id);
        if (v && !v->stopping) v->gain = gain;
    } else if (strcmp(cmd, "stop") == 0) {
        Voice *v = find_loop_locked(id);
        if (v) v->stopping = 1;
    } else if (strcmp(cmd, "stop_all") == 0) {
        for (int i = 0; i < MAX_VOICES; i++) {
            if (g_voices[i].active) { g_voices[i].stopping = 1; g_voices[i].gain = 0.0f; }
        }
    }
    pthread_mutex_unlock(&g_lock);
}

// export_web.py tarafından üretildi
export const POINT_VS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec3 in_pos; in vec3 in_normal; in vec3 in_color;
in float in_alpha; in float in_size; in float in_glyph;
in float in_kind; in float in_bg; in float in_shine;
uniform vec3 eye, cam_up, cam_fwd;
uniform float yaw, focal, tile_glyph, grain_scale;
uniform vec2 centre, viewport;
out vec4 v_color;
flat out float v_glyph, v_kind, v_bg;

vec3 turn(vec3 p) {
    float c = cos(yaw), s = sin(yaw);
    return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
}
void main() {
    vec3 v = turn(in_pos) - eye;
    vec3 cam = vec3(v.x, dot(v, cam_up), dot(v, cam_fwd));
    vec2 px = centre + focal * cam.xy / cam.z;
    gl_Position = vec4(px / viewport * 2.0 - 1.0, (cam.z - 8.0) / 6.0, 1.0);
    float size = in_size * focal / cam.z;
    if (in_glyph == tile_glyph) size *= grain_scale;   // yaklaştıkça taneler ayrışır
    gl_PointSize = max(size, 1.0);

    vec3 w = turn(in_normal);
    vec3 n = normalize(vec3(w.x, dot(w, cam_up), -dot(w, cam_fwd)) + 1e-5);
    vec3 to_eye = normalize(vec3(-cam.x, -cam.y, cam.z));
    float facing = dot(n, to_eye);
    vec3 color = in_color;
    float alpha = in_alpha * min(size, 1.0);

    if (in_kind < 0.5) {                       // ışıklı yüzey
        if (facing < 0.0) n = -n;
        vec3 L = normalize(vec3(-0.45, 0.55, 0.70));
        float diffuse = max(dot(n, L), 0.0);
        float spec = pow(max(dot(n, normalize(L + to_eye)), 0.0), 36.0);
        color *= 0.40 + 0.72 * diffuse;
        color += in_color * spec * 0.45;
        float az = atan(n.x, n.z);
        float streak = exp(-pow((az + 0.34) / 0.085, 2.0)) + 0.28 * exp(-pow((az - 0.95) / 0.16, 2.0));
        color += vec3(1.0, 0.86, 0.62) * streak * in_shine * 0.85;
    } else if (in_kind < 1.5) {                // cam: kenarlar parlar
        float rim = 1.0 - abs(facing);
        float az = atan(n.x, abs(n.z));
        float left = exp(-pow((az + 1.02) / 0.055, 2.0));
        float left2 = exp(-pow((az + 0.80) / 0.028, 2.0));
        float right = exp(-pow((az - 1.08) / 0.06, 2.0));
        float light = 0.012 + 0.30 * pow(rim, 3.4) + 0.30 * pow(rim, 10.0)
                    + left * 0.90 + left2 * 0.62 + right * 0.42;
        if (facing < 0.0) light *= 0.45;       // arka yüz daha sönük
        alpha *= light;
        gl_PointSize *= 1.0 + 0.25 * (left + right);
    }
    v_color = vec4(color, alpha);
    v_glyph = in_glyph; v_kind = in_kind; v_bg = in_bg;
}`;
export const POINT_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D atlas;
uniform vec2 grid;
uniform float dot_glyph, tile_glyph;
in vec4 v_color;
flat in float v_glyph, v_kind, v_bg;
out vec4 frag;
void main() {
    vec2 cell = vec2(mod(v_glyph, grid.x), floor(v_glyph / grid.x));
    float ink = texture(atlas, (cell + gl_PointCoord) / grid, -0.45).r;
    if (v_glyph != dot_glyph) ink = clamp(ink * 1.35, 0.0, 1.0);
    if (v_kind < 0.5 && v_bg > 0.0) {          // dolu yüzey üstünde harf
        vec2 d = abs(gl_PointCoord - 0.5);
        float body = 1.0 - smoothstep(0.34, 0.50, max(d.x, d.y));
        float shade = v_bg, light = 1.42;
        if (v_glyph == tile_glyph) {           // yuvarlak çakıl: üstünde isim
            body = 1.0 - smoothstep(0.45, 0.50, length(d * vec2(1.0, 1.12)));
            shade = v_bg * 0.80;
            light = 1.38;
        }
        float a = max(body, ink) * v_color.a;
        if (a < 0.45) discard;
        frag = vec4(v_color.rgb * mix(shade, light, ink), a);
    } else {
        float a = ink * v_color.a;
        if (a < (v_kind < 0.5 ? 0.3 : 0.004)) discard;
        frag = vec4(v_color.rgb, a);
    }
}`;
export const QUAD_VS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
out vec2 uv;
uniform vec4 rect;          // x, y, genişlik, yükseklik (NDC)
void main() {
    vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    uv = p;
    gl_Position = vec4(rect.xy + p * rect.zw, 0.0, 1.0);
}`;
export const BACKGROUND_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 uv; out vec4 frag;
uniform vec3 tint;
uniform vec2 viewport, centre;
uniform float unit;          // bir dünya biriminin piksel karşılığı
void main() {
    vec2 p = (uv * viewport - centre) / unit;
    float glow = exp(-dot(p * vec2(0.62, 0.42), p * vec2(0.62, 0.42)) * 1.25);
    float core = exp(-dot(p * vec2(1.1, 0.75), p * vec2(1.1, 0.75)));
    vec3 c = vec3(0.020, 0.006, 0.004) + tint * (0.80 * glow + 0.28 * core);
    float noise = fract(sin(dot(uv * viewport, vec2(12.9898, 78.233))) * 43758.5453);
    frag = vec4(c + (noise - 0.5) / 255.0, 1.0);
}`;
export const BLUR_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 uv; out vec4 frag;
uniform sampler2D source;
uniform vec2 step_uv;
uniform float threshold;
void main() {
    float w[5] = float[](0.227, 0.195, 0.122, 0.054, 0.016);
    vec3 sum = vec3(0.0);
    for (int i = -4; i <= 4; i++) {
        vec3 c = texture(source, uv + step_uv * float(i)).rgb;
        float l = max(c.r, max(c.g, c.b));
        c *= max(l - threshold, 0.0) / max(l, 1e-4);
        sum += c * w[abs(i)];
    }
    frag = vec4(sum, 1.0);
}`;
export const COMPOSE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 uv; out vec4 frag;
uniform sampler2D scene, bloom1, bloom2;
uniform float bloom_gain;
void main() {
    vec3 c = texture(scene, uv).rgb
           + (texture(bloom1, uv).rgb * 0.75 + texture(bloom2, uv).rgb * 0.95) * bloom_gain;
    // yalnız çok parlak yerleri yumuşakça sıkıştır, renkler canlı kalsın
    vec3 over = max(c - 0.8, 0.0);
    c = min(c, 0.8) + 0.2 * (1.0 - exp(-over * 3.0));
    vec2 d = uv - 0.5;
    frag = vec4(c * (1.0 - 0.45 * dot(d, d)), 1.0);
}`;

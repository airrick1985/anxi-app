import * as T from 'three';

// Sample a world direction, including below the horizon for overhead views.
// Projecting the noise onto XZ keeps the clouds continuous across north.
const shader = /* glsl */ `
uniform sampler2D cloudNoise;
uniform vec3 skySun;
uniform float skyNight, skyAmber, skyQuiet;

vec3 skyRadiance(vec3 d, float blur) {
    float h = smoothstep(-.14,.62,d.y);
    float below = smoothstep(.08,.94,-d.y);
    float sun = max(0.,dot(d,skySun));
    float warm = pow(sun,4.);
    float low = exp(-abs(d.y)*5.);
    vec3 day = mix(vec3(.77,.882,.963),vec3(.108,.36,.738),pow(h,.58));
    day = mix(day,vec3(.46,.702,.927),below);
    vec3 evening = mix(vec3(.94,.57,.394),vec3(.122,.18,.39),smoothstep(-.08,.4,d.y));
    evening += vec3(.38,.098,.008)*warm*low;
    vec3 night = mix(vec3(.034,.074,.157),vec3(.0018,.006,.023),pow(h,.44));
    night *= (1.-skyQuiet*.65)*(1.-below*.52);
    evening = mix(evening,vec3(.54,.36,.43),below);
    vec3 color = mix(mix(day,night,skyNight),evening,skyAmber*.9);

    vec2 uv = d.xz/(.23+abs(d.y))*.34;
    uv += vec2(.43,.33)*below;
    float c = texture2D(cloudNoise,uv,blur).b*.67
            + texture2D(cloudNoise,uv*3.13,blur).b*.23
            + texture2D(cloudNoise,uv*7.73,blur).b*.10;
    float veil = smoothstep(.604,.865,c)*(smoothstep(.015,.16,d.y)+.56*below);
    vec3 silver = mix(vec3(1.),night*1.75,skyNight);
    silver = mix(silver,vec3(1.23,.72,.49),skyAmber*(.64+.36*warm));
    color = mix(color,silver,veil*.58);
    color += skyAmber*vec3(.64,.31,.16)*pow(sun,26.);
    color += vec3(1.,.81,.51)*smoothstep(-.01,.036,skySun.y)*
             (.4*pow(sun,65.)+1.2*smoothstep(.99994,.99999,sun));
    return color;
}`;

export function createSky() {
    const uniforms = {
        cloudNoise: { value: null },
        skySun: { value: new T.Vector3() },
        skyNight: { value: 0 },
        skyAmber: { value: 0 },
        skyQuiet: { value: 0 },
    };
    const mesh = new T.Mesh(
        new T.SphereGeometry(1, 40, 24),
        new T.ShaderMaterial({
            uniforms,
            side: T.BackSide,
            depthWrite: false,
            vertexShader: `
                varying vec3 ray;
                void main() {
                    ray = position;
                    gl_Position = (projectionMatrix * viewMatrix * vec4(position,0.)).xyww;
                }`,
            fragmentShader: shader + `
                varying vec3 ray;
                void main() {
                    gl_FragColor = vec4(skyRadiance(normalize(ray),0.),1.);
                    #include <colorspace_fragment>
                }`,
        }),
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    return {
        mesh, shader, uniforms,
        update({ east, up, north, dusk, warmth, minute, elevation }) {
            const smooth = T.MathUtils.smoothstep;
            uniforms.skySun.value.set(east, up, -north);
            uniforms.skyNight.value = dusk;
            uniforms.skyAmber.value = warmth * smooth(elevation, -10, 1);
            const hour = minute / 60;
            uniforms.skyQuiet.value = smooth(hour < 12 ? hour + 24 : hour, 21.5, 26);
        },
    };
}

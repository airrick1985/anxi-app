import * as THREE from 'three';

// Work in the architect's plan coordinates. Height is measured from 1F.
// Apply these accents in linear colour, before Three's output conversion.
const plan = /* glsl */ `
vec2 planXY(vec3 v) {
    float a = radians(52.25);
    return mat2(sin(a),-cos(a),cos(a),sin(a))*vec2(v.x,-v.z) + vec2(15.65,20.70);
}
float pool(vec2 delta, vec2 radius) {
    vec2 q = delta/radius;
    return exp(-dot(q,q));
}
`;

const masonry = /* glsl */ `
vec2 p = planXY(xsPosition);
float h = xsPosition.y;
vec3 facadePoint = vec3(p.x,h,p.y);
vec3 n = abs(normalize(cross(dFdx(facadePoint),dFdy(facadePoint))));
if (xsNight > 0.) {
    vec3 gold = vec3(1.,.575,.26);
    // The side elevations are in shade. Keep the street-facing piers cool.
    vec3 ambient = vec3(1.05,.98,.91)*(1.-.76*n.x);
    if (h > 48.72) outgoingLight -= totalEmissiveRadiance*xsNight;
    outgoingLight *= mix(vec3(1.),ambient,xsNight);
    float wash = 0.;
    if (h > 48.72) {
        // Uplights graze the inner faces of the roof fins. Evaluate per pixel
        // across the seam between the two stone materials in the mesh.
        float rise = max(0.,h-48.78);
        float front = 1.-smoothstep(7.2,9.2,p.y);
        float side = smoothstep(12.,14.,abs(p.x-15.65)) * (1.-smoothstep(6.8,8.5,abs(p.y-20.7)));
        float rear = smoothstep(32.,34.,p.y);
        float reveal = max(n.x*max(front,rear),n.z*side);
        float ledge = smoothstep(48.72,48.93,h);
        wash = ledge*(.045*max(front+rear,side)+1.08*reveal)*exp(-.42*rise)*(1.-n.y);
    } else if (h>5. && p.y<10.) {
        // Two recessed downlights per storey flank the wider central loggia.
        float fall = mod(7.70-h,3.1);
        float dx = min(abs(p.x-8.08),abs(p.x-23.1));
        float width = .36+.48*fall;
        float cone = exp(-dx*dx/(width*width)-fall*1.12);
        float inset = smoothstep(5.72,6.7,p.y)*(1.-smoothstep(7.2,8.1,p.y));
        wash = cone*(.045+.72*inset)*(1.-.74*n.y);
        float central = 1.-smoothstep(2.65,2.8,abs(p.x-15.72));
        float recess = smoothstep(6.58,7.52,p.y);
        float cove = exp(-.76*mod(8.34-h,3.1));
        wash += central*recess*(.035+.41*cove+.04*n.y)*(.7+.3*cos(2.4*(p.x-15.7)));
        wash += central*n.y*.11*exp(-abs(p.y-7.14)*2.7);
    }
    if (h<7.75 && p.y<9.) {
        // Light from the four lanterns, lobby transom and garage threshold.
        float dx = min(abs(p.x-12.52),abs(p.x-18.68));
        dx = min(dx,min(abs(p.x-9.49),abs(p.x-21.19)));
        wash += .39*pool(vec2(dx,h-2.86),vec2(.65,1.68))*exp(-abs(p.y-5.6));
        wash += .34*pool(p-vec2(15.6,6.3),vec2(3.4,2.4))*exp(-.24*abs(h));
        float jamb = min(abs(p.x-23.6),abs(p.x-28.65));
        wash += (.43*exp(-jamb*jamb*1.7)+.07)*pool(vec2(p.y-6.7,h+.56),vec2(1.45,1.77));
    }
    // The garage recedes behind the drive. Fade uplight along its side walls.
    if (h<3. && p.x>23.4 && p.x<29.6 && p.y>7.) {
        float depth = max(0.,p.y-7.);
        wash += .31*exp(-depth*.56)*exp(-abs(h+.42)*1.4);
    }
    outgoingLight += xsNight*gold*wash;
}
`;

const garden = /* glsl */ `
vec2 p = planXY(xsPosition);
if (xsNight > 0. && p.y<6.5) {
    // Pools under the frontage trees, fading up the trunks into the canopy.
    float h = max(0.,xsPosition.y+.064*p.x-.65);
    // Plan centres of the seven LA-06 street trees, including the two new wells.
    vec2 trees[7] = vec2[7](vec2(3.44,.49),vec2(7.4,.04),vec2(11.25,-.35),
        vec2(20.14,-1.18),vec2(33.16,-1.05),vec2(40.98,-.65),vec2(45.09,-.21));
    float radius = .66+.27*h;
    float beam = 0.;
    for (int i=0;i<7;i++) beam = max(beam,pool(p-trees[i],vec2(radius,1.35*radius)));
    float fill = pool(p-vec2(5.8,4.),vec2(5.6,1.4));
    outgoingLight += diffuseColor.rgb*vec3(1.,.72,.34)*xsNight*(beam*1.35+fill*.58)*exp(-h*.4);
}
`;

export function lightSurfaces(material, night) {
    const name = material.name;
    const planted = material.alphaTest > 0 || name === 'Bark';
    if (!planted && !['Ivory ceramic', 'Stone reveal', 'Honed stone', 'Graphite tile',
        'Fluted spandrel', 'Granite promenade', 'Basalt', 'Pale granite', 'Planter granite',
        'Court pavers', 'Ramp cladding', 'Pebble bed', 'Stone inlay'].includes(name)) return;
    material.customProgramCacheKey = () => planted ? 'garden-garden' : 'garden-stone';
    material.onBeforeCompile = (shader) => {
        shader.uniforms.xsNight = night;
        shader.vertexShader = 'varying vec3 xsPosition;\n' + shader.vertexShader.replace(
            '#include <begin_vertex>', '#include <begin_vertex>\nxsPosition=position;',
        );
        shader.fragmentShader = 'uniform float xsNight; varying vec3 xsPosition;\n' + plan +
            shader.fragmentShader.replace('#include <opaque_fragment>',
                (planted ? garden : masonry) + '\n#include <opaque_fragment>');
    };
}

// Depth-tested lamp cores and a small optical halo in a single draw call.
// The slab above each lamp occludes it when looking down from the roof.
export function balconyLights(root, uniforms) {
    const positions = [];
    const a = THREE.MathUtils.degToRad(52.25);
    for (let floor = 0; floor < 14; floor++) {
        for (const [x, y] of [[8.08, 6.04], [23.1, 6.45]]) {
            const u = x - 15.65, v = y - 20.7;
            positions.push(u * Math.sin(a) - v * Math.cos(a), 7.637 + floor * 3.1, -u * Math.cos(a) - v * Math.sin(a));
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mat = new THREE.ShaderMaterial({
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        uniforms: { xsNight: uniforms.xsNight, xsEye: uniforms.xsEye, heightPx: { value: 900 } },
        vertexShader: `
            uniform vec3 xsEye;
            uniform float heightPx;
            varying float visibility;
            void main(){
                vec3 eye = xsEye-position;
                float d = max(1.,length(eye));
                visibility = smoothstep(-.025,.055,-eye.y/d)*smoothstep(0.,.22,dot(eye,vec3(.612,0.,.791))/d);
                gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
                gl_PointSize = clamp(heightPx*3.6/d,3.,94.);
            }`,
        fragmentShader: `
            uniform float xsNight;
            varying float visibility;
            void main(){
                vec2 p = gl_PointCoord-.5;
                float r = length(p);
                float halo = .56*exp(-9.*r)+.27*exp(-abs(p.y)*84.-abs(p.x)*7.);
                float bulb = 1.-smoothstep(.023,.079,r);
                gl_FragColor = vec4((vec3(1.,.68,.29)*halo+vec3(1.,.88,.62)*bulb),xsNight*visibility);
            }`,
    });
    const lamps = new THREE.Points(geo, mat);
    lamps.visible = false;
    lamps.renderOrder = 2;
    lamps.onBeforeRender = (renderer) => { mat.uniforms.heightPx.value = renderer.domElement.height; };
    root.add(lamps);
    return lamps;
}

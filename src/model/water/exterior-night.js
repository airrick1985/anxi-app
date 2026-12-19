// Fade across each changeover on the
// minute slider. After midnight retain only the entrance and safety lighting.
export function nightLevels(minute = 1200) {
    const fade = (at) => {
        const x = Math.min(1, Math.max(0, (minute - at + 5) / 10));
        return x * x * (3 - 2 * x);
    };
    const start = fade(18 * 60);
    const late = fade(21 * 60);
    const quiet = fade(23 * 60);
    const end = fade(1440 - 6);
    return {
        balcony: start * (1 - late),
        screen: start * (1 - quiet),
        crown: start * (1 - end),
        // Allow the astronomical dusk gradient even before the 18:00 switch-on.
        sky: fade(4 * 60 + 40) * (1 - 0.66 * late) * (1 - quiet),
    };
}

// All distances in the following masks use the same CAD axes and 1F datum
// as the model geometry.
export const nightFunctions = /* glsl */ `
uniform vec3 xsCircuits; // balcony, screens, crown
float xsPool(float distanceToLight, float radius) {
    float t = distanceToLight / radius;
    return exp(-t*t);
}
float xsFloor(float z) {
    float height = z > 33. ? 3.3 : 3.2;
    return 33. + floor((z-33.)/height+.5)*height;
}
`;

const blades = /* glsl */ `
    // The original GLB has six thin emissive strips. Replace them with the
    // five four-lamp clusters of 01n.jpg, lighting both faces of each fin.
    if (z < 45.35) outgoingLight -= totalEmissiveRadiance * xsNight;
    bool front = p.x > 14.9 && abs(p.y) < 7.6;
    bool side = p.y > 14. && abs(p.x-5.46) < 3.91;
    if (z > 8.5 && z < 45.35 && (front || side)) {
        float u = front ? abs(p.y - (p.y<0. ? -5.665 : 5.95)) : abs(p.x-5.46);
        float dx = front ? min(abs(u-.39),abs(u-1.17)) : abs(u-3.36);
        float dy = abs(mod(z-14.6+3.2,6.4)-3.2);
        if (z < 11.4) dy = abs(z-14.6);
        if (z > 37.) dy = abs(z-40.4);
        float beam = xsPool(dx,.087)*xsPool(dy,.43);
        float spill = xsPool(dx,.152)*xsPool(dy,.87);
        outgoingLight += xsNight*xsCircuits.y*(vec3(1.,.43,.13)*beam*2.7
            + vec3(.36,.095,.031)*spill + vec3(.022,.010,.006));
    }
    if (z >= 45.35) {
        float up = max(0.,z-46.2);
        outgoingLight -= totalEmissiveRadiance * xsNight*(1.-xsCircuits.z);
        if ((p.x>14.6 && abs(p.y)<3.5) || (p.y>13.7 && abs(p.x-5.46)<2.8))
            outgoingLight += xsNight*xsCircuits.z*vec3(1.,.78,.55)*.79*exp(-up*.47);
    }
    if (z < 3.2 && p.x>5.6 && p.y>5.2) {
        float spread = .54+.19*(3.2-z);
        float spot = xsPool(abs(mod(p.y-6.52,2.68)-1.34),spread);
        outgoingLight += xsNight*vec3(.43,.291,.198)*(.23+spot)*(.77-.079*z);
    }
`;

const balcony = (metal) => /* glsl */ `
    bool east = p.x>11.25 && abs(p.y-.155)<3.94 && z>10.56;
    bool north = p.y>13.1 && abs(p.x-5.46)<2.76 && z>4.18;
    bool west = p.x< -14.3 && abs(p.y+4.5)<2.76 && z>4.18;
    if (z<46.21 && (east || north || west)) {
        float u = east ? abs(p.y-.155) : (north ? abs(p.x-5.46) : abs(p.y+4.5));
        float dy = xsFloor(z)-.26-z;
        float dx = east ? min(abs(u-.955),abs(u-2.8)) : abs(u-2.04);
        float bounce = xsPool(dx,.63+max(0.,dy)*.34)*xsPool(dy-.42,.94);
        float cone = xsPool(dx,.32)*xsPool(dy,.52);
        outgoingLight += xsNight*xsCircuits.x*vec3(1.,.633,.36)*(.135*bounce+.103*cone)*${metal ? '.11' : '1.'};
    }
`;

const guard = /* glsl */ `
    float u = p.x>14. ? abs(p.y-.155) : abs(p.x-5.46);
    float reflection = smoothstep(.05,1.58,z-xsFloor(z));
    vec3 skyTint = p.x>14. ? mix(vec3(.38,.22,.14),vec3(.23,.236,.29),smoothstep(10.,39.,z))
                           : vec3(.076,.107,.17);
    float softbox = xsPool(u-(p.x>14. ? .95 : 2.04),.7);
    outgoingLight += xsNight * (.4+.6*reflection) *
        (skyTint*(.18+.82*xsCircuits.x)+vec3(.097,.069,.05)*softbox*xsCircuits.x);
`;

const entry = /* glsl */ `
    // Light behind the inset fanlight and double doors, retaining the
    // reflection and the gasket at the edge of the glass.
    float light = .4+.65*xsPool(p.y-.15,1.24);
    float falloff = xsPool(xsPosition.y-(xsPosition.y>4.5 ? 6.27 : 2.35),1.38);
    outgoingLight += xsNight*seal*vec3(1.,.48,.23)*light*(.21+.84*falloff)
        *mix(.58,1.,smoothstep(.03,.42,rim))*(.62+.45*smoothstep(3.6,5.,xsPosition.y));
`;

const flood = /* glsl */ `
    if (p.x>13.6 && abs(p.y)<7.8 && z<8.6) {
        float r = abs(p.y-.155);
        float base = xsPool(r-2.13,.85)*xsPool(z-1.,3.6);
        float wash = xsPool(r-5.98,1.95)*xsPool(z-7.92,3.37);
        outgoingLight += xsNight*vec3(1.,.69,.4)*(.35*base+.58*wash);
    }
    if (p.y>13.3 && p.x>3.3 && z<3.3) {
        float wash = xsPool(p.x-5.8,1.57)*xsPool(p.y-14.7,2.4);
        outgoingLight += xsNight*vec3(1.,.76,.56)*wash*.84;
    }
`;

const planting = /* glsl */ `
    if (p.x>14.) {
        float d = length(vec2((p.x-17.7)*.76,mod(p.y-4.29,4.)-2.));
        float front = xsPool(d,1.85)*xsPool(z-1.15,2.55);
        float path = xsPool(abs(p.y)-2.73,1.18)*xsPool(mod(p.x-21.21,4.)-2.,1.54);
        outgoingLight += xsNight*diffuseColor.rgb*vec3(1.82,1.39,.57)*(front+path*xsPool(z,2.2));
    }
`;

export function nightShader(name) {
    let effect = '';
    switch (name) {
        case 'Interior glass':
            effect = 'outgoingLight -= totalEmissiveRadiance*.73*(1.-coat)*seal*xsNight;';
            break;
        case 'Lobby glazing':
            effect = entry;
            break;
        case 'Smoked balustrade':
            effect = guard;
            break;
        case 'Bronze blades':
        case 'Crown uplight':
            effect = blades;
            break;
        case 'Recessed lamps':
        case 'Soffit splash':
            effect = 'if (z>4.2) outgoingLight *= mix(1.,.035+.965*xsCircuits.x,xsNight);';
            break;
        case 'Champagne bronze':
            effect =
                flood +
                `
                if (z>4.2 && z<46.2 && (p.x>13.9 || p.y>13.25)) {
                    float edge = p.y>13.25 ? abs(abs(p.x-5.46)-6.05) : abs(abs(p.y)-9.24);
                    outgoingLight += xsNight*xsCircuits.y*vec3(.51,.215,.071)*
                        xsPool(edge,.24)*(.06+.9*exp(-(z-4.2)*.103));
                }
            `;
            break;
        case 'Ivory ceramic':
            effect = `
                // Warm ambient bounce only on the sunset-facing tile.
                vec3 surface = normalize(cross(dFdx(xsPosition),dFdy(xsPosition)));
                float sunset = max(0.,dot(surface,vec3(.84170,0.,.53995)));
                outgoingLight += xsNight*xsCircuits.x*vec3(.134,.071,.038)*sunset*diffuseColor.rgb;
            `;
            break;
        case 'Honed stone':
            effect = flood;
            break;
        case 'Site asphalt':
            // Soft reflected light where the pedestrian walk and driveway
            // meet the street. Other areas retain the blue ambient light.
            effect = `
                float foot = xsPool(p.x-41.,4.7)*xsPool(p.y+1.,3.8);
                float drive = xsPool(p.x-14.,5.)*xsPool(p.y-24.,3.6);
                outgoingLight += xsNight*(vec3(.016,.021,.027)+vec3(.068,.042,.019)*(foot+drive));
            `;
            break;
        case 'Basalt':
            effect = `
                if (p.x>5.6 && p.y>5.3) outgoingLight += xsNight*vec3(.18,.115,.072)*
                    xsPool(p.x-10.,4.5)*xsPool(p.y-12.,4.2);
            `;
            break;
        case 'Insulated glass':
        case 'Graphite tile':
        case 'Reveals':
        case 'Aluminium':
            break;
        default:
            if (name !== 'Bark' && !/^(T\d+ |Planting )/.test(name)) return '';
            effect = planting;
    }
    if (['Interior glass', 'Insulated glass', 'Graphite tile', 'Reveals', 'Aluminium'].includes(name))
        effect += balcony(name === 'Aluminium');
    return `
    if (xsNight > 0.) {
        vec2 p = mat2(.84170,.53995,.53995,-.84170)*xsPosition.xz;
        float z = xsPosition.y-1.;
        ${effect}
    }`;
}

// The 13 cm downlights become subpixel at the whole-building distance.
// One depth-tested batch adds a soft corona, anchored under the actual slabs.
export function balconyLamps(THREE, uniforms) {
    const positions = [];
    const lamp = (x, y, z) =>
        positions.push(0.8417 * x + 0.53995 * y, z + 1 - 0.28, 0.53995 * x - 0.8417 * y);
    for (let floor = 1; floor <= 13; floor++) {
        const h = floor <= 9 ? 4.2 + 3.2 * floor : 33 + (floor - 9) * 3.3;
        for (const sign of [-1, 1]) {
            lamp(-14.825, -4.5 + sign * 2.04, h);
            if (floor >= 2) lamp(5.46 + sign * 2.04, 13.715, h);
            if (floor >= 3) lamp(14.465, 0.155 + sign * 0.955, h);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.ShaderMaterial({
        uniforms: { xsNight: uniforms.xsNight, xsCircuits: uniforms.xsCircuits, pixels: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
            uniform float pixels;
            void main() {
                mat4 vp = projectionMatrix*modelViewMatrix;
                gl_Position = vp*vec4(position,1.);
                float scale = length(vec3(vp[0].y,vp[1].y,vp[2].y));
                gl_PointSize = clamp(.47*pixels*scale/gl_Position.w, 5., 96.);
            }`,
        fragmentShader: `
            uniform float xsNight;
            uniform vec3 xsCircuits;
            void main() {
                vec2 p=gl_PointCoord-.5;
                float r=dot(p,p);
                vec3 glow=vec3(1.,.93,.81)*exp(-205.*r)+vec3(.48,.236,.086)*exp(-23.*r);
                gl_FragColor=vec4(glow,xsNight*xsCircuits.x);
            }`,
    });
    const lights = new THREE.Points(geometry, material);
    const size = new THREE.Vector2();
    lights.onBeforeRender = (renderer) => {
        material.uniforms.pixels.value = renderer.getDrawingBufferSize(size).y;
    };
    lights.visible = false;
    lights.renderOrder = 2;
    return lights;
}

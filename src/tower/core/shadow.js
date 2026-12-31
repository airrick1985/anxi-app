import * as T from 'three';

// The shadow lookup of three.js reads the map 17 times for every pixel. Only pixels on the edge of
// a shadow need that. Five readings tell them from the rest: where all five agree the answer is
// known, elsewhere the other twelve follow and the result is the same as before. Surfaces that
// face away from the sun get no light from it and are not looked up at all.
const reads = (text) => text.match(/texture2DCompare\( shadowMap, shadowCoord\.xy[^;]*?shadowCoord\.z \)/g);

function quick(chunk) {
    const block = /shadow = \(\s*(texture2DCompare\( shadowMap[\s\S]*?)\) \* \( 1\.0 \/ 17\.0 \);/.exec(chunk);
    const all = block && reads(block[1]);
    if (all?.length !== 17) return chunk; // Another version of three.js: keep its own code
    const first = [0, 2, 8, 14, 16].map((i) => all[i]); // Corners and middle
    const others = all.filter((read) => !first.includes(read));
    return chunk.replace(
        block[0],
        /* glsl */ `shadow = ${first.join(' + ')};
            if (shadow > .5 && shadow < 4.5) shadow = (shadow + ${others.join(' + ')}) / 17.;
            else shadow /= 5.;`,
    );
}

const { ShaderChunk } = T;
ShaderChunk.shadowmap_pars_fragment = quick(ShaderChunk.shadowmap_pars_fragment);
// Leaves (Lambert) also shine through from behind, everything else is a Standard material.
ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(
    /directLight\.color \*= \( directLight\.visible && receiveShadow \) (\? getShadow\( directionalShadowMap)/,
    `#ifdef STANDARD
        bool sunward = dot(geometryNormal, directLight.direction) > 0.;
        #else
        bool sunward = true;
        #endif
        directLight.color *= ( directLight.visible && receiveShadow && sunward ) $1`,
);

// Paysage extérieur 100 % procédural : prairie, champs, arbres, montagnes, ciel.
// Tout est instancié pour rester fluide sur Quest 3 (une dizaine de draw calls).
import * as THREE from 'three';

const CELL = 48;             // pas de la grille de champs (m)
const FIELD = 44;            // côté d'un champ ; le reste forme les bordures
const FIELD_RINGS = 2;       // nombre de rangées de champs autour de la prairie
const PLAIN_RADIUS = 160;    // plaine plate, les montagnes commencent après
const MOUNTAIN_RADIUS = 750;
const GRASS_HALF = 14;       // demi-côté du carré d'herbe 3D qui suit le joueur
const GRASS_COUNT = 14000;
const WHEAT_COUNT = 12000;

const GRASS_COLOR = 0x6f9a3c;
const HAZE_COLOR = 0xc4dcec;

// Limite de déplacement du joueur (avant le pied des montagnes)
export const WALK_RADIUS = 150;

// Aléatoire déterministe : le paysage est identique à chaque visite
let seed = 1234;
function rand(min = 0, max = 1) {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return min + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (max - min);
}

function hash2(x, y) {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
}

function noise2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(hash2(xi, yi), hash2(xi + 1, yi), u),
        THREE.MathUtils.lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u),
        v
    );
}

function terrainHeight(x, z) {
    const r = Math.hypot(x, z);
    const rise = THREE.MathUtils.smoothstep(r, PLAIN_RADIUS, 560);
    if (rise === 0) return 0;
    let ridges = 0, amp = 0.55, freq = 1 / 170;
    for (let i = 0; i < 5; i++) {
        const n = 1 - Math.abs(2 * noise2(x * freq + 31.7 * i, z * freq + 17.3 * i) - 1);
        ridges += amp * n * n;
        amp *= 0.48;
        freq *= 2.1;
    }
    return rise * (25 + 250 * ridges);
}

function canvasTexture(size, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    draw(canvas.getContext('2d'), size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

// Texture claire en niveaux de gris, teintée ensuite par la couleur du matériau
function speckleTexture() {
    const texture = canvasTexture(256, (ctx, s) => {
        ctx.fillStyle = '#e4e4e4';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 9000; i++) {
            const g = Math.floor(rand(185, 255));
            ctx.fillStyle = `rgba(${g},${g},${g},0.6)`;
            ctx.fillRect(rand(0, s), rand(0, s), 1.5, rand(2, 6));
        }
    });
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
}

function rowsTexture() {
    const texture = canvasTexture(128, (ctx, s) => {
        for (let x = 0; x < s; x++) {
            const g = Math.floor(195 + 55 * Math.cos((x / s) * Math.PI * 4));
            ctx.fillStyle = `rgb(${g},${g},${g})`;
            ctx.fillRect(x, 0, 1, s);
        }
        for (let i = 0; i < 2500; i++) {
            ctx.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},0.12)`;
            ctx.fillRect(rand(0, s), rand(0, s), 2, 3);
        }
    });
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(FIELD / 2, FIELD / 2);
    texture.anisotropy = 8;
    return texture;
}

function addSky(scene) {
    scene.background = new THREE.Color(HAZE_COLOR);
    scene.fog = new THREE.Fog(HAZE_COLOR, 120, 1300);

    const geometry = new THREE.SphereGeometry(1500, 32, 24);
    const horizon = new THREE.Color(HAZE_COLOR), zenith = new THREE.Color(0x2f78c8);
    const pos = geometry.attributes.position;
    const colors = [];
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
        const h = Math.max(0, pos.getY(i) / 1500);
        c.lerpColors(horizon, zenith, Math.pow(h, 0.6));
        colors.push(c.r, c.g, c.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const sky = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false
    }));
    sky.renderOrder = -10;
    scene.add(sky);

    const cloudTexture = canvasTexture(256, (ctx, s) => {
        for (let i = 0; i < 45; i++) {
            const x = s / 2 + rand(-1, 1) * s * 0.3;
            const y = s * 0.55 + rand(-1, 0.5) * s * 0.13;
            const r = rand(0.06, 0.16) * s;
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, 'rgba(255,255,255,0.4)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, s, s);
        }
    });
    const cloudMaterial = new THREE.MeshBasicMaterial({
        map: cloudTexture, transparent: true, depthWrite: false, fog: false
    });
    const cloudGeometry = new THREE.PlaneGeometry(1, 1);
    const clouds = new THREE.InstancedMesh(cloudGeometry, cloudMaterial, 16);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < clouds.count; i++) {
        const a = (i / clouds.count) * Math.PI * 2 + rand(-0.15, 0.15);
        dummy.position.set(Math.cos(a) * 1150, rand(420, 800), Math.sin(a) * 1150);
        dummy.lookAt(0, 0, 0);
        const w = rand(350, 650);
        dummy.scale.set(w, w * 0.55, 1);
        dummy.updateMatrix();
        clouds.setMatrixAt(i, dummy.matrix);
    }
    clouds.frustumCulled = false;
    scene.add(clouds);
}

function addLights(scene) {
    scene.add(new THREE.HemisphereLight(0xdcecff, 0x7d8a55, 1.7));

    const sun = new THREE.DirectionalLight(0xfff0d0, 2.4);
    sun.position.set(18, 27, 15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 70 });
    sun.shadow.normalBias = 0.03;
    scene.add(sun);
}

function addGround(scene, speckle) {
    const geometry = new THREE.CircleGeometry(PLAIN_RADIUS + 5, 64).rotateX(-Math.PI / 2);
    const pos = geometry.attributes.position, uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 3, pos.getZ(i) / 3);
    const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({
        // Dessiné en premier sans profondeur : pas de scintillement avec les champs
        map: speckle, color: GRASS_COLOR, depthWrite: false
    }));
    ground.renderOrder = -2;
    ground.receiveShadow = true;
    scene.add(ground);
}

function addMountains(scene) {
    const ANGULAR = 220, RADIAL = 48;
    const positions = [], colors = [], indices = [];
    const grass = new THREE.Color(GRASS_COLOR).multiplyScalar(0.78);
    const forest = new THREE.Color(0x3f6134);
    const rock = new THREE.Color(0x7d7a76);
    const snow = new THREE.Color(0xf5f8fc);
    const c = new THREE.Color();
    const { smoothstep } = THREE.MathUtils;

    for (let j = 0; j <= RADIAL; j++) {
        const r = PLAIN_RADIUS + (MOUNTAIN_RADIUS - PLAIN_RADIUS) * Math.pow(j / RADIAL, 1.2);
        for (let i = 0; i < ANGULAR; i++) {
            const a = (i / ANGULAR) * Math.PI * 2;
            const x = Math.cos(a) * r, z = Math.sin(a) * r;
            const h = terrainHeight(x, z);
            const limit = h + (noise2(x / 22, z / 22) - 0.5) * 45;
            c.copy(grass)
                .lerp(forest, smoothstep(limit, 8, 35))
                .lerp(rock, smoothstep(limit, 70, 105))
                .lerp(snow, smoothstep(limit, 135, 160));
            positions.push(x, h, z);
            colors.push(c.r, c.g, c.b);
            if (j < RADIAL) {
                const i2 = (i + 1) % ANGULAR;
                const p = j * ANGULAR + i, q = j * ANGULAR + i2;
                indices.push(p, q, p + ANGULAR, q, q + ANGULAR, p + ANGULAR);
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    scene.add(new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({
        vertexColors: true, flatShading: true
    })));
}

function addFields(scene) {
    const palette = [0xd9b64e, 0xe6cf3a, 0x8a6240, 0x5f8f35, 0x9cb84a, 0xc9a24a];
    const cells = [];
    for (let i = -FIELD_RINGS; i <= FIELD_RINGS; i++) {
        for (let k = -FIELD_RINGS; k <= FIELD_RINGS; k++) {
            if (i === 0 && k === 0) continue;   // prairie centrale
            if (Math.hypot(i, k) * CELL + FIELD * 0.6 > PLAIN_RADIUS) continue;
            cells.push([i, k]);
        }
    }
    const geometry = new THREE.PlaneGeometry(FIELD, FIELD).rotateX(-Math.PI / 2);
    const fields = new THREE.InstancedMesh(
        geometry, new THREE.MeshLambertMaterial({ map: rowsTexture() }), cells.length);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    cells.forEach(([i, k], n) => {
        dummy.position.set(i * CELL, 0.01, k * CELL);
        dummy.rotation.y = rand() < 0.5 ? 0 : Math.PI / 2;
        dummy.updateMatrix();
        fields.setMatrixAt(n, dummy.matrix);
        // Le champ en face du joueur est le champ de blé en 3D
        const isWheat = i === 0 && k === -1;
        fields.setColorAt(n, color.set(isWheat ? 0xa8843a : palette[Math.floor(rand(0, palette.length))]));
    });
    fields.renderOrder = -1;
    fields.frustumCulled = false;
    scene.add(fields);
}

// Touffe de brins triangulaires, sombre à la base et claire à la pointe
function tuftGeometry(blades, height, width, spread, base, tip) {
    const positions = [], colors = [];
    const b = new THREE.Color(base), t = new THREE.Color(tip);
    for (let i = 0; i < blades; i++) {
        const a = (i / blades) * Math.PI * 2 + rand(0, 1);
        const cx = Math.cos(a) * spread * rand(0.3, 1), cz = Math.sin(a) * spread * rand(0.3, 1);
        const dx = Math.sin(a * 2.3) * width / 2, dz = Math.cos(a * 2.3) * width / 2;
        const h = height * rand(0.6, 1);
        positions.push(cx - dx, 0, cz - dz, cx + dx, 0, cz + dz, cx * 1.8, h, cz * 1.8);
        colors.push(b.r, b.g, b.b, b.r, b.g, b.b, t.r, t.g, t.b);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return geometry;
}

// Matériau végétal avec vent. followPlayer : les touffes se replient autour du
// joueur, ce qui donne une herbe « infinie » avec un nombre fixe d'instances.
function plantMaterial(uniforms, sway, followPlayer) {
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    material.customProgramCacheKey = () => `plant-${sway}-${followPlayer}`;
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                uniform float uTime;
                uniform vec2 uPlayer;`)
            .replace('#include <project_vertex>', `
                vec2 root = instanceMatrix[3].xz;
                vec3 local = mat3(instanceMatrix) * transformed;
                ${followPlayer ? `
                const float H = ${GRASS_HALF.toFixed(1)};
                root = uPlayer + mod(root - uPlayer + H, 2.0 * H) - H;
                float fade = 1.0 - smoothstep(H * 0.7, H, distance(root, uPlayer));
                // Pas d'herbe dans les champs, seulement prairie et bordures
                vec2 cell = floor(root / ${CELL.toFixed(1)} + 0.5);
                vec2 inCell = abs(root - cell * ${CELL.toFixed(1)});
                bool meadow = cell == vec2(0.0) || length(cell) > ${FIELD_RINGS.toFixed(1)} + 0.5;
                if (!meadow && max(inCell.x, inCell.y) < ${(FIELD / 2).toFixed(1)}) fade = 0.0;
                local *= fade;` : ''}
                float wind = sin(uTime * 1.6 + root.x * 0.35 + root.y * 0.22)
                           + 0.4 * sin(uTime * 3.7 + root.x * 1.3);
                local.xz += vec2(0.8, 0.5) * wind * local.y * ${sway.toFixed(3)};
                vec4 mvPosition = modelViewMatrix * vec4(root.x + local.x, local.y, root.y + local.z, 1.0);
                gl_Position = projectionMatrix * mvPosition;`);
    };
    return material;
}

function addPlants(scene, uniforms) {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const grass = new THREE.InstancedMesh(
        tuftGeometry(5, 0.2, 0.022, 0.07, 0x47702a, 0x9cc455),
        plantMaterial(uniforms, 0.12, true), GRASS_COUNT);
    for (let i = 0; i < GRASS_COUNT; i++) {
        dummy.position.set(rand(-GRASS_HALF, GRASS_HALF), 0, rand(-GRASS_HALF, GRASS_HALF));
        dummy.rotation.y = rand(0, Math.PI * 2);
        dummy.scale.setScalar(rand(0.6, 1.3));
        dummy.updateMatrix();
        grass.setMatrixAt(i, dummy.matrix);
        grass.setColorAt(i, color.setRGB(rand(0.8, 1.1), rand(0.85, 1.05), rand(0.7, 1)));
    }
    grass.frustumCulled = false;
    scene.add(grass);

    const wheat = new THREE.InstancedMesh(
        tuftGeometry(6, 0.95, 0.04, 0.16, 0x8f6f2c, 0xf0d070),
        plantMaterial(uniforms, 0.07, false), WHEAT_COUNT);
    for (let i = 0; i < WHEAT_COUNT; i++) {
        dummy.position.set(rand(-FIELD / 2, FIELD / 2), 0, -CELL + rand(-FIELD / 2, FIELD / 2));
        dummy.rotation.y = rand(0, Math.PI * 2);
        dummy.scale.setScalar(rand(0.8, 1.15));
        dummy.updateMatrix();
        wheat.setMatrixAt(i, dummy.matrix);
        const g = rand(0.85, 1.08);
        wheat.setColorAt(i, color.setRGB(g, g, g));
    }
    wheat.frustumCulled = false;
    scene.add(wheat);
}

function addTrees(scene) {
    const broadleaf = [], conifers = [];

    // Feuillus dans les bordures, entre les champs
    for (let n = 0; n < 130; n++) {
        const line = (Math.floor(rand(-FIELD_RINGS, FIELD_RINGS + 1)) + 0.5) * CELL;
        const along = rand(-135, 135);
        const [x, z] = rand() < 0.5 ? [line, along] : [along, line];
        if (Math.hypot(x, z) > PLAIN_RADIUS - 5) continue;
        if (Math.abs(x) < 9 && z < 0) continue;   // dégage la vue de départ
        broadleaf.push({ x, y: 0, z, s: rand(0.7, 1.3) });
    }
    // Sapins au pied des montagnes
    for (let n = 0; n < 900; n++) {
        const a = rand(0, Math.PI * 2), r = rand(PLAIN_RADIUS + 5, 380);
        const x = Math.cos(a) * r, z = Math.sin(a) * r, y = terrainHeight(x, z);
        if (y > 80 || noise2(x / 35, z / 35) < 0.42) continue;
        conifers.push({ x, y: y - 1, z, s: rand(0.8, 1.7) });
    }

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const addInstances = (geometry, hex, list, vary) => {
        const mesh = new THREE.InstancedMesh(
            geometry, new THREE.MeshLambertMaterial({ flatShading: true }), list.length);
        list.forEach((t, i) => {
            dummy.position.set(t.x, t.y, t.z);
            dummy.rotation.y = i * 2.4;
            dummy.scale.setScalar(t.s);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
            mesh.setColorAt(i, color.set(hex).multiplyScalar(1 + vary * (hash2(i, 7) - 0.5)));
        });
        mesh.frustumCulled = false;
        scene.add(mesh);
        return mesh;
    };

    const crown = new THREE.IcosahedronGeometry(2.3, 2);
    const p = crown.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const k = 0.8 + 0.4 * noise2(x * 1.1 + y * 0.7 + 20, z * 1.1 - y * 0.6 + 20);
        p.setXYZ(i, x * k, y * k * 1.1 + 4, z * k);
    }
    return [
        [
            addInstances(crown, 0x5d8a38, broadleaf, 0.5),
            addInstances(new THREE.CylinderGeometry(0.16, 0.28, 3, 6).translate(0, 1.5, 0), 0x6b4d33, broadleaf, 0.2)
        ],
        [addInstances(new THREE.ConeGeometry(2.2, 10, 7).translate(0, 5.5, 0), 0x33572f, conifers, 0.5)]
    ];
}

/**
 * Ajoute le paysage à la scène. Renvoie { trees, update(temps en s, position du joueur) },
 * où trees liste les essences d'arbres, chacune une liste d'InstancedMesh.
 */
export function createLandscape(scene) {
    const uniforms = { uTime: { value: 0 }, uPlayer: { value: new THREE.Vector2() } };
    addSky(scene);
    addLights(scene);
    addGround(scene, speckleTexture());
    addMountains(scene);
    addFields(scene);
    const trees = addTrees(scene);
    addPlants(scene, uniforms);

    return {
        trees,
        update(time, playerPosition) {
            uniforms.uTime.value = time;
            uniforms.uPlayer.value.set(playerPosition.x, playerPosition.z);
        }
    };
}

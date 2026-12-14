// Personnages de la scène : ceux du site, libres de droits (xr/characters/), et des
// modèles personnels visibles uniquement sur le serveur de développement. Ceux-ci
// vivent dans xr/local/ (exclu de git, car non redistribuables) et sont décrits par
// xr/local/models.json :
//   [{ "file": "perso/perso.pmx" },
//    { "file": "autre.glb", "position": [2, 0, -1], "rotation": 90, "scale": 1 },
//    { "name": "Diluc", "outfits": [{ "label": "Tenue d'origine", "file": "a.pmx" },
//                                   { "label": "Costume", "file": "b.pmx", "scale": 0.08 }] }]
// Sans position, le modèle prend place dans les cercles autour du centre.
// rotation est en degrés.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRestingMesh } from './character-rig.js';
import { loadClothPhysics } from './cloth-physics.js';

const PUBLIC_CHARACTERS = [{ name: 'Vita', file: 'characters/vita.vrm' }];
const ALONE_POSITION = [0, 0, -3];       // m, sans les modèles personnels
const FOLDER = 'local/';
// Le serveur de développement : ce PC, ou son adresse sur le réseau privé (casque)
const DEV_HOST = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;
const HEADSET_LIMIT = 15;    // la mémoire d'un casque autonome ne suffit pas pour tous
const MMD_SCALE = 0.08;      // 1 unité MMD ≈ 8 cm
const FIRST_RADIUS = 6;      // rayon du premier cercle (m)
const RING_GAP = 2.5;        // distance entre deux cercles
const SPACING = 1.35;        // distance minimale entre deux voisins
const PARALLEL_LOADS = 4;
const EMISSIVE = 0.25;

// Réglages MMD prévus pour un autre éclairage que notre plein soleil
function adaptToSunlight(material) {
    // L'auto-éclairage délave les couleurs
    material.emissive.multiplyScalar(EMISSIVE);
    // Certains modèles grisent leurs textures pour compenser cet auto-éclairage
    const { r, g, b } = material.color;
    if (material.map && r === g && g === b && r > 0.45) material.color.set(0xffffff);
}

async function loadModel(url) {
    if (/\.pm[dx]$/i.test(url)) {
        // Chargé à la demande : inutile sur le site public
        const { MMDLoader } = await import('three/addons/loaders/MMDLoader.js');
        // Certaines textures ont un % ou un # dans leur nom de fichier
        const manager = new THREE.LoadingManager();
        manager.setURLModifier((u) => (
            u.startsWith(FOLDER) ? u.replace(/%/g, '%25').replace(/#/g, '%23') : u));
        const skinned = await new MMDLoader(manager).loadAsync(url);
        [skinned.material].flat().forEach(adaptToSunlight);
        return { object: createRestingMesh(skinned), defaultScale: MMD_SCALE };
    }
    if (/\.vrm$/i.test(url)) {
        const { vrmPlugin, createVrmCharacter } = await import('./vrm-character.js');
        const loader = new GLTFLoader().register(vrmPlugin);
        return { object: createVrmCharacter(await loader.loadAsync(url)), defaultScale: 1 };
    }
    const gltf = await new GLTFLoader().loadAsync(url);
    return { object: gltf.scene, defaultScale: 1 };
}

// Répartit count places sur des cercles concentriques, tournées vers le centre
function circlePlaces(count) {
    // Juste assez de cercles, puis remplissage proportionnel à leur rayon
    const radii = [];
    let total = 0;
    while (total * 2 * Math.PI < count * SPACING) {
        radii.push(FIRST_RADIUS + radii.length * RING_GAP);
        total += radii.at(-1);
    }
    const places = [];
    let cumulated = 0;
    radii.forEach((radius, ring) => {
        cumulated += radius;
        const n = Math.round((count * cumulated) / total) - places.length;
        for (let i = 0; i < n; i++) {
            // Un demi-pas de décalage un cercle sur deux, pour voir entre les rangs
            const a = ((i + (ring % 2) / 2) / n) * 2 * Math.PI;
            places.push({
                position: [Math.sin(a) * radius, 0, -Math.cos(a) * radius],
                rotation: -THREE.MathUtils.radToDeg(a)
            });
        }
    });
    return places;
}

// Un personnage : un groupe fixe dans la scène, dont on peut changer la tenue
async function createCharacter({ name = '', outfits, position, rotation }, prepare) {
    const meshes = [];
    const load = async (i) => {
        if (meshes[i]) return meshes[i];
        const { object, defaultScale } = await loadModel(outfits[i].file);
        object.scale.setScalar(outfits[i].scale ?? defaultScale);
        prepare(object);
        return (meshes[i] = object);
    };
    const group = new THREE.Group();
    group.position.fromArray(position);
    group.rotation.y = THREE.MathUtils.degToRad(rotation);

    const character = {
        name, outfits, group, current: 0, mesh: await load(0),
        async wear(i) {
            const mesh = await load(i);
            character.mesh.userData.animator?.stop();
            group.remove(character.mesh);
            group.add(mesh);
            character.mesh = mesh;
            character.current = i;
        }
    };
    group.add(character.mesh);
    return character;
}

// ?personnages=30 dans l'adresse règle le nombre ; ils sont pris dans toute la liste
function limitCount(entries) {
    const asked = parseInt(new URLSearchParams(location.search).get('personnages'), 10);
    const fallback = /OculusBrowser|Quest/i.test(navigator.userAgent) ? HEADSET_LIMIT : entries.length;
    const count = Math.min(entries.length, asked > 0 ? asked : fallback);
    return Array.from({ length: count }, (_, i) => entries[Math.floor((i * entries.length) / count)]);
}

async function localEntries() {
    if (!DEV_HOST.test(location.hostname)) return [];
    const response = await fetch(FOLDER + 'models.json', { cache: 'no-store' });
    if (!response.ok) return [];
    return limitCount(await response.json()).map(({ file, scale, outfits, ...entry }) => ({
        ...entry,
        outfits: (outfits ?? [{ label: '', file, scale }]).map((outfit) => ({ ...outfit, file: FOLDER + outfit.file }))
    }));
}

/** Charge les personnages et appelle onCharacter(character) pour chacun. */
export async function loadCharacters({ prepare, onCharacter }) {
    const locals = await localEntries();
    const entries = [...PUBLIC_CHARACTERS, ...locals];
    if (locals.length) await loadClothPhysics();      // le premier personnage éveillé en a besoin
    else entries[0] = { position: ALONE_POSITION, ...entries[0] };
    const places = circlePlaces(entries.filter((entry) => !entry.position).length);
    const queue = entries.map((entry) => ({
        rotation: 0,
        outfits: [{ label: '', file: entry.file, scale: entry.scale }],
        ...(entry.position ? {} : places.shift()),
        ...entry
    }));

    const worker = async () => {
        while (queue.length) {
            const entry = queue.shift();
            try {
                onCharacter(await createCharacter(entry, prepare));
            } catch (error) {
                console.error(`Erreur chargement personnage ${entry.outfits[0].file} :`, error);
            }
        }
    };
    await Promise.all(Array.from({ length: PARALLEL_LOADS }, worker));
}

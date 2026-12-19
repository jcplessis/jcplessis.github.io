// Personnages de la scène : ceux du site, libres de droits (xr/characters/), et des
// modèles personnels visibles uniquement sur le serveur de développement. Ceux-ci
// vivent dans xr/local/ (exclu de git, car non redistribuables) et sont décrits par
// xr/local/models.json :
//   [{ "file": "perso/perso.pmx" },
//    { "file": "autre.glb", "position": [2, 0, -1], "rotation": 90, "scale": 1 },
//    { "name": "Diluc", "outfits": [{ "label": "Tenue d'origine", "file": "a.pmx" },
//                                   { "label": "Costume", "file": "b.pmx", "scale": 0.08 }] }]
// Sans position, le modèle prend place dans les cercles autour du centre.
// rotation est en degrés. Chaque tenue peut aussi avoir hover, hauteur (m) à laquelle le
// personnage flotte, dangle, pour laisser pendre ses jambes (Paimon), et drape, pour
// coucher une traîne sur le sol (voir drape.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRestingMesh } from './character-rig.js';
import { loadClothPhysics } from './cloth-physics.js';

const PUBLIC_CHARACTERS = [{ name: 'Vita', file: 'characters/vita.vrm' }];
const ALONE_POSITION = [0, 0, -3];       // m, sans les modèles personnels
const FOLDER = 'local/';
// Le serveur de développement : ce PC, ou son adresse sur le réseau privé (casque)
const DEV_HOST = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;
const STORAGE_KEY = 'xr-characters';     // noms des personnages choisis
const DEFAULT_COUNT = 10;    // tirés au hasard, sans choix enregistré
const MMD_SCALE = 0.08;      // 1 unité MMD ≈ 8 cm
const FIRST_RADIUS = 6;      // rayon du premier cercle (m)
const RING_GAP = 2.5;        // distance entre deux cercles
const SPACING = 1.35;        // distance minimale entre deux voisins
const PARALLEL_LOADS = 4;
const BOB_HEIGHT = 0.04;     // m, balancement vertical d'un personnage qui flotte
const BOB_SPEED = 1.8;       // rad/s
const EMISSIVE = 0.25;

// Réglages MMD prévus pour un autre éclairage que notre plein soleil
function adaptToSunlight(material) {
    // L'auto-éclairage délave les couleurs
    material.emissive.multiplyScalar(EMISSIVE);
    // Certains modèles grisent leurs textures pour compenser cet auto-éclairage
    const { r, g, b } = material.color;
    if (material.map && r === g && g === b && r > 0.45) material.color.set(0xffffff);
}

let physics = null;

async function loadModel(url, options) {
    if (/\.pm[dx]$/i.test(url)) {
        // Chargé à la demande : inutile sur le site public
        physics ??= loadClothPhysics();      // le premier personnage éveillé en a besoin
        await physics;
        const { MMDLoader } = await import('three/addons/loaders/MMDLoader.js');
        // Certaines textures ont un % ou un # dans leur nom de fichier
        const manager = new THREE.LoadingManager();
        manager.setURLModifier((u) => (
            u.startsWith(FOLDER) ? u.replace(/%/g, '%25').replace(/#/g, '%23') : u));
        const skinned = await new MMDLoader(manager).loadAsync(url);
        [skinned.material].flat().forEach(adaptToSunlight);
        return { object: createRestingMesh(skinned, options), defaultScale: MMD_SCALE };
    }
    if (/\.vrm$/i.test(url)) {
        const { vrmPlugin, createVrmCharacter } = await import('./vrm-character.js');
        const loader = new GLTFLoader().register(vrmPlugin);
        return { object: createVrmCharacter(await loader.loadAsync(url)), defaultScale: 1 };
    }
    const gltf = await new GLTFLoader().loadAsync(url);
    return { object: gltf.scene, defaultScale: 1 };
}

function disposeObject(object) {
    object.userData.animator?.stop();
    for (const root of [object, object.userData.articulated]) {
        root?.traverse((child) => {
            child.geometry?.dispose();
            child.skeleton?.dispose();
            for (const material of [child.material ?? []].flat()) {
                const uniforms = Object.values(material.uniforms ?? {}).map((uniform) => uniform?.value);
                for (const value of [...Object.values(material), ...uniforms]) {
                    if (!value?.isTexture) continue;
                    value.dispose();
                    value.source.data?.close?.();     // ImageBitmap
                }
                material.dispose();
            }
        });
    }
}

// Place numéro index, sur des cercles concentriques tournés vers le centre. Chaque
// cercle se remplit en partant de devant, alternativement à droite et à gauche.
function circlePlace(index) {
    let ring = 0, radius, size;
    for (;; ring++) {
        radius = FIRST_RADIUS + ring * RING_GAP;
        size = Math.floor((2 * Math.PI * radius) / SPACING);
        if (index < size) break;
        index -= size;
    }
    const step = Math.ceil(index / 2) * (index % 2 ? 1 : -1);
    // Un demi-pas de décalage un cercle sur deux, pour voir entre les rangs
    const a = ((step + (ring % 2) / 2) / size) * 2 * Math.PI;
    return {
        position: [Math.sin(a) * radius, 0, -Math.cos(a) * radius],
        rotation: -THREE.MathUtils.radToDeg(a)
    };
}

// Un personnage : un groupe fixe dans la scène, dont on peut changer la tenue
async function createCharacter({ name = '', outfits, position, rotation }, prepare) {
    const meshes = [];
    let disposed = false;
    const load = async (i) => {
        if (meshes[i]) return meshes[i];
        const { object, defaultScale } = await loadModel(outfits[i].file, {
            dangling: outfits[i].dangle, draped: outfits[i].drape
        });
        if (disposed) {
            disposeObject(object);
            throw new Error('personnage retiré pendant le chargement');
        }
        object.scale.setScalar(outfits[i].scale ?? defaultScale);
        prepare(object);
        return (meshes[i] = object);
    };
    const group = new THREE.Group();
    group.position.fromArray(position);
    group.rotation.y = THREE.MathUtils.degToRad(rotation);

    const character = {
        name, outfits, group, current: 0, mesh: await load(0),
        /** Fait monter et descendre lentement celui qui flotte. */
        bob(time) {
            const { hover } = outfits[character.current];
            group.position.y = position[1] + (hover ? hover + BOB_HEIGHT * Math.sin(time * BOB_SPEED) : 0);
        },
        async wear(i) {
            const mesh = await load(i);
            character.mesh.userData.animator?.stop();
            group.remove(character.mesh);
            group.add(mesh);
            character.mesh = mesh;
            character.current = i;
            character.bob(0);
        },
        /** Libère la mémoire de toutes ses tenues. */
        dispose() {
            disposed = true;
            meshes.forEach(disposeObject);
        }
    };
    group.add(character.mesh);
    character.bob(0);
    return character;
}

async function localEntries() {
    if (!DEV_HOST.test(location.hostname)) return [];
    const response = await fetch(FOLDER + 'models.json', { cache: 'no-store' });
    if (!response.ok) return [];
    return (await response.json()).map(({ file, scale, hover, dangle, drape, outfits, ...model }) => ({
        ...model,
        outfits: (outfits ?? [{ label: '', file, scale, hover, dangle, drape }]).map((outfit) => ({ ...outfit, file: FOLDER + outfit.file }))
    }));
}

function readChoice() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? [];
    } catch {
        return [];
    }
}

function shuffled(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

/**
 * Tous les personnages disponibles, dont certains sont présents dans la scène :
 * ceux choisis à la visite précédente, sinon une dizaine au hasard.
 * ?personnages=30 dans l'adresse en tire 30 au hasard, quel que soit ce choix.
 * onAdd(character) et onRemove(character) : il entre dans la scène ou la quitte.
 *
 * Renvoie { entries, count, toggle(entry), shuffle(), clear(), subscribe(listener) },
 * où entry = { name, state } avec state : 'off', 'loading', 'on' ou 'failed'.
 */
export async function createRoster({ prepare, onAdd, onRemove }) {
    const locals = await localEntries();
    const publics = PUBLIC_CHARACTERS.map(({ file, ...model }) => ({ ...model, outfits: [{ label: '', file }] }));
    const alone = !locals.length;
    if (alone) publics[0].position = ALONE_POSITION;
    const entries = [...publics, ...locals]
        .map((model) => ({ name: model.name, model, state: 'off', slot: -1, character: null }))
        .sort((a, b) => a.name.localeCompare(b.name));

    const listeners = new Set();
    const queue = [];
    let loading = 0;

    const isWanted = ({ state }) => state === 'on' || state === 'loading';
    const notify = () => listeners.forEach((listener) => listener());
    const save = () => {
        if (alone) return;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.filter(isWanted).map(({ name }) => name)));
        } catch { /* stockage indisponible : le choix ne sera pas retenu */ }
    };

    async function load(entry) {
        const { slot } = entry;
        try {
            const character = await createCharacter({ rotation: 0, ...circlePlace(slot), ...entry.model }, prepare);
            // Retiré, voire remis ailleurs, pendant le chargement
            if (entry.state !== 'loading' || entry.slot !== slot || entry.character) {
                character.dispose();
                return;
            }
            entry.character = character;
            entry.state = 'on';
            onAdd(character);
        } catch (error) {
            console.error(`Erreur chargement personnage ${entry.name} :`, error);
            if (entry.state === 'loading') entry.state = 'failed';
        }
        notify();
    }

    function pump() {
        while (loading < PARALLEL_LOADS && queue.length) {
            const entry = queue.shift();
            if (entry.state !== 'loading') continue;
            loading++;
            load(entry).finally(() => {
                loading--;
                pump();
            });
        }
    }

    function add(entry) {
        if (isWanted(entry)) return;
        const taken = new Set(entries.filter(isWanted).map(({ slot }) => slot));
        entry.slot = 0;
        while (taken.has(entry.slot)) entry.slot++;
        entry.state = 'loading';
        if (!queue.includes(entry)) queue.push(entry);
    }

    function remove(entry) {
        entry.state = 'off';
        const { character } = entry;
        if (!character) return;
        entry.character = null;
        onRemove(character);
        character.dispose();
    }

    const change = (action) => {
        action();
        pump();
        save();
        notify();
    };
    const draw = (count) => {
        entries.forEach(remove);
        // Les personnages du site sont toujours du tirage
        const isPublic = ({ model }) => publics.includes(model);
        const others = shuffled(entries.filter((entry) => !isPublic(entry)));
        [...entries.filter(isPublic), ...others].slice(0, count).forEach(add);
    };

    const asked = parseInt(new URLSearchParams(location.search).get('personnages'), 10);
    const names = new Set(readChoice());
    const chosen = entries.filter(({ name }) => names.has(name));
    change(() => {
        if (asked > 0 || !chosen.length) draw(asked > 0 ? asked : DEFAULT_COUNT);
        else chosen.forEach(add);
    });

    return {
        entries,
        /** Nombre de personnages présents ou en train d'arriver. */
        get count() { return entries.filter(isWanted).length; },
        toggle: (entry) => change(() => (isWanted(entry) ? remove(entry) : add(entry))),
        shuffle: () => change(() => draw(DEFAULT_COUNT)),
        clear: () => change(() => entries.forEach(remove)),
        subscribe: (listener) => { listeners.add(listener); }
    };
}

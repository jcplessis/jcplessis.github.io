// Menus des personnages, dans un panneau 3D commun au PC et à la VR : costumes
// (un repère flotte au-dessus des personnages qui en ont plusieurs), animations et poses.
// En VR, il sert aussi à choisir les personnages présents (sur PC : character-picker.js).
import * as THREE from 'three';
import { ANIMATIONS } from './character-animations.js';
import { POSES } from './character-poses.js';

const GOLD = '#ffd166';
const PANEL_WIDTH = 512;                 // pixels du canvas, avec une colonne
const COLUMN_WIDTH = 300;                // avec plusieurs
const ROSTER_COLUMNS = 4;
const ROSTER_ROWS = 8;                   // par page
const ROSTER_SIZE = 0.85;
const POSES_SIZE = 0.75;
const TITLE_HEIGHT = 92;
const ROW_HEIGHT = 84;
const PANEL_DISTANCE = 1.6;              // m, au plus
const PANEL_SIZE = 0.5;                  // largeur en m, par mètre de distance

function canvasTexture(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return { ctx: canvas.getContext('2d'), texture };
}

// Cintre doré dans une pastille sombre
function markerMaterial() {
    const { ctx, texture } = canvasTexture(128, 128);
    ctx.fillStyle = 'rgba(20, 24, 40, 0.85)';
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 7;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(64, 40, 10, Math.PI, Math.PI * 2.5);
    ctx.lineTo(64, 60);
    ctx.lineTo(98, 84);
    ctx.lineTo(30, 84);
    ctx.lineTo(64, 60);
    ctx.stroke();
    return new THREE.SpriteMaterial({ map: texture, fog: false });
}

/**
 * onChange() : un costume a changé.
 * onPlay(character, name) : une animation a été choisie.
 * onPose(character, name) : une pose fixe a été choisie, ou le repos (null).
 * onRemoveMode() : le mode suppression est demandé. onExit() : quitter la VR.
 * onRefresh() : recharger la page.
 */
export function createCharacterMenu({ scene, camera, onChange, onPlay, onPose, onRemoveMode, onExit, onRefresh }) {
    const characters = [];
    const markers = markerMaterial();
    const raycaster = new THREE.Raycaster();
    let open = null;                     // { content, mesh, ctx, texture, hovered, loading, drawn }

    function add(character) {
        characters.push(character);
        character.group.userData.character = character;
        if (character.outfits.length < 2) return;
        character.marker = new THREE.Sprite(markers);
        character.marker.scale.setScalar(0.2);
        character.group.add(character.marker);
        placeMarker(character);
    }

    function remove(character) {
        characters.splice(characters.indexOf(character), 1);
        if (open?.content.character === character) close();
    }

    function placeMarker({ marker, mesh }) {
        mesh.geometry.computeBoundingBox();
        marker.position.y = mesh.geometry.boundingBox.max.y * mesh.scale.y + 0.2;
    }

    // Contenu d'un menu : { title, items(), choose(i) }, et selon les cas character,
    // columns, size, aside (placé sur le côté), drop (abaissé, en m) et onClose(). Un élément : { label, selected, action } ; action = bouton.
    function costumeMenu(character) {
        return {
            character,
            title: () => character.name,
            items: () => character.outfits.map(({ label }, i) => ({ label, selected: i === character.current })),
            async choose(i) {
                if (i === character.current) return;
                const posture = character.mesh.userData.animator?.posture;
                await character.wear(i);
                if (posture !== undefined) onPose(character, posture);
                placeMarker(character);
                onChange();
            }
        };
    }

    function animationMenu(character) {
        const names = Object.keys(ANIMATIONS);
        const playing = () => character.mesh.userData.animator.playing;
        return {
            character,
            title: () => character.name,
            items: () => names.map((name) => ({ label: ANIMATIONS[name].label, selected: name === playing() })),
            choose(i) {
                if (names[i] !== playing()) onPlay(character, names[i]);
            }
        };
    }

    function poseMenu(character) {
        const names = [null, ...Object.keys(POSES)];
        const { animator } = character.mesh.userData;
        return {
            character,
            columns: 3,
            size: POSES_SIZE,
            title: () => character.name,
            items: () => names.map((name) => ({
                label: name ? POSES[name].label : 'Au repos', selected: name === animator.posture
            })),
            choose(i) { onPose(character, names[i]); }
        };
    }

    // Tous les menus d'un personnage, pour les mains nues, qui n'ont pas de boutons
    function fullMenu(character) {
        const actions = [];
        if (character.mesh.userData.animator) {
            actions.push(
                { label: 'Animation au hasard', run: () => onPlay(character) },
                { label: 'Animations  ▶', run: () => show(animationMenu(character)) },
                { label: 'Poses  ▶', run: () => show(poseMenu(character)) });
        }
        if (character.outfits.length > 1) {
            actions.push({ label: 'Costumes  ▶', run: () => show(costumeMenu(character)) });
        }
        actions.push({ label: 'Supprimer…', run: onRemoveMode });
        return {
            character,
            title: () => character.name,
            items: () => actions.map(({ label }) => ({ label, action: true })),
            choose(i) { actions[i].run(); }
        };
    }

    let rosterPage = 0;
    function rosterMenu(roster) {
        const perPage = ROSTER_COLUMNS * ROSTER_ROWS;
        const pages = Math.ceil(roster.entries.length / perPage);
        const visible = () => roster.entries.slice(rosterPage * perPage, (rosterPage + 1) * perPage);
        const turn = (by) => { rosterPage = (rosterPage + by + pages) % pages; };
        const actions = [
            { label: '◀  Précédents', run: () => turn(-1) },
            { label: 'Suivants  ▶', run: () => turn(1) },
            { label: '10 au hasard', run: roster.shuffle },
            { label: 'Tout retirer', run: roster.clear },
            { label: 'Supprimer…', run: onRemoveMode },
            { label: 'Rafraîchir la page', run: onRefresh }
        ];
        return {
            columns: ROSTER_COLUMNS,
            size: ROSTER_SIZE,
            title: () => `Personnages : ${roster.count} sur ${roster.entries.length}  —  page ${rosterPage + 1}/${pages}`,
            items() {
                const items = visible().map(({ name, state }) => ({
                    label: { loading: `${name}…`, failed: `${name} (échec)` }[state] ?? name,
                    selected: state === 'on' || state === 'loading'
                }));
                while (items.length < perPage) items.push(null);
                return [...items, ...actions.map(({ label }) => ({ label, action: true }))];
            },
            choose(i) {
                if (i >= perPage) actions[i - perPage].run();
                else roster.toggle(visible()[i]);
            }
        };
    }

    // Menu général, pour les mains nues. roster : null s'il n'y a pas de choix à faire
    function mainMenu(roster) {
        const actions = [
            ...(roster ? [{ label: 'Personnages  ▶', run: () => show(rosterMenu(roster)) }] : []),
            { label: 'Supprimer…', run: onRemoveMode },
            { label: 'Rafraîchir la page', run: onRefresh },
            { label: 'Quitter la VR', run: onExit },
            { label: 'Fermer ce menu', run: close }
        ];
        return {
            title: () => 'Menu',
            items: () => actions.map(({ label }) => ({ label, action: true })),
            choose(i) { actions[i].run(); }
        };
    }

    const signature = ({ title, items }) => JSON.stringify([title(), items()]);

    function draw() {
        const { ctx, texture, content, hovered, loading } = open;
        open.drawn = signature(content);
        const { width, height } = ctx.canvas;
        const columns = content.columns ?? 1;
        const cell = (width - 24) / columns;
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = 'rgba(20, 24, 40, 0.94)';
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(3, 3, width - 6, height - 6, 24);
        ctx.fill();
        ctx.stroke();
        ctx.textBaseline = 'middle';
        ctx.fillStyle = GOLD;
        ctx.font = 'bold 40px "Segoe UI", sans-serif';
        ctx.fillText(content.title(), 32, TITLE_HEIGHT / 2 + 4, width - 64);
        ctx.font = '31px "Segoe UI", sans-serif';
        content.items().forEach((item, i) => {
            if (!item) return;
            const x = 12 + (i % columns) * cell;
            const y = TITLE_HEIGHT + Math.floor(i / columns) * ROW_HEIGHT;
            if (i === hovered || item.action) {
                ctx.fillStyle = `rgba(255, 209, 102, ${i === hovered ? 0.25 : 0.1})`;
                ctx.fillRect(x + (item.action ? 4 : 0), y, cell - (item.action ? 8 : 0), ROW_HEIGHT - 6);
            }
            ctx.fillStyle = item.selected || item.action ? GOLD : '#ffffff';
            const text = i === loading ? 'Chargement…' : item.label;
            const bullet = item.action ? '' : `${item.selected ? '●' : '○'}  `;
            ctx.fillText(bullet + text, x + 20, y + ROW_HEIGHT / 2 - 3, cell - 40);
        });
        texture.needsUpdate = true;
    }

    /** Ouvre un panneau, à la place de celui qui est ouvert. */
    function show(content) {
        close();
        const { character, aside = !!character, drop = 0, columns = 1, size = PANEL_SIZE } = content;
        const width = columns > 1 ? columns * COLUMN_WIDTH : PANEL_WIDTH;
        const height = TITLE_HEIGHT + Math.ceil(content.items().length / columns) * ROW_HEIGHT + 12;
        const { ctx, texture } = canvasTexture(width, height);
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(1, height / width),
            new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, fog: false }));
        mesh.renderOrder = 100;

        const eye = camera.getWorldPosition(new THREE.Vector3());
        const toward = new THREE.Vector3();
        let distance = PANEL_DISTANCE;
        if (character) {
            character.group.getWorldPosition(toward).sub(eye).setY(0);
            distance = Math.min(toward.length() * 0.8, PANEL_DISTANCE);
        } else {
            camera.getWorldDirection(toward).setY(0);
        }
        toward.normalize();
        mesh.position.copy(eye).addScaledVector(toward, distance);
        if (aside) {
            // Devant le joueur, décalé à droite pour ne pas cacher ce qu'il regarde
            const right = new THREE.Vector3().crossVectors(toward, new THREE.Vector3(0, 1, 0));
            mesh.position.addScaledVector(right, distance * Math.max(0.42, size / 2 + 0.12));
        }
        mesh.position.y -= drop;
        mesh.lookAt(eye);
        mesh.scale.setScalar(distance * size);
        mesh.updateMatrixWorld();
        scene.add(mesh);
        open = { content, mesh, ctx, texture, hovered: -1, loading: -1, drawn: '' };
        draw();
    }

    function close() {
        if (!open) return;
        const { onClose } = open.content;
        scene.remove(open.mesh);
        open.mesh.geometry.dispose();
        open.mesh.material.dispose();
        open.texture.dispose();
        open = null;
        onClose?.();
    }

    // Numéro de l'élément visé, -1 sur le reste du panneau, null en dehors
    function itemAt(ray) {
        if (!open) return null;
        raycaster.ray.copy(ray);
        const hit = raycaster.intersectObject(open.mesh)[0];
        if (!hit) return null;
        const { width, height } = open.ctx.canvas;
        const { columns = 1 } = open.content;
        const row = Math.floor(((1 - hit.uv.y) * height - TITLE_HEIGHT) / ROW_HEIGHT);
        const column = Math.floor(((hit.uv.x * width - 12) / (width - 24)) * columns);
        if (row < 0 || column < 0 || column >= columns) return -1;
        const i = row * columns + column;
        return open.content.items()[i] ? i : -1;
    }

    /** Personnage visé (par son corps ou son repère), ou null. */
    function characterAt(ray) {
        raycaster.ray.copy(ray);
        raycaster.camera = camera;       // requis pour viser les repères (sprites)
        const targets = characters.flatMap(({ mesh, marker }) => (marker?.visible ? [mesh, marker] : [mesh]));
        const hit = raycaster.intersectObjects(targets, false)[0];
        return hit?.object.parent.userData.character ?? null;
    }

    async function choose(i) {
        const menu = open;
        const { content } = menu;
        if (i < 0 || menu.loading >= 0) return;
        try {
            const pending = content.choose(i);
            if (pending) {
                menu.loading = i;
                draw();
                await pending;
            }
        } catch (error) {
            console.error(`Erreur dans le menu « ${content.title()} » :`, error);
        }
        menu.loading = -1;
        if (open === menu) draw();
    }

    /** Clic gauche ou gâchette droite. Renvoie true si le panneau a utilisé le clic. */
    function select(ray) {
        if (!open) return false;
        const i = itemAt(ray);
        if (i === null) close();
        else choose(i);
        return true;
    }

    // Ouvre un menu pour le personnage visé, ou valide si le panneau est visé
    function toggle(ray, isAvailable, createContent) {
        if (itemAt(ray) !== null) {
            select(ray);
            return;
        }
        const character = characterAt(ray);
        if (character && isAvailable(character)) show(createContent(character));
        else close();
    }

    /** Clic droit ou gâchette gauche. */
    function costumes(ray) {
        toggle(ray, ({ outfits }) => outfits.length > 1, costumeMenu);
    }

    /** Clic molette ou bouton de préhension. */
    function animations(ray) {
        toggle(ray, ({ mesh }) => !!mesh.userData.animator, animationMenu);
    }

    /** Ouvre le menu qui mène à tous les autres. */
    function everything(character) {
        show(fullMenu(character));
    }

    const isAimed = (ray) => itemAt(ray) !== null;

    /** Touche O, bouton Y ou B. */
    function poses(ray) {
        toggle(ray, ({ mesh }) => !!mesh.userData.animator, poseMenu);
    }

    /** Bouton X ou A : ouvre ou ferme la liste des personnages. */
    function toggleRoster(roster) {
        if (open && !open.content.character) close();
        else show(rosterMenu(roster));
    }

    /** Pastille du poignet ou geste « menu » : ouvre ou ferme le menu général. */
    function toggleMain(roster) {
        if (open && !open.content.character) close();
        else show(mainMenu(roster));
    }

    /** À appeler à chaque image avec les rayons de pointage actifs. */
    function update(rays) {
        if (!open) return;
        const hovered = rays.map(itemAt).find((i) => i !== null) ?? -1;
        if (hovered === open.hovered && open.drawn === signature(open.content)) return;
        open.hovered = hovered;
        draw();
    }

    function setMarkersVisible(visible) {
        for (const { marker } of characters) if (marker) marker.visible = visible;
        if (!visible) close();
    }

    return { add, remove, characterAt, select, costumes, animations, poses, everything, isAimed, show, toggleRoster, toggleMain, close, update, setMarkersVisible };
}

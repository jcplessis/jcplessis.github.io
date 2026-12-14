// Menus des personnages, dans un panneau 3D commun au PC et à la VR : costumes
// (un repère flotte au-dessus des personnages qui en ont plusieurs) et animations.
import * as THREE from 'three';
import { ANIMATIONS } from './character-animations.js';

const GOLD = '#ffd166';
const PANEL_WIDTH = 512;                 // pixels du canvas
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
 */
export function createCharacterMenu({ scene, camera, onChange, onPlay }) {
    const characters = [];
    const markers = markerMaterial();
    const raycaster = new THREE.Raycaster();
    let open = null;                     // { content, mesh, ctx, texture, hovered, loading, selected }

    function add(character) {
        characters.push(character);
        character.group.userData.character = character;
        if (character.outfits.length < 2) return;
        character.marker = new THREE.Sprite(markers);
        character.marker.scale.setScalar(0.2);
        character.group.add(character.marker);
        placeMarker(character);
    }

    function placeMarker({ marker, mesh }) {
        mesh.geometry.computeBoundingBox();
        marker.position.y = mesh.geometry.boundingBox.max.y * mesh.scale.y + 0.2;
    }

    // Contenu d'un menu : { character, labels, selected(), choose(row) }
    function costumeMenu(character) {
        return {
            character,
            labels: character.outfits.map(({ label }) => label),
            selected: () => character.current,
            async choose(row) {
                await character.wear(row);
                placeMarker(character);
                onChange();
            }
        };
    }

    function animationMenu(character) {
        const names = Object.keys(ANIMATIONS);
        return {
            character,
            labels: names.map((name) => ANIMATIONS[name].label),
            selected: () => names.indexOf(character.mesh.userData.animator.playing),
            choose: (row) => onPlay(character, names[row])
        };
    }

    function draw() {
        const { ctx, texture, content, hovered, loading } = open;
        const { character, labels } = content;
        open.selected = content.selected();
        const { width, height } = ctx.canvas;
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
        ctx.fillText(character.name, 32, TITLE_HEIGHT / 2 + 4, width - 64);
        labels.forEach((label, i) => {
            const y = TITLE_HEIGHT + i * ROW_HEIGHT;
            if (i === hovered) {
                ctx.fillStyle = 'rgba(255, 209, 102, 0.25)';
                ctx.fillRect(12, y, width - 24, ROW_HEIGHT - 6);
            }
            const selected = i === open.selected;
            ctx.fillStyle = selected ? GOLD : '#ffffff';
            ctx.font = '31px "Segoe UI", sans-serif';
            const text = i === loading ? 'Chargement…' : label;
            ctx.fillText(`${selected ? '●' : '○'}  ${text}`, 32, y + ROW_HEIGHT / 2 - 3, width - 64);
        });
        texture.needsUpdate = true;
    }

    function show(content) {
        close();
        const { character, labels } = content;
        const height = TITLE_HEIGHT + labels.length * ROW_HEIGHT + 12;
        const { ctx, texture } = canvasTexture(PANEL_WIDTH, height);
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(1, height / PANEL_WIDTH),
            new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, fog: false }));
        mesh.renderOrder = 100;

        // Entre le joueur et le personnage, décalé à droite pour ne pas le cacher
        const eye = camera.getWorldPosition(new THREE.Vector3());
        const toward = character.group.getWorldPosition(new THREE.Vector3()).sub(eye).setY(0);
        const distance = Math.min(toward.length() * 0.8, PANEL_DISTANCE);
        toward.normalize();
        const right = new THREE.Vector3().crossVectors(toward, new THREE.Vector3(0, 1, 0));
        mesh.position.copy(eye)
            .addScaledVector(toward, distance)
            .addScaledVector(right, distance * 0.42);
        mesh.lookAt(eye);
        mesh.scale.setScalar(distance * PANEL_SIZE);
        mesh.updateMatrixWorld();
        scene.add(mesh);
        open = { content, mesh, ctx, texture, hovered: -1, loading: -1, selected: -1 };
        draw();
    }

    function close() {
        if (!open) return;
        scene.remove(open.mesh);
        open.mesh.geometry.dispose();
        open.mesh.material.dispose();
        open.texture.dispose();
        open = null;
    }

    // Numéro de ligne visée, -1 sur le reste du panneau, null en dehors
    function rowAt(ray) {
        if (!open) return null;
        raycaster.ray.copy(ray);
        const hit = raycaster.intersectObject(open.mesh)[0];
        if (!hit) return null;
        const { height } = open.ctx.canvas;
        const row = Math.floor(((1 - hit.uv.y) * height - TITLE_HEIGHT) / ROW_HEIGHT);
        return row >= 0 && row < open.content.labels.length ? row : -1;
    }

    /** Personnage visé (par son corps ou son repère), ou null. */
    function characterAt(ray) {
        raycaster.ray.copy(ray);
        raycaster.camera = camera;       // requis pour viser les repères (sprites)
        const targets = characters.flatMap(({ mesh, marker }) => (marker?.visible ? [mesh, marker] : [mesh]));
        const hit = raycaster.intersectObjects(targets, false)[0];
        return hit?.object.parent.userData.character ?? null;
    }

    async function choose(row) {
        const menu = open;
        const { content } = menu;
        if (row < 0 || row === content.selected() || menu.loading >= 0) return;
        menu.loading = row;
        draw();
        try {
            await content.choose(row);
        } catch (error) {
            console.error(`Erreur dans le menu de ${content.character.name} :`, error);
        }
        menu.loading = -1;
        if (open === menu) draw();
    }

    /** Clic gauche ou gâchette droite. Renvoie true si le panneau a utilisé le clic. */
    function select(ray) {
        if (!open) return false;
        const row = rowAt(ray);
        if (row === null) close();
        else choose(row);
        return true;
    }

    // Ouvre un menu pour le personnage visé, ou valide si le panneau est visé
    function toggle(ray, isAvailable, createContent) {
        if (rowAt(ray) !== null) {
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

    /** À appeler à chaque image avec les rayons de pointage actifs. */
    function update(rays) {
        if (!open) return;
        const hovered = rays.map(rowAt).find((row) => row !== null) ?? -1;
        if (hovered === open.hovered && open.selected === open.content.selected()) return;
        open.hovered = hovered;
        draw();
    }

    function setMarkersVisible(visible) {
        for (const { marker } of characters) if (marker) marker.visible = visible;
        if (!visible) close();
    }

    return { add, characterAt, select, costumes, animations, update, setMarkersVisible };
}

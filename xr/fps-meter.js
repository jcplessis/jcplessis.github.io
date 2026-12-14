// Compteur d'images par seconde, en haut à droite : dans la page sur PC, et dans
// le champ de vision en VR.
// Activé en ajoutant ?fps à l'adresse de la page.
import * as THREE from 'three';

const PERIOD = 0.5;          // s entre deux mises à jour

export function createFpsMeter(camera, renderer) {
    if (!new URLSearchParams(location.search).has('fps')) return () => {};

    const element = document.createElement('div');
    element.id = 'fps';
    document.body.append(element);
    document.body.classList.add('with-fps');

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, fog: false }));
    sprite.renderOrder = 200;
    sprite.scale.set(0.16, 0.06, 1);
    sprite.position.set(0.36, 0.3, -1);      // plus au bord, les lentilles sont floues
    sprite.visible = false;
    camera.add(sprite);

    let frames = 0, elapsed = 0, worst = 0;
    return (delta) => {
        frames++;
        elapsed += delta;
        worst = Math.max(worst, delta);
        sprite.visible = renderer.xr.isPresenting;
        if (elapsed < PERIOD) return;
        const rate = `${Math.round(frames / elapsed)} i/s`;
        const slowest = `pire image : ${Math.round(worst * 1000)} ms`;
        element.textContent = `${rate} — ${slowest}`;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = 'bold 44px sans-serif';
        ctx.fillText(rate, 128, 46);
        ctx.font = '24px sans-serif';
        ctx.fillText(slowest, 128, 80);
        texture.needsUpdate = true;
        frames = elapsed = worst = 0;
    };
}

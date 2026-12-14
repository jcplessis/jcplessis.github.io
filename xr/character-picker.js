// Panneau de la page pour choisir les personnages présents dans la scène.
// En VR, la même liste s'ouvre dans un panneau 3D (character-menu.js).

const normalize = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function createButton(label, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
}

/** Remplit le <details> donné. roster : voir characters.js. */
export function setupCharacterPicker(details, roster) {
    const summary = details.querySelector('summary');
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Rechercher…';
    search.setAttribute('aria-label', 'Rechercher un personnage');
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.append(
        createButton('10 au hasard', roster.shuffle),
        createButton('Tout retirer', roster.clear));
    const list = document.createElement('div');
    list.className = 'list';

    const rows = roster.entries.map((entry) => {
        const row = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.addEventListener('change', () => roster.toggle(entry));
        const status = document.createElement('small');
        row.append(box, entry.name, status);
        list.append(row);
        return { entry, row, box, status };
    });

    function refresh() {
        summary.textContent = `Personnages (${roster.count} sur ${roster.entries.length})`;
        for (const { entry: { state }, box, status } of rows) {
            box.checked = state === 'on' || state === 'loading';
            status.textContent = { loading: 'chargement…', failed: 'échec' }[state] ?? '';
        }
    }

    search.addEventListener('input', () => {
        const text = normalize(search.value.trim());
        for (const { entry, row } of rows) row.hidden = !normalize(entry.name).includes(text);
    });

    details.append(search, actions, list);
    details.hidden = false;
    roster.subscribe(refresh);
    refresh();
}

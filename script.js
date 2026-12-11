const MY_CARD_STORAGE_KEY = 'ssi-card:my-card:v1';
const CARD_BOOK_STORAGE_KEY = 'ssi-card:card-book:v1';
const LEGACY_STORAGE_KEY = 'mySkillTreeMaster';

let currentNodeData = null;
let isEditingProfile = false;
let isEditingNode = false;
let isPreviewMode = false; 
let currentViewingCard = null;
let pendingImportData = null;

const defaultProfileData = {
    name: "",
    org: "",
    edu: "",
    intro: "",
    imgUrl: "",
    introUrl: ""
};

let profileData = { ...defaultProfileData };

function normalizeProfileData(data = {}) {
    return { ...defaultProfileData, ...data };
}

function buildCardData() {
    if (!profileData.id) profileData.id = `did:local:${crypto.randomUUID ? crypto.randomUUID() : generateId()}`;
    return {
version: 1,
id: profileData.id,
profile: { ...profileData },
nodes: nodes.map(node => ({
    id: node.id, parentIds: node.parentIds, title: node.title, desc: node.desc,
    tags: node.tags, category: node.category, level: node.level
}))
    };
}

// Smallest possible export: short ids, no coordinates (the layout is regenerated on load),
// and any field that equals its default is left out.
function buildExportData() {
    const card = buildCardData();
    const idMap = new Map(card.nodes.map((node, i) => [node.id, 'n' + i.toString(36)]));
    const profile = {};
    Object.entries(card.profile).forEach(([key, value]) => { if (value && key !== 'id') profile[key] = value; });
    return {
        version: 1,
        id: card.id,
        profile,
        nodes: card.nodes.map(node => {
            const item = { id: idMap.get(node.id), title: node.title || '' };
            const parents = (node.parentIds || []).map(id => idMap.get(id) || 'center');
            if (parents.length && !(parents.length === 1 && parents[0] === 'center')) item.parentIds = parents;
            if (node.desc) item.desc = node.desc;
            if (node.tags && node.tags.length) item.tags = node.tags;
            if (node.category && node.category !== 'skill') item.category = node.category;
            if (node.level && node.level !== 2) item.level = node.level;
            return item;
        })
    };
}

function buildSharedCardData() {
    const sharedData = buildCardData();
    const fields = new Set(Array.from(document.querySelectorAll('[data-share-field]:checked')).map(input => input.dataset.shareField));
    Object.keys(sharedData.profile).forEach(key => {
if (key !== 'id' && !fields.has(key)) sharedData.profile[key] = '';
    });
    if (!fields.has('descriptions')) sharedData.nodes.forEach(node => { node.desc = ''; });
    return sharedData;
}

function updateIdentityCard() {
    document.getElementById('text-profile-name').textContent = profileData.name || 'YOUR NAME';
    document.getElementById('text-profile-org').textContent = profileData.org || 'Personal Technology Tree';
    renderTextNodes();
}

function renderTextNodes() {
    const term = document.getElementById('search-input').value.trim().toLowerCase();
    const names = new Map(nodes.map(node => [node.id, node.title || 'Untitled']));
    const list = document.getElementById('text-node-list');
    const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.nodeId : null;
    const rows = nodes.filter(node => !term || node.tags.some(tag => tag.toLowerCase().includes(term)))
        .map(node => {
            const row = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.nodeId = node.id;
            button.textContent = names.get(node.id);
            button.addEventListener('click', () => openCardPanel(node.mesh));
            row.append(button);
            const parents = node.parentIds.filter(id => names.has(id));
            if (parents.length) {
                const deps = document.createElement('span');
                deps.className = 'text-dependencies';
                deps.textContent = 'Depends on ' + parents.map(id => names.get(id)).join(', ');
                row.append(deps);
            }
            return row;
        });
    list.replaceChildren(...rows);
    if (focusedId) rows.find(row => row.firstElementChild.dataset.nodeId === focusedId)?.firstElementChild.focus();
    const empty = document.getElementById('text-empty');
    empty.hidden = rows.length > 0;
    empty.textContent = term ? 'No matching nodes.' : 'No nodes yet.';
}

function writeCardBook(cards) {
    try {
        localStorage.setItem(CARD_BOOK_STORAGE_KEY, JSON.stringify(cards));
        return true;
    } catch (e) {
        console.error(e);
        alert('Could not save to this browser (storage full or blocked). Remove some cards and try again.');
        return false;
    }
}

function getCardBook() {
    try { return JSON.parse(localStorage.getItem(CARD_BOOK_STORAGE_KEY) || '[]'); }
    catch { return []; }
}

function setPreviewMode(enabled) {
    isPreviewMode = enabled;
    document.getElementById('preview-btn').innerText = enabled ? 'Preview: ON' : 'Preview: OFF';
    document.getElementById('add-node-btn').style.display = enabled ? 'none' : 'block';
    document.getElementById('edit-mode-btn').style.display = enabled ? 'none' : 'block';
    document.getElementById('share-btn').style.display = enabled ? 'none' : 'block';
    document.getElementById('share-options').hidden = enabled;
    document.getElementById('file-commands-btn').style.display = enabled ? 'none' : 'block';
    updateQuickSave();
    openCardPanel(centerSphere);
}

function isValidCardData(data) {
    return Array.isArray(data) || (data && typeof data === 'object' && Array.isArray(data.nodes) && (!data.profile || typeof data.profile === 'object'));
}

function loadCardIntoEditor(cardData) {
    disposeAndClearNodes();
    profileData = { ...defaultProfileData };
    parseAndRenderData(JSON.stringify(cardData));
    currentViewingCard = null;
    setPreviewMode(false);
    document.getElementById('preview-btn').style.display = 'block';
    saveSkillsToLocal();
}

// Share-link parameters
//   #d   compact card -> raw DEFLATE -> base64url (fragment stays in the browser)
//   z    compact card -> ZipURL                       (ZipURL output percent-encoded by the URL)
//   zb   compact card -> ZipURL -> UTF-8 -> base64url (much shorter when the text is CJK:
//                                                      percent-encoding costs 9 chars per CJK
//                                                      character, base64 only ~4)
//   c    compact card -> base64url                    (no library needed)
//   card full card -> base64url                       (old links, decode only)
const SHARE_PARAM_ZIP = 'z';
const SHARE_PARAM_ZIP_B64 = 'zb';
const SHARE_PARAM_COMPACT = 'c';
const SHARE_PARAM_LEGACY = 'card';
const SHARE_PARAM_DEFLATE = 'd';
const MAX_SHARE_BYTES = 2 * 1024 * 1024;

function bytesToBase64Url(bytes) {
    let binary = '';
    bytes.forEach(byte => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(encoded) {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - encoded.length % 4) % 4);
    const binary = atob(base64);
    return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function textToBase64Url(text) {
    return bytesToBase64Url(new TextEncoder().encode(text));
}

function base64UrlToText(encoded) {
    return new TextDecoder().decode(base64UrlToBytes(encoded));
}

function decodeCardLegacy(encodedCard) {
    return JSON.parse(base64UrlToText(encodedCard));
}

// ---- Compact share format (v2) ------------------------------------------------
// The full card repeats long keys / ids on every node. For sharing we flatten it to
// positional arrays and reference parents by index. Positions are not stored at all: the
// layout is regenerated when the card is opened.
const CATEGORY_CODES = ['skill', 'experience', 'credential', 'explore'];
const PROFILE_FIELDS = ['name', 'org', 'edu', 'intro', 'imgUrl', 'introUrl'];

function compactCard(card) {
    const indexById = new Map(card.nodes.map((node, i) => [node.id, i]));
    const profile = [card.id || '', ...PROFILE_FIELDS.map(key => card.profile?.[key] || '')];
    while (profile.length > 1 && profile[profile.length - 1] === '') profile.pop();
    return {
        v: 2,
        p: profile,
        n: card.nodes.map(node => [
            node.title || '',
            node.desc || '',
            (node.tags || []).some(tag => tag.includes(',')) ? node.tags : (node.tags || []).join(','),
            Math.max(0, CATEGORY_CODES.indexOf(node.category || 'skill')),
            node.level || 2,
            (node.parentIds || []).map(id => indexById.has(id) ? indexById.get(id) : -1) // -1 = center
        ])
    };
}

function expandCard(data) {
    const [id, ...rest] = data.p || [];
    const profile = {};
    PROFILE_FIELDS.forEach((key, i) => { profile[key] = rest[i] || ''; });
    if (id) profile.id = id;
    const ids = data.n.map((_, i) => `node_s${i}`);
    return {
        version: 1,
        id,
        profile,
        nodes: data.n.map((row, i) => {
            const parentIds = (row[5] || []).map(p => (p >= 0 && ids[p]) ? ids[p] : 'center');
            return {
                id: ids[i], parentIds: parentIds.length ? parentIds : ['center'],
                title: row[0], desc: row[1] || '',
                tags: Array.isArray(row[2]) ? row[2] : row[2] ? row[2].split(',') : [],
                category: CATEGORY_CODES[row[3]] || 'skill', level: row[4] || 2
                // older share links also carried x / y / z in row[6..8]; positions are regenerated now
            };
        })
    };
}

// Returns [paramName, paramValue]: whichever candidate gives the shortest final URL.
function encodeCardForUrl(compact) {
    const json = JSON.stringify(compact);
    const candidates = [[SHARE_PARAM_COMPACT, textToBase64Url(json)]];
    if (typeof ZipURL !== 'undefined') {
        try {
            const packed = ZipURL.compress(json);
            // never ship a lossy link
            if (ZipURL.decompress(packed) === json) {
                candidates.push([SHARE_PARAM_ZIP, packed], [SHARE_PARAM_ZIP_B64, textToBase64Url(packed)]);
            }
        } catch (e) {
            console.warn('ZipURL compress failed, using the uncompressed compact format', e);
        }
    }
    const size = pair => new URLSearchParams([pair]).toString().length;
    return candidates.reduce((best, candidate) => size(candidate) < size(best) ? candidate : best);
}

async function encodeDeflateCard(compact) {
    const rows = compact.n.map(([title, desc, tags, category, level, parents]) => {
        const values = [
            title, desc, tags, category, level === 2 ? 0 : level,
            parents.length === 1 && parents[0] === -1 ? null : parents
        ];
        while (values.length > 1 && (!values.at(-1) || values.at(-1).length === 0)) values.pop();
        return values;
    });
    const bytes = new TextEncoder().encode(JSON.stringify([compact.p, rows]));
    if (bytes.length > MAX_SHARE_BYTES) return '';
    try {
        if (typeof DecompressionStream === 'undefined') return '';
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        return bytesToBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()));
    } catch {
        return ''; // Browsers without raw DEFLATE can still generate the legacy formats.
    }
}

async function decodeDeflateCard(payload) {
    const stream = new Blob([base64UrlToBytes(payload)]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0;
    let json = '';
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_SHARE_BYTES) {
            await reader.cancel();
            throw new Error('Share payload exceeds the size limit');
        }
        json += decoder.decode(value, { stream: true });
    }
    const [p, n] = JSON.parse(json + decoder.decode());
    return expandCard({ p, n });
}

function decodeCardFromParams(params) {
    const unpack = text => {
        if (typeof ZipURL === 'undefined') throw new Error('ZipURL library failed to load');
        return ZipURL.decompress(text);
    };
    let parsed = null;
    if (params.get(SHARE_PARAM_ZIP)) parsed = JSON.parse(unpack(params.get(SHARE_PARAM_ZIP)));
    else if (params.get(SHARE_PARAM_ZIP_B64)) parsed = JSON.parse(unpack(base64UrlToText(params.get(SHARE_PARAM_ZIP_B64))));
    else if (params.get(SHARE_PARAM_COMPACT)) parsed = JSON.parse(base64UrlToText(params.get(SHARE_PARAM_COMPACT)));
    else if (params.get(SHARE_PARAM_LEGACY)) return decodeCardLegacy(params.get(SHARE_PARAM_LEGACY));
    else return null;
    return parsed && parsed.v === 2 && Array.isArray(parsed.n) ? expandCard(parsed) : parsed;
}

function generateId() { return 'node_' + Date.now() + '_' + Math.floor(Math.random() * 1000); }

function getAllUniqueTags() {
    const tagSet = new Set();
    nodes.forEach(node => {
        if (node.tags && Array.isArray(node.tags)) {
            node.tags.forEach(tagText => {
                const trimmedTag = (tagText || '').toString().trim();
                if (trimmedTag) tagSet.add(trimmedTag);
            });
        }
    });
    return Array.from(tagSet);
}

let searchModeIsList = false;
let editModeIsList = false;

const menuShell = document.getElementById('menu-shell');
const menuToggleBtn = document.getElementById('menu-toggle-btn');
const commandList = document.getElementById('command-list');
const commandRows = Array.from(commandList.querySelectorAll('.command-row'));
let expandedCommand = null;
let activeDialog = null;

function openDialog(overlayId, triggerId, focusId, closeId) {
    const overlay = document.getElementById(overlayId);
    if (activeDialog?.overlay === overlay) return;
    const previous = activeDialog;
    const previousFocus = previous ? document.activeElement : null;
    if (previous) previous.overlay.style.display = 'none';
    activeDialog = { overlay, triggerId, closeId, previous, previousFocus };
    overlay.style.display = 'flex';
    document.getElementById(focusId).focus();
}

function closeDialog() {
    if (!activeDialog) return;
    const { overlay, triggerId, previous, previousFocus } = activeDialog;
    activeDialog = previous;
    overlay.style.display = 'none';
    if (previous) {
        previous.overlay.style.display = 'flex';
        previousFocus.focus();
        return;
    }
    const trigger = document.getElementById(triggerId);
    (trigger.getClientRects().length && !trigger.disabled ? trigger : menuToggleBtn).focus();
}

function handleDialogKey(event) {
    if (event.key === 'Escape') {
        event.preventDefault();
        document.getElementById(activeDialog.closeId).click();
    } else if (event.key === 'Tab') {
        const controls = Array.from(activeDialog.overlay.querySelectorAll('a[href], button, input, select, textarea'))
            .filter(control => !control.disabled && control.tabIndex >= 0 && control.getClientRects().length);
        if (!controls.length) return;
        const index = controls.indexOf(document.activeElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === controls.length - 1)) {
            event.preventDefault();
            (event.shiftKey ? controls.at(-1) : controls[0]).focus();
        }
    }
}

function closeMenu() {
    if (!expandedCommand) return;
    const section = document.getElementById(expandedCommand.getAttribute('aria-controls'));
    const restoreFocus = section.contains(document.activeElement);
    section.hidden = true;
    expandedCommand.setAttribute('aria-expanded', 'false');
    if (restoreFocus) expandedCommand.focus();
    expandedCommand = null;
}

menuToggleBtn.addEventListener('click', () => {
    closeMenu();
    commandList.hidden = !commandList.hidden;
    menuToggleBtn.setAttribute('aria-expanded', String(!commandList.hidden));
});

function markCommand(row) {
    commandRows.forEach(command => command.classList.toggle('is-current', command === row));
}

commandRows.forEach(row => {
    row.addEventListener('focus', () => markCommand(row));
    row.addEventListener('click', () => {
        markCommand(row);
        const wasExpanded = expandedCommand === row;
        closeMenu();
        const sectionId = row.getAttribute('aria-controls');
        if (!sectionId || wasExpanded) return;
        const section = document.getElementById(sectionId);
        section.hidden = false;
        row.setAttribute('aria-expanded', 'true');
        expandedCommand = row;
        Array.from(section.querySelectorAll('button')).filter(button => button.getClientRects().length)
            .forEach((button, index) => {
                button.dataset.key = String(index + 1);
                button.setAttribute('aria-keyshortcuts', button.dataset.key);
            });
        const firstControl = Array.from(section.querySelectorAll('input, button'))
            .find(control => control.getClientRects().length);
        firstControl?.focus();
    });
});

document.addEventListener('click', (event) => {
    if (!menuShell.contains(event.target)) closeMenu();
});

document.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (activeDialog) {
        handleDialogKey(event);
        return;
    }
    const focusedPanel = event.target.closest?.('#info-panel.node-panel');
    if (event.key === 'Escape') {
        if (focusedPanel || event.target.closest?.('#info-panel.profile-editing')) {
            document.getElementById('close-panel-btn').click();
        }
        else closeMenu();
        return;
    }
    if (focusedPanel && isEditingNode && !event.defaultPrevented && /^[1-6]$/.test(event.key) &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        !event.target.closest('input, textarea, select, [contenteditable]')) {
        const fields = ['#node-parent input', '#node-title', '#node-category', '#node-level',
            editModeIsList ? '#edit-mode-btn' : '#node-tags', '#node-desc'];
        const field = focusedPanel.querySelector(fields[Number(event.key) - 1]);
        if (field) {
            event.preventDefault();
            field.focus();
        }
        return;
    }
    if (commandList.hidden || event.defaultPrevented || event.repeat ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.target.closest?.('input, textarea, select, [contenteditable], #info-panel')) return;
    const section = expandedCommand && document.getElementById(expandedCommand.getAttribute('aria-controls'));
    const candidates = section ? Array.from(section.querySelectorAll('button')) : commandRows;
    const available = candidates.filter(row => !row.disabled && row.getClientRects().length);
    const shortcut = available.find(row => row.dataset.key === event.key);
    if (shortcut) {
        event.preventDefault();
        shortcut.focus();
        shortcut.click();
        return;
    }
    if (event.key === 'Enter' && event.target === document.body && !section) {
        const selected = available.find(row => row.classList.contains('is-current'));
        if (selected) {
            event.preventDefault();
            selected.focus();
            selected.click();
        }
        return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if ((!menuShell.contains(event.target) && event.target !== document.body) || !available.length) return;
    event.preventDefault();
    const current = available.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown' ? current + 1 : (current < 0 ? available.length : current) - 1;
    available[(next + available.length) % available.length].focus();
});

document.getElementById('search-mode-btn').addEventListener('click', event => {
    searchModeIsList = !searchModeIsList;
    event.currentTarget.setAttribute('aria-pressed', String(searchModeIsList));
    document.getElementById('search-input').style.display = searchModeIsList ? 'none' : 'block';
    document.getElementById('search-tag-cloud').style.display = searchModeIsList ? 'flex' : 'none';
    if(searchModeIsList) renderSearchTags();
});

document.getElementById('edit-mode-btn').addEventListener('click', event => {
    if(isPreviewMode) return;
    editModeIsList = !editModeIsList;
    event.currentTarget.setAttribute('aria-pressed', String(editModeIsList));
    document.getElementById('node-tags').style.display = editModeIsList ? 'none' : 'block';
    document.getElementById('edit-tag-cloud').style.display = editModeIsList ? 'flex' : 'none';
    if(editModeIsList) renderEditTags();
});

function renderSearchTags() {
    const container = document.getElementById('search-tag-cloud');
    container.innerHTML = '';
    const allTags = getAllUniqueTags();
    const currentSearch = document.getElementById('search-input').value.toLowerCase().trim();

    allTags.forEach(tag => {
        const tagButton = document.createElement('button');
        tagButton.className = 'tag-pill' + (currentSearch === tag.toLowerCase() ? ' active' : '');
        tagButton.innerText = tag;
        tagButton.onclick = () => {
            const searchInput = document.getElementById('search-input');
            if (searchInput.value.toLowerCase().trim() === tag.toLowerCase()) searchInput.value = "";
            else searchInput.value = tag;
            renderSearchTags();
            updateTargets();
        };
        container.appendChild(tagButton);
    });
}

function renderEditTags() {
    const container = document.getElementById('edit-tag-cloud');
    container.innerHTML = '';
    const allTags = getAllUniqueTags();
    const currentTags = document.getElementById('node-tags').value.split(',').map(tagText => tagText.trim()).filter(tagText => tagText);

    allTags.forEach(tag => {
        const tagButton = document.createElement('button');
        tagButton.className = 'tag-pill' + (currentTags.includes(tag) ? ' active' : '');
        tagButton.innerText = tag;
        tagButton.onclick = () => {
            let tagsArray = document.getElementById('node-tags').value.split(',').map(tagText => tagText.trim()).filter(tagText => tagText);
            if (tagsArray.includes(tag)) tagsArray = tagsArray.filter(currentTag => currentTag !== tag);
            else tagsArray.push(tag);
            document.getElementById('node-tags').value = tagsArray.join(', ');
            renderEditTags();
        };
        container.appendChild(tagButton);
    });
}

function saveSkillsToLocal() {
    if(isPreviewMode) return;
    renderTextNodes();
    localStorage.setItem(MY_CARD_STORAGE_KEY, JSON.stringify(buildCardData()));
}

// Cards no longer store x / y / z, so give every node a starting position. Nodes are spread
// around their parent in different directions (golden-angle spiral) and the force layout
// then settles them. Without distinct starting points nodes would stack on one spot.
function seedPositions(list) {
    const known = new Set(list.map(item => item.id));
    const depth = new Map();
    for (let pass = 0, changed = true; changed && pass <= list.length; pass++) {
        changed = false;
        list.forEach(item => {
            let best = Infinity;
            item.parentIds.forEach(parentId => {
                if (parentId === 'center' || !known.has(parentId)) best = Math.min(best, 1);
                else if (depth.has(parentId)) best = Math.min(best, depth.get(parentId) + 1);
            });
            if (best < Infinity && best < (depth.get(item.id) ?? Infinity)) { depth.set(item.id, best); changed = true; }
        });
    }
    const positions = new Map();
    const GOLDEN_ANGLE = 2.399963;
    const order = list.map((item, k) => ({ item, k })).sort((a, b) => (depth.get(a.item.id) ?? 1) - (depth.get(b.item.id) ?? 1));
    order.forEach(({ item, k }) => {
        const theta = k * GOLDEN_ANGLE;
        let dx, dy, dz;
        if (is2DMode) { dx = Math.cos(theta); dy = Math.sin(theta); dz = 0; }
        else {
            dy = 1 - 2 * (k + 0.5) / list.length;
            const r = Math.sqrt(Math.max(0, 1 - dy * dy));
            dx = Math.cos(theta) * r; dz = Math.sin(theta) * r;
        }
        const anchor = item.parentIds.map(id => positions.get(id)).find(Boolean) || { x: 0, y: 0, z: 0 };
        positions.set(item.id, { x: anchor.x + dx * 5, y: anchor.y + dy * 5, z: anchor.z + dz * 5 });
    });
    return positions;
}

function parseAndRenderData(savedDataStr) {
    const parsedData = JSON.parse(savedDataStr);
    const nodesData = Array.isArray(parsedData) ? parsedData : (parsedData.nodes || []);
    if (parsedData.profile) profileData = normalizeProfileData(parsedData.profile);
    // exports leave the id out of `profile`; keep the card's identity
    if (!Array.isArray(parsedData) && parsedData.id && !profileData.id) profileData.id = parsedData.id;
    const list = nodesData.map((data, i) => {
        let parentIds = data.parentIds || data.p || [data.parentId || 'center'];
        if (!Array.isArray(parentIds)) parentIds = [parentIds];
        if (!parentIds.length) parentIds = ['center'];
        return { data, id: data.id || data.i || `${generateId()}_${i}`, parentIds };
    });
    const seeded = seedPositions(list);
    // a missing / non-numeric coordinate must never become NaN (it would poison the whole layout)
    const toNumber = v => { const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? n : null; };
    list.forEach(({ data, id, parentIds }) => {
        const saved = [toNumber(data.x), toNumber(data.y), toNumber(data.z)];
        const [x, y, z] = saved.every(v => v !== null) ? saved : (({ x, y, z }) => [x, y, z])(seeded.get(id));
        createNodeMesh(id, parentIds, x, y, z, data.title || data.t || '', data.desc || data.d || '', data.tags || data.tg || "", data.category || 'skill', data.level || 2);
    });
    updateIdentityCard();
    openCardPanel(centerSphere);
    if (typeof scheduleAutoFit === 'function') scheduleAutoFit();
}

async function loadSkills() {
    const params = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.has(SHARE_PARAM_DEFLATE) || [SHARE_PARAM_ZIP, SHARE_PARAM_ZIP_B64, SHARE_PARAM_COMPACT, SHARE_PARAM_LEGACY].some(name => params.has(name))) {
        setPreviewMode(true);
        try {
            const cardData = fragment.has(SHARE_PARAM_DEFLATE)
                ? await decodeDeflateCard(fragment.get(SHARE_PARAM_DEFLATE))
                : decodeCardFromParams(params);
            if (!isValidCardData(cardData)) throw new Error('Invalid card data');
            parseAndRenderData(JSON.stringify(cardData));
            currentViewingCard = { data: cardData, sourceUrl: window.location.href, sourceType: 'link' };
            updateQuickSave();
            document.getElementById('preview-btn').style.display = 'none';
            return;
        } catch (e) {
            console.error(e);
            disposeAndClearNodes(); // drop any half-rendered nodes
            profileData = { ...defaultProfileData };
            setPreviewMode(false);  // don't leave the editor stuck in read-only mode
            alert("Contact data failed to deserialize. The share URL is probably broken.");
        }
    }
    const savedData = localStorage.getItem(MY_CARD_STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (savedData) { parseAndRenderData(savedData); }
}
window.addEventListener('load', () => {
    document.body.classList.add('ready');
});

function addSkillNode() {
    if(isPreviewMode) return;
    const randomX = (Math.random() - 0.5) * 6;
    const randomY = (Math.random() - 0.5) * 6;
    const randomZ = (Math.random() - 0.5) * 6;
    createNodeMesh(generateId(), ['center'], randomX, randomY, is2DMode ? 0 : randomZ, "New Node", "", "");
    saveSkillsToLocal();
}

const QR_MAX_URL_LENGTH = 2900; // QR capacity at the lowest error-correction level is ~2953 bytes

async function makeShareUrl(cardData) {
    const sharePage = new URL(window.location.href);
    sharePage.search = '';
    sharePage.hash = '';
    const compact = compactCard(cardData);
    const [paramName, paramValue] = encodeCardForUrl(compact);
    sharePage.searchParams.set(paramName, paramValue);
    const fallback = sharePage.toString();
    const compressed = await encodeDeflateCard(compact);
    if (!compressed) return fallback;
    sharePage.search = '';
    sharePage.hash = `${SHARE_PARAM_DEFLATE}=${compressed}`;
    return sharePage.href.length <= fallback.length ? sharePage.href : fallback;
}

// A big card cannot fit in a QR code, so progressively strip the heaviest parts until it does.
// Returns { url, note } or null if even the skeleton is too large.
async function makeQrShare(fullData, fullUrl) {
    if (fullUrl.length <= QR_MAX_URL_LENGTH) return { url: fullUrl, note: '' };
    const lite = JSON.parse(JSON.stringify(fullData));
    lite.nodes.forEach(node => { node.desc = ''; });
    let url = await makeShareUrl(lite);
    if (url.length <= QR_MAX_URL_LENGTH) return { url, note: 'QR contains a lite version (no node descriptions). The link above has everything.' };
    lite.nodes.forEach(node => { node.tags = []; });
    lite.profile.intro = '';
    url = await makeShareUrl(lite);
    if (url.length <= QR_MAX_URL_LENGTH) return { url, note: 'QR contains a minimal version (no descriptions, tags or intro). The link above has everything.' };
    return null;
}

document.getElementById('share-btn').addEventListener('click', async () => {
    const shareButton = document.getElementById('share-btn');
    shareButton.disabled = true;
    const label = document.getElementById('share-command-label');
    label.innerText = "Preparing...";
    try {
        const dataToShare = buildSharedCardData();
        const shareUrl = await makeShareUrl(dataToShare);
        if (shareUrl.length > 12000) {
            alert("Payload too large. Reduce the node count or metadata before serialization.");
            return;
        }

        document.getElementById('share-link-input').value = shareUrl;
        const qrContainer = document.getElementById('qr-container'); qrContainer.innerHTML = ''; qrContainer.style.cssText = '';
        const qrNote = document.getElementById('qr-note'); qrNote.textContent = '';
        try {
            if (typeof QRCodeStyling === 'undefined') throw new Error('QR Code library unavailable');
            const qrShare = await makeQrShare(dataToShare, shareUrl);
            if (!qrShare) throw new Error('Link too long for a QR code');
            qrNote.textContent = qrShare.note;
            const size = qrShare.url.length > 1200 ? 320 : 250; // denser codes need more pixels to scan
            new QRCodeStyling({
                width: size, height: size, type: "svg", data: qrShare.url, qrOptions: { errorCorrectionLevel: 'L' },
                dotsOptions: { color: "#222", type: "square" },
                cornersSquareOptions: { type: "square", color: "#222" },
                backgroundOptions: { color: "#fff" }
            }).append(qrContainer);
        } catch (qrError) {
            qrContainer.textContent = shareUrl.length > QR_MAX_URL_LENGTH
                ? 'This card is too large for a QR code. Please copy the link below instead.'
                : 'QR Code service is temporarily unavailable. Please use the fallback URL below.';
            qrContainer.style.cssText = 'color: var(--text-color); background: transparent; padding: 28px 0; font-size: 13px;';
        }
        openDialog('qr-modal-overlay', 'share-btn', 'share-link-input', 'close-qr-btn');
    } catch (error) {
        alert("Failed to create the share link.");
    } finally {
        label.innerText = "Share";
        shareButton.disabled = false;
    }
});

document.getElementById('close-qr-btn').addEventListener('click', closeDialog);

document.getElementById('copy-link-btn').addEventListener('click', async () => {
    const shareLinkInput = document.getElementById('share-link-input');
    shareLinkInput.select();
    shareLinkInput.setSelectionRange(0, shareLinkInput.value.length);
    const copyLinkButton = document.getElementById('copy-link-btn');
    try {
        await navigator.clipboard.writeText(shareLinkInput.value);
    } catch (e) {
        // clipboard API unavailable (http / permissions): fall back to the selected text
        if (!document.execCommand || !document.execCommand('copy')) {
            copyLinkButton.innerText = "Press Ctrl+C";
            setTimeout(() => { copyLinkButton.innerText = "Copy"; }, 2000);
            return;
        }
    }
    copyLinkButton.innerText = "Copied!";
    copyLinkButton.style.background = "var(--text-color)";
    copyLinkButton.style.color = "var(--bg-color)";
    setTimeout(() => {
        copyLinkButton.innerText = "Copy";
        copyLinkButton.style.background = "var(--heading-color)";
    }, 2000);
});

const ALL_TAG = 'All';
let cardBookTag = ''; // exact-match tag filter ('' = all)

function cardTags(card) {
    const tags = (card.data?.nodes || []).flatMap(node => Array.isArray(node.tags) ? node.tags : (node.tags ? String(node.tags).split(',') : []));
    return tags.map(tag => String(tag).trim()).filter(Boolean);
}

function showToast(message) {
    let toast = document.getElementById('toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        toast.setAttribute('role', 'status');
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove('show'), 2200);
}

function updateQuickSave() {
    const quick = document.getElementById('save-card-quick-btn');
    if (quick) quick.style.display = isPreviewMode && currentViewingCard ? 'block' : 'none';
    if (!commandRows.some(row => row.classList.contains('is-current') && row.style.display !== 'none')) {
        markCommand(commandRows.find(row => row.style.display !== 'none'));
    }
    setSaveCardButtonState();
}

function setSaveCardButtonState() {
    const button = document.getElementById('save-card-btn');
    if (!button) return;
    const id = currentViewingCard?.id || currentViewingCard?.data?.id || currentViewingCard?.sourceUrl;
    const saved = !!id && getCardBook().some(card => card.id === id);
    button.innerText = saved ? 'Update Saved Card' : 'Save This Card';
    document.getElementById('save-command-label').innerText = saved ? 'Saved' : 'Save card';
}

function cardName(card) {
    return card.data?.profile?.name || 'Unnamed Card';
}

function renderCardBook() {
    const list = document.getElementById('card-book-list');
    list.innerHTML = '';
    const query = document.getElementById('card-book-search').value.toLowerCase().trim();
    const allCards = getCardBook();
    const filters = document.getElementById('card-book-filters');
    filters.innerHTML = '';
    const allTags = Array.from(new Set(allCards.flatMap(cardTags))).sort((x, y) => x.localeCompare(y));
    if (cardBookTag && !allTags.includes(cardBookTag)) cardBookTag = ''; // tag vanished (card removed)
    [ALL_TAG, ...allTags].forEach(tag => {
        const isAll = tag === ALL_TAG;
        const button = document.createElement('button');
        button.className = 'tag-pill' + ((isAll ? !cardBookTag : tag === cardBookTag) ? ' active' : '');
        button.textContent = tag;
        button.onclick = () => {
            cardBookTag = isAll || tag === cardBookTag ? '' : tag; // click an active tag again to clear it
            renderCardBook();
        };
        filters.appendChild(button);
    });
    const cards = allCards.filter(card => {
        if (cardBookTag && !cardTags(card).includes(cardBookTag)) return false;
        if (!query) return true;
        const searchable = [cardName(card), card.data?.profile?.org || '', ...cardTags(card)].join(' ').toLowerCase();
        return searchable.includes(query);
    });
    if (!cards.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-card-book';
        empty.textContent = allCards.length
            ? 'No cards match this search.'
            : 'It’s not a bug. You just haven’t initialized the relationship.';
        list.appendChild(empty);
        return;
    }
    cards.sort((a, b) => (Date.parse(a.savedAt) || 0) - (Date.parse(b.savedAt) || 0)).forEach((card, index) => {
        const item = document.createElement('article');
        item.className = 'saved-card';
        item.tabIndex = 0;
        item.style.zIndex = String(index + 1);
        item.setAttribute('aria-label', `Saved card: ${cardName(card)}`);
        const details = document.createElement('div');
        const title = document.createElement('h3'); title.textContent = cardName(card);
        const meta = document.createElement('p');
        const nodeCount = card.data?.nodes?.length || 0;
        const organization = card.data?.profile?.org?.trim();
        meta.textContent = organization || `${nodeCount} nodes · saved ${Number.isNaN(Date.parse(card.savedAt)) ? '' : new Date(card.savedAt).toLocaleDateString('zh-TW')}`.trim();
        details.append(title, meta);
        const actions = document.createElement('div'); actions.className = 'saved-card-actions';
        const openButton = document.createElement('button'); openButton.textContent = 'Open';
        openButton.onclick = () => openSavedCard(card.id);
        const removeButton = document.createElement('button'); removeButton.textContent = 'Remove'; removeButton.className = 'danger-button';
        removeButton.onclick = () => {
            if (!confirm(`Remove "${cardName(card)}" from your Cards book? The saved snapshot will be deleted.`)) return;
            if (!writeCardBook(getCardBook().filter(saved => saved.id !== card.id))) return;
            renderCardBook();
            setSaveCardButtonState();
        };
        actions.append(openButton, removeButton); item.append(details, actions); list.appendChild(item);
        item.addEventListener('click', event => {
            if (!window.matchMedia('(max-width: 768px)').matches || event.target.closest('button')) return;
            const wasPeeking = item.classList.contains('is-peeking');
            list.querySelectorAll('.saved-card.is-peeking').forEach(savedCard => savedCard.classList.remove('is-peeking'));
            if (!wasPeeking) item.classList.add('is-peeking');
        });
    });
}

function openSavedCard(cardId) {
    const saved = getCardBook().find(card => card.id === cardId);
    if (!saved?.data) return;
    disposeAndClearNodes();
    profileData = { ...defaultProfileData };
    parseAndRenderData(JSON.stringify(saved.data));
    currentViewingCard = saved;
    setPreviewMode(true);
    document.getElementById('preview-btn').style.display = 'none';
    closeDialog();
    setSaveCardButtonState();
}

function saveCurrentCardToBook() {
    if (!currentViewingCard?.data) return;
    const sourceUrl = currentViewingCard.sourceUrl || window.location.href;
    const id = currentViewingCard.id || currentViewingCard.data.id || sourceUrl;
    const cards = getCardBook();
    const card = { id, data: currentViewingCard.data, sourceUrl, savedAt: new Date().toISOString() };
    const index = cards.findIndex(saved => saved.id === id);
    if (index >= 0) cards[index] = card; else cards.push(card);
    if (!writeCardBook(cards)) return;
    const button = document.getElementById('save-card-btn');
    button.innerText = 'Card Saved';
    document.getElementById('save-command-label').innerText = 'Saved';
    showToast('Saved to your Cards book');
    setTimeout(setSaveCardButtonState, 1500);
    renderCardBook();
}

document.getElementById('card-book-btn').addEventListener('click', () => {
    renderCardBook();
    closeMenu();
    openDialog('card-book-overlay', 'card-book-btn', 'close-card-book-btn', 'close-card-book-btn');
});
document.getElementById('card-book-search').addEventListener('input', renderCardBook);
document.getElementById('close-card-book-btn').addEventListener('click', closeDialog);
document.getElementById('card-book-overlay').addEventListener('click', event => {
    if (event.target === event.currentTarget) closeDialog();
});
document.getElementById('save-card-btn').addEventListener('click', saveCurrentCardToBook);
document.getElementById('save-card-quick-btn').addEventListener('click', saveCurrentCardToBook);
document.getElementById('fit-view-btn').addEventListener('click', () => { fitView(); closeMenu(); });
document.getElementById('text-profile-btn').addEventListener('click', () => openCardPanel(centerSphere));
document.getElementById('edit-profile-btn').addEventListener('click', () => {
    openCardPanel(centerSphere, true);
    document.getElementById('profile-name').focus();
});
document.getElementById('edit-node-btn').addEventListener('click', () => {
    if (!currentNodeData || isPreviewMode) return;
    openCardPanel(currentNodeData.mesh, true);
    document.getElementById('node-title').focus();
});
document.getElementById('text-view-btn').addEventListener('click', event => {
    const textMode = document.body.classList.toggle('text-mode');
    document.body.classList.toggle('ascii-mode', !textMode);
    document.getElementById('text-view').hidden = !textMode;
    document.getElementById('graph-commands').hidden = textMode;
    event.currentTarget.textContent = textMode ? 'ASCII graph' : 'Text list';
    if (!textMode) fitView();
    closeMenu();
});
document.getElementById('close-panel-btn').addEventListener('click', () => {
    openCardPanel(centerSphere);
    if (!isPreviewMode) document.getElementById('edit-profile-btn').focus({ preventScroll: true });
});

document.getElementById('export-btn').addEventListener('click', () => {
    const file = new Blob([JSON.stringify(buildExportData())], { type: 'application/json' });
    const downloadUrl = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `ssi-card-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(downloadUrl);
    closeMenu();
});

document.getElementById('import-btn').addEventListener('click', () => document.getElementById('import-card-input').click());
document.getElementById('import-card-input').addEventListener('change', event => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        try {
            const imported = JSON.parse(reader.result);
            if (!isValidCardData(imported)) throw new Error('Invalid card data');
            pendingImportData = imported;
            const name = imported.profile?.name || 'Unnamed Card';
            const nodeCount = Array.isArray(imported) ? imported.length : imported.nodes.length;
            document.getElementById('import-preview-text').textContent = `Importing "${name}" with ${nodeCount} nodes. This will overwrite your current state. No rollback.`;
            openDialog('import-modal-overlay', 'import-btn', 'cancel-import-btn', 'cancel-import-btn');
        } catch {
            alert('Invalid contact JSON. Schema validation failed.');
        }
    };
    reader.readAsText(file);
    event.target.value = '';
});
document.getElementById('cancel-import-btn').addEventListener('click', () => {
    pendingImportData = null;
    closeDialog();
});
document.getElementById('confirm-import-btn').addEventListener('click', () => {
    if (pendingImportData) loadCardIntoEditor(pendingImportData);
    pendingImportData = null;
    closeDialog();
});

document.getElementById('preview-btn').addEventListener('click', (event) => {
    setPreviewMode(!isPreviewMode);
});

document.getElementById('search-input').addEventListener('input', () => {
    updateTargets();
    if(searchModeIsList) renderSearchTags();
});
document.getElementById('reset-search-btn').addEventListener('click', () => { 
    document.getElementById('search-input').value = ""; 
    updateTargets(); 
    if(searchModeIsList) renderSearchTags();
});
document.getElementById('add-node-btn').addEventListener('click', () => {
    addSkillNode(); closeMenu();
});

const profileIntroUrlInput = document.getElementById('profile-intro-urls');
profileIntroUrlInput.addEventListener('input', (e) => {
    const value = e.target.value.trim();
    if (value && !/^https?:\/\//i.test(value)) {
        e.target.setCustomValidity('Please enter a valid URL starting with http:// or https://');
    } else {
        e.target.setCustomValidity('');
    }
});

document.getElementById('save-btn').addEventListener('click', () => {
    if (isPreviewMode) return;
    if (isEditingProfile) {
        const introUrl = document.getElementById('profile-intro-urls').value.trim();
        if (introUrl && !/^https?:\/\//i.test(introUrl)) {
            alert('Intro URL must start with http:// or https://');
            return;
        }
        profileData.name = document.getElementById('profile-name').value;
        profileData.org = document.getElementById('profile-org').value;
        profileData.edu = document.getElementById('profile-edu').value;
        profileData.intro = document.getElementById('profile-intro').value;
        profileData.introUrl = introUrl;
        profileData.imgUrl = document.getElementById('profile-img-url').value.trim(); // keep empty instead of saving a placeholder URL
        updateIdentityCard();
    } else if (isEditingNode && currentNodeData) {
        const selectedParentOptions = Array.from(document.querySelectorAll('#node-parent input:checked')).map(box => box.value);
        currentNodeData.parentIds = selectedParentOptions.length > 0 ? selectedParentOptions : ['center'];
        
        currentNodeData.title = document.getElementById('node-title').value;
        updateNodeLabel(currentNodeData, currentNodeData.title);
        currentNodeData.category = document.getElementById('node-category').value;
        currentNodeData.level = Number(document.getElementById('node-level').value);
        applyNodeVisual(currentNodeData);

        // parse comma-separated input into tags array
        currentNodeData.tags = document.getElementById('node-tags').value.split(',').map(t => t.trim()).filter(t => t);
        currentNodeData.desc = document.getElementById('node-desc').value;
        updateNodeLines(currentNodeData); 
    } else return;
    saveSkillsToLocal();
    openCardPanel(centerSphere);
    
    if(searchModeIsList) renderSearchTags();
});

document.getElementById('delete-btn').addEventListener('click', () => {
    removeCurrentNode();
});

document.getElementById('physics-btn').addEventListener('click', (e) => {
    togglePhysicsMode(e.target);
    closeMenu();
});

document.getElementById('toggle-view-btn').addEventListener('click', (e) => {
    toggleViewMode(e.target);
    updateTargets();
    closeMenu();
});

document.getElementById('theme-btn').addEventListener('click', () => {
    toggleThemeMode();
    closeMenu();
});

openCardPanel(centerSphere);
loadSkills();

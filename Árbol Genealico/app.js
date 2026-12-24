(() => {
  'use strict';

  /* =====================================================================
   * 1. ALMACENAMIENTO SEGURO + INDEXEDDB + CARGA DE data/family.json
   * ===================================================================== */
  const STORAGE_KEY = 'legado_familiar_gh_v1';
  const IDB_NAME = 'legado_familiar_gh_media_v1';
  const IDB_STORE = 'media';

  let memoryData = null;
  let memoryMedia = new Map();
  let idbPromise = null;
  let mediaUrlCache = new Map();

  function openIDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      try {
        if (!window.indexedDB) return resolve(null);
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    return idbPromise;
  }

  async function saveMediaBlob(key, blob) {
    const url = URL.createObjectURL(blob);
    mediaUrlCache.set(key, url);
    memoryMedia.set(key, blob);
    const db = await openIDB();
    if (!db) return key;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(blob, key);
        tx.oncomplete = () => resolve(key);
        tx.onerror = () => resolve(key);
      } catch { resolve(key); }
    });
  }

  async function getMediaUrl(ref) {
    if (!ref) return '';
    if (ref.startsWith('data:') || ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('blob:') || ref.startsWith('media/')) {
      return ref;
    }
    if (!ref.startsWith('idb:')) return ref;
    const key = ref.slice(4);
    if (mediaUrlCache.has(key)) return mediaUrlCache.get(key);
    if (memoryMedia.has(key)) {
      const url = URL.createObjectURL(memoryMedia.get(key));
      mediaUrlCache.set(key, url);
      return url;
    }
    const db = await openIDB();
    if (!db) return '';
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => {
          if (req.result) {
            const url = URL.createObjectURL(req.result);
            mediaUrlCache.set(key, url);
            resolve(url);
          } else resolve('');
        };
        req.onerror = () => resolve('');
      } catch { resolve(''); }
    });
  }

  async function compressImageToDataUrl(file, maxDim = 540, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) { height = Math.round((height * maxDim) / width); width = maxDim; }
            else { width = Math.round((width * maxDim) / height); height = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          canvas.getContext('2d').drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function loadStoredTree() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.meta && parsed.people && parsed.unions) return parsed;
      }
    } catch { /* ignore */ }
    return memoryData;
  }

  function persistTree() {
    data.meta.updatedAt = new Date().toISOString();
    memoryData = data;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* ignore */ }
  }

  function uid(prefix = 'id') {
    return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
  }

  function createBlankStarterData() {
    return {
      meta: {
        title: 'Mi Árbol Genealógico',
        subtitle: 'Comenzando nuestra historia juntos',
        rootUnionId: 'u_pareja',
        husbandId: 'p_esposo',
        wifeId: 'p_esposa',
        pin: '',
        updatedAt: new Date().toISOString(),
      },
      people: {
        p_esposo: {
          id: 'p_esposo', firstName: 'Esposo', lastName: '(Tu nombre)', gender: 'M', branch: 'esposo',
          birthDate: '', deathDate: '', birthPlace: '', status: 'vivo',
          description: 'Edita este perfil para agregar tu nombre real, foto, historia y comenzar tu rama familiar.',
          funFact: '', tags: ['Fundador'], photo: '', gallery: [], videos: [],
          collapsedParents: false, collapsedOtherUnions: false,
        },
        p_esposa: {
          id: 'p_esposa', firstName: 'Esposa', lastName: '(Su nombre)', gender: 'F', branch: 'esposa',
          birthDate: '', deathDate: '', birthPlace: '', status: 'vivo',
          description: 'Edita este perfil para agregar su nombre, foto, historia y comenzar su rama familiar.',
          funFact: '', tags: ['Fundadora'], photo: '', gallery: [], videos: [],
          collapsedParents: false, collapsedOtherUnions: false,
        },
        p_futuro: {
          id: 'p_futuro', firstName: 'Futuro Hijo/a', lastName: '', gender: 'X', branch: 'comun',
          birthDate: '', deathDate: '', birthPlace: '', status: 'futuro',
          description: 'Aquí vivirá nuestro primer descendiente.',
          funFact: '', tags: ['Esperado'], photo: '', gallery: [], videos: [],
          collapsedParents: false, collapsedOtherUnions: false,
        },
      },
      unions: {
        u_pareja: {
          id: 'u_pareja', partnerIds: ['p_esposo', 'p_esposa'], type: 'matrimonio',
          label: 'Nuestra familia', startDate: '', endDate: '',
          children: [{ personId: 'p_futuro', relation: 'biologico' }], collapsedChildren: false,
        },
      },
    };
  }

  /* =====================================================================
   * 2. ESTADO GLOBAL Y METADATOS
   * ===================================================================== */
  let data = createBlankStarterData();
  let defaultDemoSnapshot = null;

  // En GitHub Pages la familia abre por defecto en Solo lectura; ?editar=1 activa edición directa
  const urlParams = new URLSearchParams(window.location.search);
  let editMode = urlParams.get('editar') === '1';
  let selectedPersonId = null;
  let highlightedPersonId = null;
  let hoveredPersonId = null;
  let branchFilter = 'all';

  let panX = 0, panY = 0, zoom = 0.88;
  let isPanning = false, panStartX = 0, panStartY = 0;
  let currentLayout = { nodes: new Map(), unions: new Map(), edges: [], bounds: { minX: -500, maxX: 500, minY: -300, maxY: 300 } };

  const CARD_W = 214, CARD_H = 102, GEN_Y = 192, PARTNER_GAP = 74, MIN_GAP_X = 58, SIBLING_GAP = 42;

  const SUGGESTED_TAGS = [
    'Alegre', 'Feliz', 'Audaz', 'Imperativo', 'Creativo/a', 'Curioso/a',
    'Valiente', 'Cariñoso/a', 'Empático/a', 'Soñador/a', 'Ocurrente', 'Sabio/a',
    'Protector/a', 'Aventurero/a', 'Detallista', 'Resiliente', 'Noble', 'Sereno/a',
  ];

  const BRANCH_META = {
    esposo: { label: 'Rama Esposo', color: 'var(--branch-esposo)', soft: 'var(--branch-esposo-soft)' },
    esposa: { label: 'Rama Esposa', color: 'var(--branch-esposa)', soft: 'var(--branch-esposa-soft)' },
    comun: { label: 'Rama en Común', color: 'var(--branch-comun)', soft: 'var(--branch-comun-soft)' },
    externa: { label: 'Familia Externa', color: 'var(--branch-externa)', soft: 'var(--branch-externa-soft)' },
  };

  const STATUS_META = {
    vivo: { label: 'Vivo/a', color: 'var(--status-vivo)', icon: '●' },
    fallecido: { label: 'Fallecido/a', color: 'var(--status-fallecido)', icon: '🕊️' },
    futuro: { label: 'Futuro / Por llegar', color: 'var(--status-futuro)', icon: '✦' },
    desconocido: { label: 'Desconocido', color: 'var(--text-muted)', icon: '?' },
  };

  const UNION_META = {
    matrimonio: { label: 'Matrimonio', icon: '💍', dash: '', color: 'var(--branch-comun)', width: 2.4 },
    union_libre: { label: 'Unión libre', icon: '♡', dash: '', color: 'var(--branch-esposo)', width: 2.0 },
    divorcio: { label: 'Divorcio', icon: '💔', dash: '6 5', color: 'var(--branch-externa)', width: 1.9 },
    viudez: { label: 'Viudez', icon: '🕊️', dash: '3 4', color: 'var(--status-fallecido)', width: 1.8 },
    relacion_pasada: { label: 'Pareja anterior', icon: '·', dash: '5 5', color: 'var(--branch-externa)', width: 1.7 },
  };

  /* =====================================================================
   * 3. FUNCIONES DE GRAFO Y CÁLCULO AUTOMÁTICO DE PARENTESCOS
   * ===================================================================== */
  function fullName(p) { return p ? (`${p.firstName || ''} ${p.lastName || ''}`.trim() || 'Sin nombre') : 'Sin nombre'; }
  function initials(p) {
    if (!p) return '?';
    if (p.status === 'futuro') return '✦';
    return ((p.firstName || '').trim()[0] || '') + ((p.lastName || '').replace(/[()]/g, '').trim()[0] || '') || '?';
  }
  function getUnionsOf(id) { return Object.values(data.unions).filter((u) => u.partnerIds.includes(id)); }
  function getParentUnionsOf(id) { return Object.values(data.unions).filter((u) => (u.children || []).some((c) => c.personId === id)); }
  function getPrimaryParentUnion(id) {
    const list = getParentUnionsOf(id);
    if (!list.length) return null;
    return list.find((u) => u.children.some((c) => c.personId === id && c.relation === 'biologico')) || list[0];
  }
  function getPartnerInUnion(u, id) { return u ? (u.partnerIds.find((pid) => pid !== id) || null) : null; }
  function yearOf(d) { const m = String(d || '').match(/(\d{4})/); return m ? m[1] : ''; }
  function formatDateEs(d) {
    if (!d) return '—';
    const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return d;
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
  }
  function calcAge(birthDate, deathDate, status) {
    if (status === 'futuro' || !birthDate) return '';
    const m = String(birthDate).match(/^(\d{4})(?:-(\d{2})-(\d{2}))?/);
    if (!m) return '';
    const by = Number(m[1]), bm = Number(m[2] || 1) - 1, bd = Number(m[3] || 1);
    const ref = deathDate ? String(deathDate).match(/^(\d{4})(?:-(\d{2})-(\d{2}))?/) : null;
    const end = ref ? new Date(Number(ref[1]), Number(ref[2] || 1) - 1, Number(ref[3] || 1)) : new Date();
    let age = end.getFullYear() - by;
    if (end.getMonth() < bm || (end.getMonth() === bm && end.getDate() < bd)) age--;
    return (age >= 0 && age <= 130) ? `${age} años` : '';
  }

  function isHalfSiblingOfRoot(personId) {
    for (const anchor of [data.meta.husbandId, data.meta.wifeId]) {
      if (!anchor || anchor === personId) continue;
      const anchorParents = new Set();
      getParentUnionsOf(anchor).forEach((u) => {
        const ch = u.children.find((c) => c.personId === anchor);
        if (ch && ch.relation !== 'hijastro') u.partnerIds.forEach((pid) => anchorParents.add(pid));
      });
      const myParents = new Set();
      let isStep = false;
      getParentUnionsOf(personId).forEach((u) => {
        const ch = u.children.find((c) => c.personId === personId);
        if (ch && ch.relation === 'hijastro') isStep = true;
        else u.partnerIds.forEach((pid) => myParents.add(pid));
      });
      if (isStep) continue;
      const shared = [...myParents].filter((pid) => anchorParents.has(pid));
      if (shared.length === 1 && myParents.size >= 1 && anchorParents.size >= 1) {
        const lbl = data.people[personId]?.gender === 'F' ? 'Media hermana' : 'Medio hermano';
        return anchor === data.meta.husbandId ? `${lbl} (Esposo)` : `${lbl} (Esposa)`;
      }
    }
    return null;
  }

  function isStepchildSomewhere(personId) {
    return getParentUnionsOf(personId).some((u) => u.children.some((c) => c.personId === personId && c.relation === 'hijastro'));
  }

  function computeKinshipBadge(personId) {
    const p = data.people[personId];
    if (!p) return '';
    const rootU = data.unions[data.meta.rootUnionId];
    const hId = data.meta.husbandId || (rootU && rootU.partnerIds[0]);
    const wId = data.meta.wifeId || (rootU && rootU.partnerIds[1]);

    if (personId === hId) return 'Esposo · Raíz';
    if (personId === wId) return 'Esposa · Raíz';

    if (rootU && (rootU.children || []).some((c) => c.personId === personId)) {
      const rec = rootU.children.find((c) => c.personId === personId);
      if (p.status === 'futuro') return 'Futuro hijo/a';
      if (rec.relation === 'hijastro') return 'Hijastro/a';
      if (rec.relation === 'adoptivo') return 'Hijo/a adoptivo/a';
      return 'Hijo/a';
    }

    const hParentU = hId ? getPrimaryParentUnion(hId) : null;
    const wParentU = wId ? getPrimaryParentUnion(wId) : null;
    const hParents = hParentU ? hParentU.partnerIds : [];
    const wParents = wParentU ? wParentU.partnerIds : [];

    if (hParents.includes(personId)) return p.gender === 'F' ? 'Madre (Esposo)' : 'Padre (Esposo)';
    if (wParents.includes(personId)) return p.gender === 'F' ? 'Madre (Esposa)' : 'Padre (Esposa)';

    for (const pid of hParents) {
      for (const u of getUnionsOf(pid)) {
        if (u.id !== hParentU?.id && u.partnerIds.includes(personId)) return p.gender === 'F' ? 'Madrastra (Esposo)' : 'Padrastro (Esposo)';
      }
    }
    for (const pid of wParents) {
      for (const u of getUnionsOf(pid)) {
        if (u.id !== wParentU?.id && u.partnerIds.includes(personId)) return p.gender === 'F' ? 'Madrastra (Esposa)' : 'Padrastro (Esposa)';
      }
    }

    if (hId && getUnionsOf(hId).some((u) => u.id !== rootU?.id && u.partnerIds.includes(personId))) return 'Ex-pareja (Esposo)';
    if (wId && getUnionsOf(wId).some((u) => u.id !== rootU?.id && u.partnerIds.includes(personId))) return 'Ex-pareja (Esposa)';

    for (const pid of hParents) {
      const gpU = getPrimaryParentUnion(pid);
      if (gpU && gpU.partnerIds.includes(personId)) return p.gender === 'F' ? 'Abuela (Esposo)' : 'Abuelo (Esposo)';
    }
    for (const pid of wParents) {
      const gpU = getPrimaryParentUnion(pid);
      if (gpU && gpU.partnerIds.includes(personId)) return p.gender === 'F' ? 'Abuela (Esposa)' : 'Abuelo (Esposa)';
    }

    if (isStepchildSomewhere(personId)) return p.gender === 'F' ? 'Hijastra' : 'Hijastro';
    if (hParentU && hParentU.children.some((c) => c.personId === personId)) return p.gender === 'F' ? 'Hermana (Esposo)' : 'Hermano (Esposo)';
    if (wParentU && wParentU.children.some((c) => c.personId === personId)) return p.gender === 'F' ? 'Hermana (Esposa)' : 'Hermano (Esposa)';

    const halfLabel = isHalfSiblingOfRoot(personId);
    if (halfLabel) return halfLabel;

    for (const parentU of [hParentU, wParentU].filter(Boolean)) {
      for (const ch of parentU.children || []) {
        if (ch.personId === hId || ch.personId === wId) continue;
        for (const su of getUnionsOf(ch.personId)) {
          if (su.partnerIds.includes(personId)) return p.gender === 'F' ? 'Cuñada' : 'Cuñado';
          if ((su.children || []).some((gc) => gc.personId === personId)) return p.gender === 'F' ? 'Sobrina' : 'Sobrino';
        }
      }
    }
    return BRANCH_META[p.branch]?.label || 'Familiar';
  }

  /* =====================================================================
   * 4. MOTOR DE DISTRIBUCIÓN SIN COLISIONES (DOS RAMAS FUSIONADAS)
   * ===================================================================== */
  function computeLayout() {
    const nodes = new Map();
    const unions = new Map();
    const edges = [];

    const rootU = data.unions[data.meta.rootUnionId];
    if (!rootU || !rootU.partnerIds.length) {
      return { nodes, unions, edges, bounds: { minX: -300, maxX: 300, minY: -200, maxY: 200 } };
    }

    const hId = data.meta.husbandId && data.people[data.meta.husbandId] ? data.meta.husbandId : rootU.partnerIds[0];
    const wId = data.meta.wifeId && data.people[data.meta.wifeId] ? data.meta.wifeId : rootU.partnerIds.find((id) => id !== hId) || null;

    function placeNode(id, x, gen, side) {
      if (!data.people[id] || nodes.has(id)) return;
      nodes.set(id, { id, x, y: gen * GEN_Y, gen, side });
    }

    if (wId) {
      placeNode(hId, -(CARD_W / 2 + PARTNER_GAP / 2), 0, -1);
      placeNode(wId, +(CARD_W / 2 + PARTNER_GAP / 2), 0, 1);
    } else placeNode(hId, 0, 0, 0);
    unions.set(rootU.id, { id: rootU.id, u: rootU, gen: 0, side: 0 });

    const visitedDown = new Set();
    function measureDown(personId) {
      if (!personId || !data.people[personId] || visitedDown.has(personId)) return CARD_W;
      visitedDown.add(personId);
      const myUnions = getUnionsOf(personId).filter((u) => u.id !== rootU.id);
      let selfW = CARD_W, childrenW = 0, partnerCount = 0;
      myUnions.forEach((u) => {
        const p2 = getPartnerInUnion(u, personId);
        if (p2 && data.people[p2] && !nodes.has(p2)) partnerCount++;
        if (!u.collapsedChildren && u.children?.length) {
          const kids = u.children.filter((c) => data.people[c.personId] && !nodes.has(c.personId));
          if (kids.length) {
            const kw = kids.reduce((s, c) => s + measureDown(c.personId), 0) + (kids.length - 1) * SIBLING_GAP;
            childrenW += kw + (childrenW > 0 ? SIBLING_GAP : 0);
          }
        }
      });
      selfW = CARD_W + partnerCount * (CARD_W + PARTNER_GAP);
      visitedDown.delete(personId);
      return Math.max(selfW, childrenW);
    }

    function placeDownSubtree(personId, centerX, gen, side) {
      if (!data.people[personId]) return;
      if (!nodes.has(personId)) placeNode(personId, centerX, gen, side);
      const myUnions = getUnionsOf(personId).filter((u) => u.id !== rootU.id);
      const dir = side < 0 ? -1 : 1;
      let partnerCursor = nodes.get(personId).x + dir * (CARD_W + PARTNER_GAP);

      myUnions.forEach((u) => {
        const p2 = getPartnerInUnion(u, personId);
        if (p2 && data.people[p2] && !nodes.has(p2)) {
          placeNode(p2, partnerCursor, gen, side);
          partnerCursor += dir * (CARD_W + PARTNER_GAP);
        }
        if (!unions.has(u.id)) unions.set(u.id, { id: u.id, u, gen, side });
        if (!u.collapsedChildren && u.children?.length) {
          const kids = u.children.filter((c) => data.people[c.personId] && !nodes.has(c.personId));
          if (kids.length) {
            const n1 = nodes.get(personId);
            const n2 = p2 ? nodes.get(p2) : null;
            const ux = n2 ? (n1.x + n2.x) / 2 : n1.x;
            const widths = kids.map((c) => measureDown(c.personId));
            const totalW = widths.reduce((a, b) => a + b, 0) + (kids.length - 1) * SIBLING_GAP;
            let cursor = ux - totalW / 2;
            kids.forEach((c, i) => {
              placeDownSubtree(c.personId, cursor + widths[i] / 2, gen + 1, side);
              cursor += widths[i] + SIBLING_GAP;
            });
          }
        }
      });
    }

    if (!rootU.collapsedChildren && rootU.children?.length) {
      const rootKids = rootU.children.filter((c) => data.people[c.personId]);
      if (rootKids.length) {
        const widths = rootKids.map((c) => measureDown(c.personId));
        const totalW = widths.reduce((a, b) => a + b, 0) + (rootKids.length - 1) * SIBLING_GAP;
        let cursor = -totalW / 2;
        rootKids.forEach((c, i) => {
          placeDownSubtree(c.personId, cursor + widths[i] / 2, 1, 0);
          cursor += widths[i] + SIBLING_GAP;
        });
      }
    }

    const visitedUp = new Set();
    function measureUp(personId) {
      if (!personId || !data.people[personId] || visitedUp.has(personId)) return CARD_W;
      const p = data.people[personId];
      if (p.collapsedParents) return CARD_W;
      const pu = getPrimaryParentUnion(personId);
      if (!pu) return CARD_W;
      visitedUp.add(personId);
      const vp = pu.partnerIds.filter((pid) => data.people[pid]);
      const total = vp.length === 1 ? measureUp(vp[0]) : (vp.length >= 2 ? measureUp(vp[0]) + PARTNER_GAP + measureUp(vp[1]) : CARD_W);
      visitedUp.delete(personId);
      return Math.max(CARD_W, total);
    }

    function placeAncestors(personId, gen, side) {
      const p = data.people[personId];
      const pNode = nodes.get(personId);
      if (!p || !pNode || p.collapsedParents) return;
      const pu = getPrimaryParentUnion(personId);
      if (!pu) return;
      const dir = side < 0 ? -1 : 1;
      const pGen = gen - 1;
      const parents = pu.partnerIds.filter((pid) => data.people[pid]);

      if (parents.length === 1) {
        if (!nodes.has(parents[0])) placeNode(parents[0], pNode.x, pGen, side);
        if (!unions.has(pu.id)) unions.set(pu.id, { id: pu.id, u: pu, gen: pGen, side });
        placeAncestors(parents[0], pGen, side);
      } else if (parents.length >= 2) {
        const [pa, pb] = parents;
        const wa = measureUp(pa), wb = measureUp(pb);
        const leftStart = pNode.x - (wa + PARTNER_GAP + wb) / 2;
        if (!nodes.has(pa)) placeNode(pa, leftStart + wa / 2, pGen, side);
        if (!nodes.has(pb)) placeNode(pb, leftStart + wa + PARTNER_GAP + wb / 2, pGen, side);
        if (!unions.has(pu.id)) unions.set(pu.id, { id: pu.id, u: pu, gen: pGen, side });
        placeAncestors(pa, pGen, side);
        placeAncestors(pb, pGen, side);
      }

      if (!pu.collapsedChildren && pu.children?.length) {
        const siblings = pu.children.filter((c) => c.personId !== personId && data.people[c.personId] && !nodes.has(c.personId));
        if (siblings.length) {
          let sibCursor = dir < 0 ? -(CARD_W * 1.15 + PARTNER_GAP) : +(CARD_W * 1.15 + PARTNER_GAP);
          siblings.forEach((c) => {
            const sw = measureDown(c.personId);
            placeDownSubtree(c.personId, sibCursor + dir * (sw / 2), gen, side);
            sibCursor += dir * (sw + SIBLING_GAP);
          });
        }
      }

      parents.forEach((pid) => {
        const parentObj = data.people[pid];
        if (!parentObj || parentObj.collapsedOtherUnions) return;
        const parentNode = nodes.get(pid);
        if (!parentNode) return;
        const otherUnions = getUnionsOf(pid).filter((u) => u.id !== pu.id);
        let extraCursor = parentNode.x + dir * (CARD_W + PARTNER_GAP + 14);
        otherUnions.forEach((ou) => {
          const opId = getPartnerInUnion(ou, pid);
          if (opId && data.people[opId] && !nodes.has(opId)) {
            placeNode(opId, extraCursor, pGen, side);
            extraCursor += dir * (CARD_W + PARTNER_GAP);
          }
          if (!unions.has(ou.id)) unions.set(ou.id, { id: ou.id, u: ou, gen: pGen, side });
          if (!ou.collapsedChildren && ou.children?.length) {
            const kids = ou.children.filter((c) => data.people[c.personId] && !nodes.has(c.personId));
            if (kids.length) {
              const p1N = nodes.get(pid);
              const p2N = opId ? nodes.get(opId) : null;
              const baseCenter = p2N ? (p1N.x + p2N.x) / 2 : p1N.x;
              const shiftX = dir < 0 ? Math.min(baseCenter, -(CARD_W * 2.2 + PARTNER_GAP)) : Math.max(baseCenter, +(CARD_W * 2.2 + PARTNER_GAP));
              const widths = kids.map((c) => measureDown(c.personId));
              const totalW = widths.reduce((a, b) => a + b, 0) + (kids.length - 1) * SIBLING_GAP;
              let cursor = shiftX - totalW / 2;
              kids.forEach((c, i) => {
                placeDownSubtree(c.personId, cursor + widths[i] / 2, pGen + 1, side);
                cursor += widths[i] + SIBLING_GAP;
              });
            }
          }
        });
      });
    }

    placeAncestors(hId, 0, -1);
    if (wId) placeAncestors(wId, 0, 1);

    // Otras uniones de la pareja principal
    [{ id: hId, side: -1, dir: -1 }, ...(wId ? [{ id: wId, side: 1, dir: 1 }] : [])].forEach(({ id, side, dir }) => {
      const p = data.people[id];
      if (!p || p.collapsedOtherUnions) return;
      const myOthers = getUnionsOf(id).filter((u) => u.id !== rootU.id);
      let cursor = nodes.get(id).x + dir * (CARD_W + PARTNER_GAP * 1.2);
      myOthers.forEach((ou) => {
        const p2 = getPartnerInUnion(ou, id);
        if (p2 && data.people[p2] && !nodes.has(p2)) { placeNode(p2, cursor, 0, side); cursor += dir * (CARD_W + PARTNER_GAP); }
        if (!unions.has(ou.id)) unions.set(ou.id, { id: ou.id, u: ou, gen: 0, side });
        if (!ou.collapsedChildren && ou.children?.length) {
          const kids = ou.children.filter((c) => data.people[c.personId] && !nodes.has(c.personId));
          if (kids.length) {
            const anchorN = p2 ? nodes.get(p2) : nodes.get(id);
            const widths = kids.map((c) => measureDown(c.personId));
            const totalW = widths.reduce((a, b) => a + b, 0) + (kids.length - 1) * SIBLING_GAP;
            let kc = anchorN.x - totalW / 2;
            kids.forEach((c, i) => { placeDownSubtree(c.personId, kc + widths[i] / 2, 1, side); kc += widths[i] + SIBLING_GAP; });
          }
        }
      });
    });

    // Separación garantizada sin solapamiento por fila
    const byGen = new Map();
    nodes.forEach((n) => { if (!byGen.has(n.gen)) byGen.set(n.gen, []); byGen.get(n.gen).push(n); });
    const minSpacing = CARD_W + MIN_GAP_X;

    byGen.forEach((row, gen) => {
      if (row.length <= 1) return;
      const centerItems = row.filter((n) => n.side === 0).sort((a, b) => a.x - b.x);
      const leftItems = row.filter((n) => n.side < 0).sort((a, b) => b.x - a.x);
      const rightItems = row.filter((n) => n.side > 0).sort((a, b) => a.x - b.x);

      for (let i = 1; i < centerItems.length; i++) {
        if (centerItems[i].x < centerItems[i - 1].x + minSpacing) centerItems[i].x = centerItems[i - 1].x + minSpacing;
      }
      if (centerItems.length) {
        const mid = (centerItems[0].x + centerItems[centerItems.length - 1].x) / 2;
        centerItems.forEach((n) => { n.x -= mid; });
      }
      if (leftItems.length) {
        if (centerItems.length && leftItems[0].x > centerItems[0].x - minSpacing) leftItems[0].x = centerItems[0].x - minSpacing;
        for (let i = 1; i < leftItems.length; i++) if (leftItems[i].x > leftItems[i - 1].x - minSpacing) leftItems[i].x = leftItems[i - 1].x - minSpacing;
      }
      if (rightItems.length) {
        if (centerItems.length && rightItems[0].x < centerItems[centerItems.length - 1].x + minSpacing) rightItems[0].x = centerItems[centerItems.length - 1].x + minSpacing;
        for (let i = 1; i < rightItems.length; i++) if (rightItems[i].x < rightItems[i - 1].x + minSpacing) rightItems[i].x = rightItems[i - 1].x + minSpacing;
      }
      if (!centerItems.length && leftItems.length && rightItems.length) {
        const minCross = gen === 0 ? (CARD_W + PARTNER_GAP) : minSpacing;
        const gap = rightItems[0].x - leftItems[0].x;
        if (gap < minCross) {
          const push = (minCross - gap) / 2;
          leftItems.forEach((n) => { n.x -= push; });
          rightItems.forEach((n) => { n.x += push; });
        }
      }
    });

    // Posición de uniones y generación de líneas SVG ortogonales
    unions.forEach((uInfo) => {
      const u = uInfo.u;
      const vp = u.partnerIds.filter((pid) => nodes.has(pid));
      if (!vp.length) return;
      if (vp.length === 1) {
        const n = nodes.get(vp[0]);
        uInfo.x = n.x; uInfo.y = n.y + CARD_H + 18; uInfo.single = true;
      } else {
        const n1 = nodes.get(vp[0]), n2 = nodes.get(vp[1]);
        const adjacent = Math.abs(n1.x - n2.x) <= minSpacing * 1.45 && n1.gen === n2.gen;
        uInfo.x = (n1.x + n2.x) / 2;
        uInfo.y = adjacent ? (n1.y + n2.y) / 2 + CARD_H / 2 : Math.min(n1.y, n2.y) - 18;
        uInfo.adjacent = adjacent; uInfo.n1 = n1; uInfo.n2 = n2;
      }
      uInfo.hiddenChildrenCount = (u.children || []).filter((c) => data.people[c.personId] && !nodes.has(c.personId)).length;
    });

    let busTrack = 0, bridgeTrack = 0;
    unions.forEach((uInfo) => {
      const u = uInfo.u;
      const meta = UNION_META[u.type] || UNION_META.matrimonio;
      const vp = u.partnerIds.filter((pid) => nodes.has(pid));
      if (!vp.length) return;

      if (vp.length >= 2) {
        const leftN = uInfo.n1.x <= uInfo.n2.x ? uInfo.n1 : uInfo.n2;
        const rightN = uInfo.n1.x <= uInfo.n2.x ? uInfo.n2 : uInfo.n1;
        if (uInfo.adjacent) {
          const yLine = leftN.y + CARD_H / 2;
          edges.push({ path: `M ${leftN.x + CARD_W / 2} ${yLine} L ${rightN.x - CARD_W / 2} ${yLine}`, color: meta.color, dash: meta.dash, width: meta.width, relatedIds: [...vp] });
        } else {
          bridgeTrack++;
          const bridgeY = Math.min(leftN.y, rightN.y) - 18 - (bridgeTrack - 1) * 14;
          uInfo.y = bridgeY;
          const x1 = leftN.x, x2 = rightN.x, r = 10;
          edges.push({ path: `M ${x1} ${leftN.y} L ${x1} ${bridgeY + r} Q ${x1} ${bridgeY} ${x1 + r} ${bridgeY} L ${x2 - r} ${bridgeY} Q ${x2} ${bridgeY} ${x2} ${bridgeY + r} L ${x2} ${rightN.y}`, color: meta.color, dash: meta.dash || '6 3', width: meta.width, relatedIds: [...vp] });
        }
      } else if (uInfo.single) {
        const n = nodes.get(vp[0]);
        edges.push({ path: `M ${n.x} ${n.y + CARD_H} L ${n.x} ${uInfo.y}`, color: meta.color, dash: meta.dash, width: 1.8, relatedIds: [n.id] });
      }

      const visibleKids = (u.children || []).filter((c) => nodes.has(c.personId));
      if (visibleKids.length) {
        const targetTopY = Math.min(...visibleKids.map((c) => nodes.get(c.personId).y));
        const hasBridge = !uInfo.adjacent && vp.length >= 2;
        const busY = hasBridge ? targetTopY - 38 - (busTrack % 3) * 10 : Math.round((uInfo.y + targetTopY) / 2) + ((busTrack % 3) - 1) * 9;
        busTrack++;
        visibleKids.forEach((c) => {
          const childN = nodes.get(c.personId);
          const childP = data.people[c.personId];
          const isSpecial = c.relation === 'hijastro' || c.relation === 'adoptivo';
          const color = childP?.status === 'futuro' ? 'var(--branch-comun)' : (BRANCH_META[childP?.branch]?.color || 'var(--border-strong)');
          const dash = childP?.status === 'futuro' ? '5 5' : (c.relation === 'hijastro' ? '4 4' : (c.relation === 'adoptivo' ? '8 4' : ''));
          const ux = uInfo.x, cx = childN.x, r = 10;
          let path;
          if (Math.abs(ux - cx) < 6) path = `M ${ux} ${uInfo.y} L ${cx} ${childN.y}`;
          else {
            const sign = cx > ux ? 1 : -1;
            const midY = Math.max(uInfo.y + 26, busY);
            path = `M ${ux} ${uInfo.y} L ${ux} ${midY - r} Q ${ux} ${midY} ${ux + sign * r} ${midY} L ${cx - sign * r} ${midY} Q ${cx} ${midY} ${cx} ${midY + r} L ${cx} ${childN.y}`;
          }
          edges.push({ path, color: isSpecial ? 'var(--branch-externa)' : color, dash, width: isSpecial ? 1.8 : 2.1, relatedIds: [...vp, c.personId] });
        });
      }
    });

    nodes.forEach((n) => {
      const pu = getPrimaryParentUnion(n.id);
      n.hiddenParentsCount = pu ? pu.partnerIds.filter((pid) => data.people[pid] && !nodes.has(pid)).length : 0;
      n.hasParentUnion = !!pu;
      n.hiddenOtherUnionsCount = getUnionsOf(n.id).filter((u) => !unions.has(u.id)).length;
    });

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    nodes.forEach((n) => {
      minX = Math.min(minX, n.x - CARD_W / 2); maxX = Math.max(maxX, n.x + CARD_W / 2);
      minY = Math.min(minY, n.y - 30); maxY = Math.max(maxY, n.y + CARD_H + 30);
    });
    if (!Number.isFinite(minX)) { minX = -300; maxX = 300; minY = -200; maxY = 200; }
    return { nodes, unions, edges, bounds: { minX, maxX, minY, maxY } };
  }

  /* =====================================================================
   * 5. RENDERIZADO DEL CANVAS Y CONTROLES DE ZOOM / PAN
   * ===================================================================== */
  const worldLayer = document.getElementById('worldLayer');
  const edgesLayer = document.getElementById('edgesLayer');
  const unionsLayer = document.getElementById('unionsLayer');
  const nodesLayer = document.getElementById('nodesLayer');
  const canvasViewport = document.getElementById('canvasViewport');

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function applyTransform(smooth = false) {
    worldLayer.classList.toggle('smooth-transition', smooth);
    worldLayer.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    canvasViewport.style.backgroundPosition = `${panX}px ${panY}px`;
    canvasViewport.style.backgroundSize = `${Math.max(14, 28 * zoom)}px ${Math.max(14, 28 * zoom)}px`;
    document.getElementById('zoomReadout').textContent = `${Math.round(zoom * 100)}%`;
  }
  function centerOnWorld(wx, wy, targetZoom = null, smooth = true) {
    const r = canvasViewport.getBoundingClientRect();
    if (targetZoom !== null) zoom = Math.max(0.28, Math.min(2.0, targetZoom));
    panX = r.width / 2 - wx * zoom; panY = r.height / 2 - wy * zoom;
    applyTransform(smooth);
  }
  function fitAll(smooth = true) {
    const r = canvasViewport.getBoundingClientRect();
    const { minX, maxX, minY, maxY } = currentLayout.bounds;
    const pad = 70;
    zoom = Math.max(0.28, Math.min(1.08, Math.min(r.width / Math.max(300, maxX - minX + pad * 2), r.height / Math.max(250, maxY - minY + pad * 2))));
    panX = r.width / 2 - ((minX + maxX) / 2) * zoom;
    panY = r.height / 2 - ((minY + maxY) / 2) * zoom;
    applyTransform(smooth);
  }

  async function hydratePhotos(container) {
    for (const img of container.querySelectorAll('img[data-media-ref]')) {
      const url = await getMediaUrl(img.getAttribute('data-media-ref'));
      if (url) {
        img.src = url; img.classList.remove('hidden');
        const fb = img.nextElementSibling;
        if (fb?.dataset.avatarFallback) fb.classList.add('hidden');
      }
    }
  }
  async function hydrateVideos(container) {
    for (const v of container.querySelectorAll('video[data-video-ref]')) {
      const url = await getMediaUrl(v.getAttribute('data-video-ref'));
      if (url) v.src = url;
    }
  }
  function getYouTubeEmbedUrl(url) {
    const m = String(url || '').match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/);
    return m ? `https://www.youtube.com/embed/${m[1]}` : '';
  }

  function renderTree() {
    currentLayout = computeLayout();
    const { nodes, unions, edges } = currentLayout;
    document.getElementById('treeTitle').textContent = data.meta.title || 'Árbol Genealógico';
    const total = Object.keys(data.people).length;
    document.getElementById('treeStats').textContent = nodes.size === total
      ? `${total} familiares · 2 ramas unidas`
      : `${nodes.size} de ${total} familiares visibles · despliega las ramas (+)`;

    const btnMode = document.getElementById('btnToggleEdit');
    const btnAdd = document.getElementById('btnAddRootPerson');
    document.getElementById('editModeIcon').textContent = editMode ? '✏️' : '👁️';
    document.getElementById('editModeLabel').textContent = editMode ? 'Editando' : 'Solo lectura';
    btnMode.classList.toggle('is-editing', editMode);
    btnAdd.classList.toggle('hidden', !editMode);

    document.querySelectorAll('.branch-chip').forEach((b) => b.classList.toggle('is-active', b.dataset.branchFilter === branchFilter));

    edgesLayer.setAttribute('width', '1'); edgesLayer.setAttribute('height', '1');
    edgesLayer.innerHTML = edges.map((e) => {
      const active = hoveredPersonId && e.relatedIds.includes(hoveredPersonId);
      const dimmed = hoveredPersonId && !active;
      return `<path class="edge-path ${active ? 'is-active' : ''} ${dimmed ? 'is-dimmed' : ''}" d="${e.path}" stroke="${e.color}" stroke-width="${e.width}" ${e.dash ? `stroke-dasharray="${e.dash}"` : ''} opacity="${e.dash ? '0.84' : '0.92'}" />`;
    }).join('');

    unionsLayer.innerHTML = '';
    unions.forEach((uInfo) => {
      const u = uInfo.u;
      const meta = UNION_META[u.type] || UNION_META.matrimonio;
      const badge = document.createElement('button');
      badge.type = 'button'; badge.className = 'union-badge';
      badge.style.left = `${uInfo.x}px`; badge.style.top = `${uInfo.y}px`;
      badge.title = `${u.label || meta.label}${u.startDate ? ` (${u.startDate}${u.endDate ? `–${u.endDate}` : ''})` : ''}`;
      badge.textContent = meta.icon;
      badge.addEventListener('click', (ev) => { ev.stopPropagation(); openUnionModal(u.id); });
      unionsLayer.appendChild(badge);

      if (uInfo.hiddenChildrenCount > 0) {
        const pill = document.createElement('button');
        pill.type = 'button'; pill.className = 'expand-pill';
        pill.style.left = `${uInfo.x}px`; pill.style.top = `${uInfo.y + 20}px`;
        pill.textContent = `▼ +${uInfo.hiddenChildrenCount}`;
        pill.addEventListener('click', (ev) => {
          ev.stopPropagation(); u.collapsedChildren = false; persistTree(); renderTree();
          showToast(`Se desplegaron ${uInfo.hiddenChildrenCount} familiar(es)`);
        });
        unionsLayer.appendChild(pill);
      }
    });

    nodesLayer.innerHTML = '';
    nodes.forEach((n) => {
      const p = data.people[n.id];
      if (!p) return;
      const bMeta = BRANCH_META[p.branch] || BRANCH_META.esposo;
      const sMeta = STATUS_META[p.status] || STATUS_META.vivo;
      const isRoot = n.id === data.meta.husbandId || n.id === data.meta.wifeId;
      const kinship = computeKinshipBadge(n.id);
      const yr = yearOf(p.birthDate), dyr = yearOf(p.deathDate);
      const dateLine = p.status === 'futuro' ? 'Próximo descendiente' : (yr ? (dyr ? `${yr} – ${dyr}` : `n. ${yr}`) : (p.birthPlace ? '' : 'Sin fecha'));
      const dimmed = (branchFilter !== 'all' && p.branch !== branchFilter && !isRoot) || (hoveredPersonId && hoveredPersonId !== n.id && !currentLayout.edges.some((e) => e.relatedIds.includes(hoveredPersonId) && e.relatedIds.includes(n.id)));

      const card = document.createElement('div');
      card.className = ['person-card', selectedPersonId === n.id ? 'is-selected' : '', highlightedPersonId === n.id ? 'is-highlighted' : '', p.status === 'futuro' ? 'is-future' : '', isRoot ? 'is-root' : '', dimmed ? 'is-dimmed' : ''].filter(Boolean).join(' ');
      card.style.left = `${n.x - CARD_W / 2}px`; card.style.top = `${n.y}px`;

      let topPill = '';
      if (n.hiddenParentsCount > 0) topPill = `<button type="button" data-action="expand-parents" class="expand-pill" style="top:-13px;">▲ +${n.hiddenParentsCount} padres</button>`;
      else if (n.hasParentUnion && !p.collapsedParents && !isRoot) topPill = `<button type="button" data-action="collapse-parents" class="expand-pill" style="top:-12px; opacity:0.8;">▾</button>`;

      const otherPill = n.hiddenOtherUnionsCount > 0 ? `<button type="button" data-action="expand-unions" class="expand-pill" style="bottom:-12px; background:${bMeta.soft}; border-color:${bMeta.color};">+${n.hiddenOtherUnionsCount} unión</button>` : '';
      const tagsHtml = (p.tags || []).slice(0, 2).map((t) => `<span class="tag-mini">${escapeHtml(t)}</span>`).join('') + ((p.tags || []).length > 2 ? `<span class="muted">+${p.tags.length - 2}</span>` : '');

      card.innerHTML = `
        ${topPill}
        <div class="card-inner">
          <div class="card-row">
            <div class="avatar-circle" style="background:${bMeta.soft}; color:${bMeta.color}; border-color:${bMeta.color};">
              ${p.photo ? `<img data-media-ref="${escapeHtml(p.photo)}" alt="${escapeHtml(fullName(p))}" class="hidden" />` : ''}
              <span data-avatar-fallback="1">${escapeHtml(initials(p))}</span>
              <span class="status-dot" style="background:${sMeta.color};" title="${escapeHtml(sMeta.label)}"></span>
            </div>
            <div class="card-meta">
              <div class="card-kinship-row">
                <span class="card-kinship" style="color:${bMeta.color};">${escapeHtml(kinship)}</span>
                ${p.videos?.length ? `<span title="${p.videos.length} video(s)">🎬</span>` : ''}
              </div>
              <div class="card-name">${escapeHtml(fullName(p))}</div>
              <div class="card-sub">${escapeHtml([dateLine, p.birthPlace].filter(Boolean).join(' · ')) || 'Ver perfil'}</div>
            </div>
          </div>
          ${tagsHtml ? `<div class="card-tags">${tagsHtml}</div>` : ''}
        </div>
        ${otherPill}
      `;

      card.addEventListener('mouseenter', () => { if (!isPanning) { hoveredPersonId = n.id; highlightHoverEdges(); } });
      card.addEventListener('mouseleave', () => { hoveredPersonId = null; highlightHoverEdges(); });
      card.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const act = ev.target.closest('[data-action]')?.dataset.action;
        if (act === 'expand-parents') { p.collapsedParents = false; persistTree(); renderTree(); showToast(`Rama de ${p.firstName} desplegada`); return; }
        if (act === 'collapse-parents') { p.collapsedParents = true; persistTree(); renderTree(); return; }
        if (act === 'expand-unions') { p.collapsedOtherUnions = false; persistTree(); renderTree(); return; }
        openProfile(n.id);
      });
      nodesLayer.appendChild(card);
    });
    hydratePhotos(nodesLayer);
  }

  function highlightHoverEdges() {
    const paths = edgesLayer.querySelectorAll('.edge-path');
    currentLayout.edges.forEach((e, idx) => {
      const el = paths[idx]; if (!el) return;
      if (!hoveredPersonId) el.classList.remove('is-active', 'is-dimmed');
      else { el.classList.toggle('is-active', e.relatedIds.includes(hoveredPersonId)); el.classList.toggle('is-dimmed', !e.relatedIds.includes(hoveredPersonId)); }
    });
  }

  /* =====================================================================
   * 6. PANEL LATERAL DE PERFIL
   * ===================================================================== */
  const profileDrawer = document.getElementById('profileDrawer');
  const drawerContent = document.getElementById('drawerContent');

  function openProfile(personId) {
    const p = data.people[personId];
    if (!p) return;
    selectedPersonId = personId;
    renderTree();

    const bMeta = BRANCH_META[p.branch] || BRANCH_META.esposo;
    const sMeta = STATUS_META[p.status] || STATUS_META.vivo;
    const age = calcAge(p.birthDate, p.deathDate, p.status);
    const branchBadge = document.getElementById('drawerBranchBadge');
    branchBadge.textContent = bMeta.label;
    branchBadge.style.background = bMeta.soft;
    branchBadge.style.color = bMeta.color;
    document.getElementById('drawerRelationBadge').textContent = computeKinshipBadge(personId);
    document.getElementById('btnDrawerEdit').style.display = editMode ? '' : 'none';

    const myUnions = getUnionsOf(personId);
    const unionsHtml = myUnions.length ? myUnions.map((u) => {
      const uMeta = UNION_META[u.type] || UNION_META.matrimonio;
      const partnerId = getPartnerInUnion(u, personId);
      const partner = partnerId ? data.people[partnerId] : null;
      const kids = (u.children || []).map((c) => {
        const cp = data.people[c.personId]; if (!cp) return '';
        const rel = c.relation === 'hijastro' ? ' (Hijastro/a)' : (c.relation === 'adoptivo' ? ' (Adoptivo/a)' : '');
        return `<button type="button" class="person-chip" data-jump="${cp.id}">${escapeHtml(fullName(cp))}${rel}</button>`;
      }).join('');
      return `<div class="union-card">
        <div class="union-card-head">
          <span>${uMeta.icon} ${escapeHtml(u.label || uMeta.label)}${u.startDate ? ` · ${escapeHtml(u.startDate)}${u.endDate ? `–${escapeHtml(u.endDate)}` : ''}` : ''}</span>
          ${editMode ? `<button type="button" class="muted-link" data-edit-union="${u.id}">Editar</button>` : ''}
        </div>
        ${partner ? `<button type="button" class="link-btn" data-jump="${partner.id}">con ${escapeHtml(fullName(partner))} →</button>` : '<span class="muted">Unión individual</span>'}
        ${kids ? `<div class="chip-list">${kids}</div>` : ''}
        ${editMode ? `<div><button type="button" class="person-chip" data-add-child-union="${u.id}">＋ Agregar hijo/a o hijastro/a</button></div>` : ''}
      </div>`;
    }).join('') : '<div class="muted">Aún sin matrimonios o parejas registradas.</div>';

    const parentsHtml = getParentUnionsOf(personId).map((u) => {
      const rec = u.children.find((c) => c.personId === personId);
      return `<div class="chip-list">${u.partnerIds.map((pid) => data.people[pid] ? `<button type="button" class="person-chip" data-jump="${pid}">${escapeHtml(fullName(data.people[pid]))}</button>` : '').join('')}${rec?.relation !== 'biologico' ? `<span class="muted">(${rec.relation})</span>` : ''}</div>`;
    }).join('') || '<div class="muted">Sin padres registrados todavía.</div>';

    const tagsHtml = (p.tags || []).map((t) => `<span class="tag-chip" style="background:${bMeta.soft}; color:${bMeta.color};">${escapeHtml(t)}${editMode ? `<button type="button" data-rm-tag="${escapeHtml(t)}">×</button>` : ''}</span>`).join('');
    const galleryHtml = (p.gallery || []).map((g, i) => `<div class="gallery-item"><img data-media-ref="${escapeHtml(g.src)}" class="hidden" alt="Foto familiar" />${editMode ? `<button type="button" class="media-del" data-del-gallery="${i}">✕</button>` : ''}</div>`).join('');
    const videosHtml = (p.videos || []).map((v) => {
      const embed = getYouTubeEmbedUrl(v.url);
      return `<div class="video-card">
        <div class="video-card-head"><span>🎬 ${escapeHtml(v.title || 'Video')}</span>${editMode ? `<button type="button" data-del-video="${v.id}">✕</button>` : ''}</div>
        ${embed ? `<div class="video-frame"><iframe src="${embed}" allowfullscreen loading="lazy"></iframe></div>` : `<video data-video-ref="${escapeHtml(v.idbKey ? 'idb:' + v.idbKey : (v.url || ''))}" controls playsinline></video>`}
      </div>`;
    }).join('');

    drawerContent.innerHTML = `
      <div class="profile-hero">
        <div class="profile-avatar-wrap">
          <div class="profile-avatar" style="background:${bMeta.soft}; color:${bMeta.color}; border-color:${bMeta.color};">
            ${p.photo ? `<img data-media-ref="${escapeHtml(p.photo)}" class="hidden" alt="${escapeHtml(fullName(p))}" />` : ''}
            <span data-avatar-fallback="1">${escapeHtml(initials(p))}</span>
          </div>
          ${editMode ? `<label class="photo-upload-btn" title="Subir foto">📷<input id="quickPhotoUpload" type="file" accept="image/*" class="hidden" /></label>` : ''}
        </div>
        <div>
          <h2 class="profile-name">${escapeHtml(fullName(p))}</h2>
          <div class="status-pill"><span style="color:${sMeta.color};">${sMeta.icon}</span><span>${escapeHtml(sMeta.label)}${age ? ` · ${age}` : ''}</span></div>
          <div class="profile-place">${escapeHtml(p.birthPlace || 'Lugar de nacimiento sin registrar')}</div>
        </div>
      </div>

      <section>
        <h3 class="section-title">Personalidad y rasgos</h3>
        <div class="tags-list">${tagsHtml || '<span class="muted">Sin tags aún.</span>'}</div>
        ${editMode ? `<form id="quickTagForm" class="inline-form"><input id="quickTagInput" type="text" placeholder="Agregar tag (ej. alegre, audaz…)" /><button type="submit" class="btn-pill btn-primary">＋</button></form>` : ''}
      </section>

      <section class="info-grid">
        <div class="info-card"><div class="info-label">📅 Nacimiento</div><div class="info-val">${escapeHtml(formatDateEs(p.birthDate))}</div></div>
        <div class="info-card"><div class="info-label">${p.status === 'fallecido' ? '🕊️ Fallecimiento' : '📍 Lugar de origen'}</div><div class="info-val">${escapeHtml(p.status === 'fallecido' ? formatDateEs(p.deathDate) : (p.birthPlace || '—'))}</div></div>
        ${p.status === 'fallecido' && p.birthPlace ? `<div class="info-card span-2"><div class="info-label">📍 Lugar de nacimiento</div><div class="info-val">${escapeHtml(p.birthPlace)}</div></div>` : ''}
      </section>

      <section>
        <h3 class="section-title">Historia y descripción</h3>
        <p class="prose">${escapeHtml(p.description || 'Agrega una breve historia en el botón Editar.')}</p>
      </section>

      ${(p.funFact || editMode) ? `<section class="fun-fact-card" style="background:${bMeta.soft}; border-color:${bMeta.color};"><strong style="font-size:12px; color:${bMeta.color};">✦ Dato curioso</strong><p>${escapeHtml(p.funFact || 'Comparte alguna anécdota especial de este familiar.')}</p></section>` : ''}

      <section>
        <div class="media-header">
          <h3 class="section-title" style="margin:0;">Fotos y videos</h3>
          ${editMode ? `<div class="media-actions"><label class="person-chip" style="cursor:pointer;">＋ Foto<input id="quickGalleryUpload" type="file" accept="image/*" class="hidden" /></label><button type="button" id="btnAddVideoModal" class="person-chip">＋ Video</button></div>` : ''}
        </div>
        ${galleryHtml ? `<div class="gallery-grid">${galleryHtml}</div>` : ''}
        ${videosHtml}
        ${(!galleryHtml && !videosHtml) ? '<div class="muted">Aún sin fotos adicionales ni videos.</div>' : ''}
      </section>

      <section style="border-top:1px solid var(--border); padding-top:14px;">
        <h3 class="section-title">Padres</h3>
        ${parentsHtml}
        <h3 class="section-title" style="margin-top:16px;">Matrimonios y parejas (${myUnions.length})</h3>
        ${unionsHtml}
        ${editMode ? `
          <div class="quick-rel-grid">
            <button type="button" id="btnAddParent" class="rel-btn">＋ Padre / madre</button>
            <button type="button" id="btnAddSpouse" class="rel-btn">＋ Cónyuge / 2da unión</button>
            <button type="button" id="btnAddSibling" class="rel-btn">＋ Hermano / medio</button>
            <button type="button" id="btnAddChildDirect" class="rel-btn">＋ Hijo / hijastro</button>
          </div>
          ${(personId !== data.meta.husbandId && personId !== data.meta.wifeId) ? `<button type="button" id="btnDeletePerson" class="btn-pill btn-danger" style="width:100%; justify-content:center; margin-top:10px;">Eliminar a ${escapeHtml(p.firstName)}</button>` : ''}
        ` : ''}
      </section>
    `;

    profileDrawer.classList.remove('closed');
    hydratePhotos(drawerContent);
    hydrateVideos(drawerContent);

    drawerContent.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => focusAndOpen(b.dataset.jump)));
    drawerContent.querySelectorAll('[data-edit-union]').forEach((b) => b.addEventListener('click', () => openUnionModal(b.dataset.editUnion)));
    drawerContent.querySelectorAll('[data-add-child-union]').forEach((b) => b.addEventListener('click', () => openAddChildModal(b.dataset.addChildUnion)));
    drawerContent.querySelectorAll('[data-rm-tag]').forEach((b) => b.addEventListener('click', () => { p.tags = (p.tags || []).filter((t) => t !== b.dataset.rmTag); persistTree(); openProfile(p.id); }));
    drawerContent.querySelectorAll('[data-del-gallery]').forEach((b) => b.addEventListener('click', () => { p.gallery.splice(Number(b.dataset.delGallery), 1); persistTree(); openProfile(p.id); }));
    drawerContent.querySelectorAll('[data-del-video]').forEach((b) => b.addEventListener('click', () => { p.videos = (p.videos || []).filter((v) => v.id !== b.dataset.delVideo); persistTree(); openProfile(p.id); }));
    document.getElementById('quickTagForm')?.addEventListener('submit', (e) => {
      e.preventDefault(); const val = document.getElementById('quickTagInput').value.trim();
      if (!val) return; p.tags = p.tags || []; if (!p.tags.includes(val)) p.tags.push(val); persistTree(); openProfile(p.id);
    });
    document.getElementById('quickPhotoUpload')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      p.photo = await compressImageToDataUrl(f, 480, 0.84); persistTree(); openProfile(p.id); showToast('Foto actualizada');
    });
    document.getElementById('quickGalleryUpload')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      p.gallery = p.gallery || []; p.gallery.push({ src: await compressImageToDataUrl(f, 1000, 0.8), caption: '' });
      persistTree(); openProfile(p.id); showToast('Foto agregada');
    });
    document.getElementById('btnAddVideoModal')?.addEventListener('click', () => openAddVideoModal(p.id));
    document.getElementById('btnAddParent')?.addEventListener('click', () => openAddParentModal(p.id));
    document.getElementById('btnAddSpouse')?.addEventListener('click', () => openAddSpouseModal(p.id));
    document.getElementById('btnAddSibling')?.addEventListener('click', () => openAddSiblingModal(p.id));
    document.getElementById('btnAddChildDirect')?.addEventListener('click', () => {
      const existing = getUnionsOf(p.id);
      if (existing.length) openAddChildModal(existing[0].id);
      else {
        const nuId = uid('u');
        data.unions[nuId] = { id: nuId, partnerIds: [p.id], type: 'relacion_pasada', label: 'Familia', startDate: '', endDate: '', children: [], collapsedChildren: false };
        persistTree(); openAddChildModal(nuId);
      }
    });
    document.getElementById('btnDeletePerson')?.addEventListener('click', () => {
      if (!confirm(`¿Eliminar a ${fullName(p)} del árbol?`)) return;
      delete data.people[p.id];
      Object.keys(data.unions).forEach((k) => {
        const u = data.unions[k];
        u.partnerIds = u.partnerIds.filter((id) => id !== p.id);
        u.children = (u.children || []).filter((c) => c.personId !== p.id);
        if (!u.partnerIds.length && !u.children.length) delete data.unions[k];
      });
      persistTree(); closeDrawer(); showToast('Familiar eliminado');
    });
  }

  function closeDrawer() { selectedPersonId = null; profileDrawer.classList.add('closed'); renderTree(); }
  function focusAndOpen(personId) {
    if (!data.people[personId]) return;
    Object.values(data.unions).forEach((u) => {
      if ((u.children || []).some((c) => c.personId === personId)) {
        u.collapsedChildren = false;
        u.partnerIds.forEach((pid) => { if (data.people[pid]) data.people[pid].collapsedOtherUnions = false; });
      }
    });
    Object.values(data.people).forEach((pp) => {
      if (getPrimaryParentUnion(pp.id)?.partnerIds.includes(personId)) pp.collapsedParents = false;
    });
    highlightedPersonId = personId;
    renderTree();
    const n = currentLayout.nodes.get(personId);
    if (n) centerOnWorld(n.x, n.y + CARD_H / 2, Math.max(zoom, 0.86), true);
    openProfile(personId);
    setTimeout(() => { highlightedPersonId = null; renderTree(); }, 2800);
  }

  /* =====================================================================
   * 7. MODALES DE EDICIÓN, FAMILIAS COMPLEJAS, VIDEOS Y RESPALDO
   * ===================================================================== */
  const modalOverlay = document.getElementById('modalOverlay');
  const modalTitle = document.getElementById('modalTitle');
  const modalBody = document.getElementById('modalBody');
  const modalFooter = document.getElementById('modalFooter');

  function openModal(title, html, buttons = []) {
    modalTitle.textContent = title;
    modalBody.innerHTML = html;
    modalFooter.innerHTML = '';
    buttons.forEach((btn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn-pill ${btn.primary ? 'btn-primary' : (btn.danger ? 'btn-danger' : '')}`;
      b.textContent = btn.label;
      b.addEventListener('click', btn.onClick);
      modalFooter.appendChild(b);
    });
    modalOverlay.classList.remove('hidden');
  }
  function closeModal() { modalOverlay.classList.add('hidden'); }

  function personFormFields(p = {}) {
    return `
      <div class="form-grid">
        <label class="field"><span>Nombre(s) *</span><input id="fFirstName" value="${escapeHtml(p.firstName || '')}" placeholder="Ej. Diego" /></label>
        <label class="field"><span>Apellidos</span><input id="fLastName" value="${escapeHtml(p.lastName || '')}" placeholder="Ej. Morales Vega" /></label>
        <label class="field"><span>Rama familiar</span><select id="fBranch">${Object.entries(BRANCH_META).map(([k, v]) => `<option value="${k}" ${p.branch === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        <label class="field"><span>Género</span><select id="fGender"><option value="M" ${p.gender === 'M' ? 'selected' : ''}>Masculino</option><option value="F" ${p.gender === 'F' ? 'selected' : ''}>Femenino</option><option value="X" ${!p.gender || p.gender === 'X' ? 'selected' : ''}>Sin definir</option></select></label>
        <label class="field"><span>Fecha de nacimiento</span><input id="fBirthDate" value="${escapeHtml(p.birthDate || '')}" placeholder="AAAA-MM-DD o año" /></label>
        <label class="field"><span>Estatus</span><select id="fStatus">${Object.entries(STATUS_META).map(([k, v]) => `<option value="${k}" ${(p.status || 'vivo') === k ? 'selected' : ''}>${v.icon} ${v.label}</option>`).join('')}</select></label>
        <label class="field"><span>Lugar de nacimiento</span><input id="fBirthPlace" value="${escapeHtml(p.birthPlace || '')}" placeholder="Ciudad, Estado / País" /></label>
        <label class="field"><span>Fallecimiento (opcional)</span><input id="fDeathDate" value="${escapeHtml(p.deathDate || '')}" placeholder="AAAA-MM-DD" /></label>
      </div>
      <label class="field"><span>Breve descripción</span><textarea id="fDescription" rows="2">${escapeHtml(p.description || '')}</textarea></label>
      <label class="field"><span>✦ Dato curioso</span><textarea id="fFunFact" rows="2">${escapeHtml(p.funFact || '')}</textarea></label>
      <div class="field">
        <span>Tags de personalidad (separados por coma)</span>
        <input id="fTags" value="${escapeHtml((p.tags || []).join(', '))}" placeholder="Alegre, Audaz, Imperativo…" />
        <div class="chip-list" style="margin-top:4px;">${SUGGESTED_TAGS.slice(0, 12).map((t) => `<button type="button" class="tag-suggest" data-pick-tag="${t}">＋ ${t}</button>`).join('')}</div>
      </div>
      <div class="field">
        <span>Foto de perfil (URL, ruta media/foto.jpg o subir archivo)</span>
        <div class="field-row">
          <input id="fPhotoUrl" value="${escapeHtml(p.photo && !p.photo.startsWith('data:') ? p.photo : '')}" placeholder="media/abuelo.jpg o https://…" />
          <label class="btn-pill" style="cursor:pointer;">Subir foto<input id="fPhotoFile" type="file" accept="image/*" class="hidden" /></label>
        </div>
        <span id="fPhotoHint" class="muted">${p.photo?.startsWith('data:') ? 'Ya tiene una foto subida.' : ''}</span>
      </div>
    `;
  }
  function wirePersonForm(state) {
    state.uploadedPhoto = state.existingPhoto || '';
    modalBody.querySelectorAll('[data-pick-tag]').forEach((b) => b.addEventListener('click', () => {
      const inp = document.getElementById('fTags');
      const arr = inp.value.split(',').map((s) => s.trim()).filter(Boolean);
      if (!arr.includes(b.dataset.pickTag)) arr.push(b.dataset.pickTag);
      inp.value = arr.join(', ');
    }));
    document.getElementById('fPhotoFile')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      state.uploadedPhoto = await compressImageToDataUrl(f, 480, 0.84);
      document.getElementById('fPhotoHint').textContent = `✓ Lista: ${f.name}`;
    });
  }
  function readPersonForm(state) {
    const firstName = document.getElementById('fFirstName').value.trim();
    if (!firstName) { showToast('Escribe al menos el nombre'); return null; }
    return {
      firstName, lastName: document.getElementById('fLastName').value.trim(),
      branch: document.getElementById('fBranch').value, gender: document.getElementById('fGender').value,
      birthDate: document.getElementById('fBirthDate').value.trim(), deathDate: document.getElementById('fDeathDate').value.trim(),
      birthPlace: document.getElementById('fBirthPlace').value.trim(), status: document.getElementById('fStatus').value,
      description: document.getElementById('fDescription').value.trim(), funFact: document.getElementById('fFunFact').value.trim(),
      tags: document.getElementById('fTags').value.split(',').map((s) => s.trim()).filter(Boolean),
      photo: document.getElementById('fPhotoUrl').value.trim() || state.uploadedPhoto || '',
    };
  }

  function openEditPersonModal(id) {
    const p = data.people[id]; if (!p) return;
    const state = { existingPhoto: p.photo };
    openModal(`Editar a ${p.firstName}`, personFormFields(p), [
      { label: 'Cancelar', onClick: closeModal },
      { label: 'Guardar', primary: true, onClick: () => { const v = readPersonForm(state); if (!v) return; Object.assign(p, v); persistTree(); closeModal(); openProfile(p.id); showToast('Cambios guardados'); } },
    ]);
    wirePersonForm(state);
  }
  function openAddPersonQuickModal() {
    const baseId = selectedPersonId || data.meta.husbandId;
    const opts = Object.values(data.people).map((pp) => `<option value="${pp.id}" ${pp.id === baseId ? 'selected' : ''}>${escapeHtml(fullName(pp))} (${escapeHtml(computeKinshipBadge(pp.id))})</option>`).join('');
    openModal('Agregar un nuevo familiar', `
      <label class="field"><span>Respecto a qué familiar</span><select id="qaBase">${opts}</select></label>
      <div class="action-grid">
        <button type="button" class="action-card" data-qa="parent"><strong>▲ Padre o madre</strong><span>Expande hacia arriba su rama.</span></button>
        <button type="button" class="action-card" data-qa="spouse"><strong>💍 Cónyuge / otra unión</strong><span>2do matrimonio, pareja anterior o divorcio.</span></button>
        <button type="button" class="action-card" data-qa="sibling"><strong>↔ Hermano o medio hermano</strong><span>Completos o con un solo padre en común.</span></button>
        <button type="button" class="action-card" data-qa="child"><strong>▼ Hijo, adoptivo o hijastro</strong><span>Descendencia en cualquier unión.</span></button>
      </div>
    `, [{ label: 'Cerrar', onClick: closeModal }]);
    modalBody.querySelectorAll('[data-qa]').forEach((b) => b.addEventListener('click', () => {
      const pid = document.getElementById('qaBase').value; const k = b.dataset.qa; closeModal();
      if (k === 'parent') openAddParentModal(pid);
      else if (k === 'spouse') openAddSpouseModal(pid);
      else if (k === 'sibling') openAddSiblingModal(pid);
      else {
        const ex = getUnionsOf(pid);
        if (ex.length) openAddChildModal(ex[0].id);
        else { const nu = uid('u'); data.unions[nu] = { id: nu, partnerIds: [pid], type: 'relacion_pasada', label: 'Familia', startDate: '', endDate: '', children: [], collapsedChildren: false }; persistTree(); openAddChildModal(nu); }
      }
    }));
  }
  function openAddSpouseModal(personId) {
    const base = data.people[personId]; if (!base) return;
    const state = { existingPhoto: '' };
    const extra = `<div class="panel-box"><strong>Unión con ${escapeHtml(base.firstName)}</strong><div class="form-grid">
      <select id="uType">${Object.entries(UNION_META).map(([k, v]) => `<option value="${k}">${v.icon} ${v.label}</option>`).join('')}</select>
      <input id="uLabel" placeholder="Ej. 2do matrimonio" />
      <input id="uStart" placeholder="Año inicio (ej. 2010)" />
    </div></div>`;
    openModal(`Agregar pareja a ${base.firstName}`, extra + personFormFields({ branch: 'externa', gender: base.gender === 'M' ? 'F' : 'M', status: 'vivo' }), [
      { label: 'Cancelar', onClick: closeModal },
      { label: 'Agregar pareja', primary: true, onClick: () => {
        const v = readPersonForm(state); if (!v) return;
        const nid = uid('p'); data.people[nid] = { id: nid, ...v, gallery: [], videos: [], collapsedParents: true, collapsedOtherUnions: false };
        const nuid = uid('u');
        data.unions[nuid] = { id: nuid, partnerIds: [personId, nid], type: document.getElementById('uType').value, label: document.getElementById('uLabel').value.trim(), startDate: document.getElementById('uStart').value.trim(), endDate: '', children: [], collapsedChildren: false };
        base.collapsedOtherUnions = false; persistTree(); closeModal(); openProfile(nid); showToast('Nueva unión agregada');
      } },
    ]);
    wirePersonForm(state);
  }
  function openAddParentModal(personId) {
    const child = data.people[personId]; if (!child) return;
    const pu = getPrimaryParentUnion(personId);
    const state = { existingPhoto: '' };
    openModal(`Agregar padre/madre de ${child.firstName}`, personFormFields({ branch: child.branch, status: 'vivo' }), [
      { label: 'Cancelar', onClick: closeModal },
      { label: 'Agregar', primary: true, onClick: () => {
        const v = readPersonForm(state); if (!v) return;
        const nid = uid('p'); data.people[nid] = { id: nid, ...v, gallery: [], videos: [], collapsedParents: false, collapsedOtherUnions: false };
        if (pu && pu.partnerIds.length < 2) pu.partnerIds.push(nid);
        else { const nuid = uid('u'); data.unions[nuid] = { id: nuid, partnerIds: [nid], type: 'matrimonio', label: 'Familia', startDate: '', endDate: '', children: [{ personId, relation: 'biologico' }], collapsedChildren: false }; }
        child.collapsedParents = false; persistTree(); closeModal(); renderTree(); openProfile(nid); showToast('Padre/madre agregado');
      } },
    ]);
    wirePersonForm(state);
  }
  function openAddChildModal(unionId) {
    const u = data.unions[unionId]; if (!u) return;
    const state = { existingPhoto: '' };
    const names = u.partnerIds.map((pid) => data.people[pid]?.firstName).filter(Boolean).join(' y ');
    const sel = `<div class="panel-box"><strong>Relación con ${escapeHtml(names)}</strong><select id="cRelation"><option value="biologico">Hijo/a biológico/a</option><option value="hijastro">Hijastro/a (de otra relación)</option><option value="adoptivo">Hijo/a adoptivo/a</option></select></div>`;
    openModal(`Agregar hijo/a a ${names}`, sel + personFormFields({ branch: u.id === data.meta.rootUnionId ? 'comun' : (data.people[u.partnerIds[0]]?.branch || 'externa'), status: 'vivo' }), [
      { label: 'Cancelar', onClick: closeModal },
      { label: 'Agregar', primary: true, onClick: () => {
        const v = readPersonForm(state); if (!v) return;
        const nid = uid('p'); data.people[nid] = { id: nid, ...v, gallery: [], videos: [], collapsedParents: false, collapsedOtherUnions: false };
        u.children.push({ personId: nid, relation: document.getElementById('cRelation').value }); u.collapsedChildren = false;
        persistTree(); closeModal(); renderTree(); openProfile(nid); showToast('Descendiente agregado');
      } },
    ]);
    wirePersonForm(state);
  }
  function openAddSiblingModal(personId) {
    const base = data.people[personId]; if (!base) return;
    const pu = getPrimaryParentUnion(personId);
    const parentChoices = pu ? pu.partnerIds.map((pid) => data.people[pid]).filter(Boolean) : [];
    const state = { existingPhoto: '' };
    const sel = `<div class="panel-box"><strong>Tipo de hermandad</strong><select id="sMode"><option value="full">Hermano/a completo/a (mismos padres)</option>${parentChoices.map((par) => `<option value="half_${par.id}">Medio hermano/a (solo comparte a ${escapeHtml(par.firstName)})</option>`).join('')}</select></div>`;
    openModal(`Agregar hermano/a de ${base.firstName}`, sel + personFormFields({ branch: base.branch, lastName: base.lastName, status: 'vivo' }), [
      { label: 'Cancelar', onClick: closeModal },
      { label: 'Agregar', primary: true, onClick: () => {
        const v = readPersonForm(state); if (!v) return;
        const mode = document.getElementById('sMode').value;
        const nid = uid('p'); data.people[nid] = { id: nid, ...v, gallery: [], videos: [], collapsedParents: false, collapsedOtherUnions: false };
        if (mode.startsWith('half_')) {
          const sp = mode.slice(5);
          let targetU = getUnionsOf(sp).find((u) => u.id !== pu?.id);
          if (!targetU) {
            const np = uid('p'); data.people[np] = { id: np, firstName: 'Otra pareja', lastName: '', gender: 'X', branch: 'externa', birthDate: '', deathDate: '', birthPlace: '', status: 'desconocido', description: 'Edita este perfil.', funFact: '', tags: [], photo: '', gallery: [], videos: [], collapsedParents: true, collapsedOtherUnions: false };
            const nu = uid('u'); targetU = data.unions[nu] = { id: nu, partnerIds: [sp, np], type: 'relacion_pasada', label: 'Otra relación', startDate: '', endDate: '', children: [], collapsedChildren: false };
          }
          targetU.children.push({ personId: nid, relation: 'biologico' }); targetU.collapsedChildren = false;
          if (data.people[sp]) data.people[sp].collapsedOtherUnions = false;
        } else {
          let targetU = pu;
          if (!targetU) { const nu = uid('u'); targetU = data.unions[nu] = { id: nu, partnerIds: [], type: 'matrimonio', label: 'Padres', startDate: '', endDate: '', children: [{ personId, relation: 'biologico' }], collapsedChildren: false }; }
          targetU.children.push({ personId: nid, relation: 'biologico' }); targetU.collapsedChildren = false;
        }
        persistTree(); closeModal(); renderTree(); openProfile(nid); showToast('Hermano/a agregado');
      } },
    ]);
    wirePersonForm(state);
  }
  function openUnionModal(unionId) {
    const u = data.unions[unionId]; if (!u) return;
    const names = u.partnerIds.map((pid) => data.people[pid]).filter(Boolean).map(fullName).join(' ♥ ');
    const meta = UNION_META[u.type] || UNION_META.matrimonio;
    const body = `<strong style="font-family:var(--font-serif); font-size:16px;">${escapeHtml(names)}</strong>
      ${editMode ? `<div class="form-grid">
        <label class="field"><span>Tipo</span><select id="ueType">${Object.entries(UNION_META).map(([k, v]) => `<option value="${k}" ${u.type === k ? 'selected' : ''}>${v.icon} ${v.label}</option>`).join('')}</select></label>
        <label class="field"><span>Etiqueta</span><input id="ueLabel" value="${escapeHtml(u.label || '')}" /></label>
        <label class="field"><span>Año inicio</span><input id="ueStart" value="${escapeHtml(u.startDate || '')}" /></label>
        <label class="field"><span>Año término</span><input id="ueEnd" value="${escapeHtml(u.endDate || '')}" /></label>
      </div><label style="font-size:12.5px; display:flex; align-items:center; gap:8px;"><input type="checkbox" id="ueCollapsed" ${u.collapsedChildren ? 'checked' : ''} /> Ocultar hijos/hermanos en el canvas</label>` : `<div class="muted">${meta.icon} ${escapeHtml(u.label || meta.label)} ${u.startDate ? `· ${escapeHtml(u.startDate)}${u.endDate ? `–${escapeHtml(u.endDate)}` : ''}` : ''}</div>`}`;
    const buttons = [{ label: 'Cerrar', onClick: closeModal }];
    if (editMode) {
      buttons.push({ label: '＋ Hijo/hijastro', onClick: () => { closeModal(); openAddChildModal(u.id); } });
      buttons.push({ label: 'Guardar', primary: true, onClick: () => { u.type = document.getElementById('ueType').value; u.label = document.getElementById('ueLabel').value.trim(); u.startDate = document.getElementById('ueStart').value.trim(); u.endDate = document.getElementById('ueEnd').value.trim(); u.collapsedChildren = document.getElementById('ueCollapsed').checked; persistTree(); closeModal(); renderTree(); showToast('Unión actualizada'); } });
    }
    openModal('Detalles de unión', body, buttons);
  }
  function openAddVideoModal(personId) {
    const p = data.people[personId]; if (!p) return;
    let uploadedFile = null;
    openModal(`Agregar video a ${p.firstName}`, `
      <p class="muted" style="margin:0;">Pega un enlace de YouTube, ruta <code>media/video.mp4</code> (ideal para GitHub Pages) o sube un archivo local.</p>
      <label class="field"><span>Título</span><input id="vTitle" placeholder="Ej. Aniversario familiar" /></label>
      <label class="field"><span>Enlace YouTube / MP4</span><input id="vUrl" placeholder="https://www.youtube.com/watch?v=… o media/video.mp4" /></label>
      <label class="drop-zone"><span id="vFileLabel">🎬 Seleccionar archivo de video (.mp4 / .webm / .mov)</span><input id="vFile" type="file" accept="video/*" class="hidden" /></label>
    `, [
      { label: 'Cancelar', onClick: closeModal },
      { label: 'Guardar video', primary: true, onClick: async () => {
        const title = document.getElementById('vTitle').value.trim() || 'Video familiar';
        const url = document.getElementById('vUrl').value.trim();
        if (!url && !uploadedFile) return showToast('Agrega un enlace o sube un archivo');
        const vid = { id: uid('v'), title, url: '', idbKey: '' };
        if (uploadedFile) { const key = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`; await saveMediaBlob(key, uploadedFile); vid.idbKey = key; }
        else vid.url = url;
        p.videos = p.videos || []; p.videos.push(vid); persistTree(); closeModal(); openProfile(p.id); showToast('Video agregado');
      } },
    ]);
    document.getElementById('vFile')?.addEventListener('change', (e) => {
      uploadedFile = e.target.files?.[0] || null;
      if (uploadedFile) document.getElementById('vFileLabel').textContent = `✓ ${uploadedFile.name} (${(uploadedFile.size / 1024 / 1024).toFixed(1)} MB)`;
    });
  }
  function openBackupModal() {
    openModal('Respaldo, privacidad y GitHub Pages', `
      <div class="panel-box"><strong>Nombre del árbol</strong><div class="field-row"><input id="metaTitleInput" value="${escapeHtml(data.meta.title)}" /><button type="button" id="btnSaveMetaTitle" class="btn-pill btn-primary">Guardar</button></div></div>
      <div class="panel-box"><strong>🔐 PIN local de edición (opcional)</strong><div class="field-row"><input id="metaPinInput" type="password" placeholder="${data.meta.pin ? 'Nuevo PIN o vacío para quitar' : 'Configura un PIN corto'}" /><button type="button" id="btnSavePin" class="btn-pill">Actualizar</button></div></div>
      <div class="action-grid">
        <button type="button" class="action-card" id="btnExportJson"><strong>⬇️ Exportar family.json</strong><span>Reemplaza <code>data/family.json</code> en tu repo de GitHub para publicar cambios.</span></button>
        <button type="button" class="action-card" id="btnImportJson"><strong>⬆️ Importar family.json</strong><span>Restaura o carga un respaldo guardado.</span></button>
        <button type="button" class="action-card" id="btnStartBlank"><strong>🌱 Empezar con mi pareja</strong><span>Deja solo Esposo, Esposa y Futuro Hijo.</span></button>
        <button type="button" class="action-card" id="btnLoadDemo"><strong>↺ Restaurar ejemplo</strong><span>Vuelve al árbol demo de dos ramas.</span></button>
      </div>
      <div class="panel-box dashed muted">Tu familia abre la página en <strong>Solo lectura</strong>. Para editar, activa el botón superior o visita <code>?editar=1</code>, haz tus cambios, exporta <code>family.json</code> y súbelo a <code>data/family.json</code> en GitHub.</div>
    `, [{ label: 'Cerrar', onClick: closeModal }]);

    document.getElementById('btnSaveMetaTitle').addEventListener('click', () => { const v = document.getElementById('metaTitleInput').value.trim(); if (v) { data.meta.title = v; persistTree(); renderTree(); showToast('Nombre guardado'); } });
    document.getElementById('btnSavePin').addEventListener('click', () => { data.meta.pin = document.getElementById('metaPinInput').value.trim(); persistTree(); showToast(data.meta.pin ? 'PIN configurado' : 'PIN eliminado'); closeModal(); });
    document.getElementById('btnExportJson').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = 'family.json'; a.click(); showToast('Descargado family.json');
    });
    document.getElementById('btnImportJson').addEventListener('click', () => document.getElementById('importJsonInput').click());
    document.getElementById('btnStartBlank').addEventListener('click', () => {
      if (!confirm('¿Empezar un árbol limpio solo con Esposo, Esposa y Futuro Hijo?')) return;
      data = createBlankStarterData(); persistTree(); closeModal(); closeDrawer(); renderTree(); fitAll(true);
    });
    document.getElementById('btnLoadDemo').addEventListener('click', () => {
      if (!defaultDemoSnapshot) return showToast('No hay demo disponible');
      data = JSON.parse(JSON.stringify(defaultDemoSnapshot)); persistTree(); closeModal(); closeDrawer(); renderTree(); fitAll(true);
    });
  }

  /* =====================================================================
   * 8. BÚSQUEDA, EVENTOS Y ARRANQUE (FETCH data/family.json)
   * ===================================================================== */
  let toastTimer = null;
  function showToast(msg) {
    const t = document.getElementById('toast'); t.textContent = msg; t.style.opacity = '1';
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.style.opacity = '0'; }, 2400);
  }
  function runSearch(query, targetEl) {
    const q = query.trim().toLowerCase();
    if (!q) { targetEl.classList.add('hidden'); targetEl.innerHTML = ''; return; }
    const hits = Object.values(data.people).filter((p) => [fullName(p), p.birthPlace, p.description, p.funFact, (p.tags || []).join(' '), computeKinshipBadge(p.id)].join(' ').toLowerCase().includes(q)).slice(0, 12);
    targetEl.classList.remove('hidden');
    targetEl.innerHTML = hits.length ? hits.map((p) => `<button type="button" class="search-hit" data-search-hit="${p.id}"><span class="dot" style="background:${(BRANCH_META[p.branch] || BRANCH_META.esposo).color};"></span><div><div style="font-size:12.5px; font-weight:600;">${escapeHtml(fullName(p))}</div><div class="muted">${escapeHtml(computeKinshipBadge(p.id))}</div></div></button>`).join('') : `<div class="muted" style="padding:10px; text-align:center;">Sin coincidencias.</div>`;
    targetEl.querySelectorAll('[data-search-hit]').forEach((b) => b.addEventListener('click', () => { targetEl.classList.add('hidden'); document.getElementById('mobileSearchBar').classList.add('hidden'); focusAndOpen(b.dataset.searchHit); }));
  }

  canvasViewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.person-card, .union-badge, .expand-pill, button')) return;
    isPanning = true; panStartX = e.clientX - panX; panStartY = e.clientY - panY;
    canvasViewport.classList.add('is-panning'); canvasViewport.setPointerCapture?.(e.pointerId);
  });
  window.addEventListener('pointermove', (e) => { if (!isPanning) return; panX = e.clientX - panStartX; panY = e.clientY - panStartY; applyTransform(false); });
  window.addEventListener('pointerup', () => { isPanning = false; canvasViewport.classList.remove('is-panning'); });
  canvasViewport.addEventListener('wheel', (e) => {
    e.preventDefault(); const r = canvasViewport.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const wx = (mx - panX) / zoom, wy = (my - panY) / zoom;
    zoom = Math.max(0.28, Math.min(2.0, zoom * (e.deltaY < 0 ? 1.1 : 0.91)));
    panX = mx - wx * zoom; panY = my - wy * zoom; applyTransform(false);
  }, { passive: false });
  canvasViewport.addEventListener('dblclick', (e) => { if (e.target === canvasViewport) fitAll(true); });

  document.getElementById('btnZoomIn').addEventListener('click', () => { zoom = Math.min(2.0, zoom * 1.18); applyTransform(true); });
  document.getElementById('btnZoomOut').addEventListener('click', () => { zoom = Math.max(0.28, zoom * 0.84); applyTransform(true); });
  document.getElementById('btnCenterCouple').addEventListener('click', () => centerOnWorld(0, 40, 0.9, true));
  document.getElementById('btnFitAll').addEventListener('click', () => fitAll(true));
  document.getElementById('btnExpandAll').addEventListener('click', () => {
    Object.values(data.people).forEach((p) => { p.collapsedParents = false; p.collapsedOtherUnions = false; });
    Object.values(data.unions).forEach((u) => { u.collapsedChildren = false; });
    persistTree(); renderTree(); setTimeout(() => fitAll(true), 40);
  });
  document.getElementById('btnCollapseCore').addEventListener('click', () => {
    Object.values(data.people).forEach((p) => { const root = p.id === data.meta.husbandId || p.id === data.meta.wifeId; p.collapsedParents = !root; p.collapsedOtherUnions = true; });
    Object.values(data.unions).forEach((u) => { u.collapsedChildren = u.id !== data.meta.rootUnionId; });
    persistTree(); renderTree(); setTimeout(() => fitAll(true), 40);
  });
  document.getElementById('btnToggleEdit').addEventListener('click', () => {
    if (!editMode && data.meta.pin) {
      if (prompt('Introduce tu PIN de edición:') !== data.meta.pin) return showToast('PIN incorrecto');
    }
    editMode = !editMode; renderTree(); if (selectedPersonId) openProfile(selectedPersonId);
    showToast(editMode ? 'Modo Edición activado' : 'Modo Solo lectura');
  });
  document.getElementById('btnAddRootPerson').addEventListener('click', openAddPersonQuickModal);
  document.getElementById('btnOpenBackup').addEventListener('click', openBackupModal);
  document.getElementById('btnCloseDrawer').addEventListener('click', closeDrawer);
  document.getElementById('btnDrawerEdit').addEventListener('click', () => selectedPersonId && openEditPersonModal(selectedPersonId));
  document.getElementById('btnCloseModal').addEventListener('click', closeModal);
  modalOverlay.addEventListener('click', (e) => { if (e.target === modalOverlay) closeModal(); });
  document.querySelectorAll('.branch-chip').forEach((b) => b.addEventListener('click', () => { branchFilter = b.dataset.branchFilter; renderTree(); }));
  document.getElementById('searchInput').addEventListener('input', (e) => runSearch(e.target.value, document.getElementById('searchResults')));
  document.getElementById('btnMobileSearch').addEventListener('click', () => { document.getElementById('mobileSearchBar').classList.toggle('hidden'); document.getElementById('mobileSearchInput').focus(); });
  document.getElementById('btnCloseMobileSearch').addEventListener('click', () => document.getElementById('mobileSearchBar').classList.add('hidden'));
  document.getElementById('mobileSearchInput').addEventListener('input', (e) => runSearch(e.target.value, document.getElementById('mobileSearchResults')));
  document.addEventListener('click', (e) => { if (!e.target.closest('.search-wrap')) document.getElementById('searchResults').classList.add('hidden'); });
  document.getElementById('importJsonInput').addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try { const parsed = JSON.parse(r.result); if (!parsed.meta || !parsed.people || !parsed.unions) throw 0; data = parsed; persistTree(); closeModal(); closeDrawer(); renderTree(); fitAll(true); showToast('Respaldo importado'); }
      catch { showToast('Archivo JSON inválido'); }
    };
    r.readAsText(f); e.target.value = '';
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!modalOverlay.classList.contains('hidden')) closeModal(); else if (!profileDrawer.classList.contains('closed')) closeDrawer(); } });

  async function init() {
    try {
      const res = await fetch('data/family.json', { cache: 'no-store' });
      if (res.ok) {
        defaultDemoSnapshot = await res.json();
      }
    } catch { /* running via file:// */ }

    const local = loadStoredTree();
    if (local) data = local;
    else if (defaultDemoSnapshot) data = JSON.parse(JSON.stringify(defaultDemoSnapshot));

    renderTree();
    requestAnimationFrame(() => fitAll(false));
  }

  init();
})();
